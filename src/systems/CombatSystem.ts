import Phaser from 'phaser';
import { MELEE_ARC_DEG } from '../config/balance';
import { BULLET, DEPTH, ENEMY_SHOT_COLOR, EXPLOSION, GRENADE, PLAYER_COLOR, SHADOW, SHOT_HEIGHT } from '../config/sprites';
import type { Body } from '../entities/Body';
import { attackDamage, explosionTargets, inMeleeArc, isBlockedByShield, spreadDirections } from '../logic/combat';
import type { AttackDef, Faction, RunStats, Vec2 } from '../logic/types';
import { audio } from './Audio';
import type { Feel } from './Feel';

type Attack<K extends AttackDef['kind']> = Extract<AttackDef, { kind: K }>;

const SLAM_MS = 220;
const SLAM_COLOR = 0xd8c8ff;
const BULLET_RADIUS = 4;
const GRENADE_ARC_PX = 60;
const EXPLOSION_RADIUS_PER_SCALE = 24;
const LANDING_COLOR = 0xff3b30;
const AURA_COLOR = 0x50e3c2;
const AURA_ALPHA = 0.35;

interface Grenade {
  from: Vec2; to: Vec2; thrownAt: number; fuseMs: number;
  victims: Faction; damage: number; radius: number;
  shadow: Phaser.GameObjects.Image; shell: Phaser.GameObjects.Image; landing: Phaser.GameObjects.Arc;
}

export interface Part extends Phaser.GameObjects.GameObject {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly faction: Faction;
  takeDamage(amount: number): void;
}

function opposite(faction: Faction): Faction {
  return faction === 'player' ? 'enemy' : 'player';
}

export class CombatSystem {
  private readonly bullets: Phaser.Physics.Arcade.Group;
  private readonly parts: Phaser.Physics.Arcade.Group;
  private fired = 0;
  private grenades: Grenade[] = [];
  private readonly auras = new Map<Body, Phaser.GameObjects.Arc>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly getBodies: () => Body[],
    walls: Phaser.Types.Physics.Arcade.ArcadeColliderType,
    bodyGroup: Phaser.Physics.Arcade.Group,
    private readonly getTime: () => number,
    readonly feel: Feel,
    private readonly getStats: () => RunStats,
  ) {
    this.bullets = scene.physics.add.group();
    scene.physics.add.collider(
      this.bullets,
      walls,
      (bullet) => {
        const sprite = bullet as Phaser.Physics.Arcade.Sprite;
        feel.spark(sprite.body!.center);
        sprite.destroy();
      },
      // Called once per wall tile: a bullet destroyed at the first tile is gone at the next.
      (bullet) => (bullet as Phaser.Physics.Arcade.Sprite).active,
    );
    // Overlap runs every physics step; a per-frame check lets fast bullets skip past bodies.
    scene.physics.add.overlap(
      this.bullets,
      bodyGroup,
      (bullet, body) => this.hit(bullet as Phaser.Physics.Arcade.Sprite, body as Body),
      (bullet, body) => (bullet as Phaser.Physics.Arcade.Sprite).getData('faction') !== (body as Body).faction,
    );
    this.parts = scene.physics.add.group();
    scene.physics.add.overlap(
      this.bullets,
      this.parts,
      (bullet, part) => this.hitPart(bullet as Phaser.Physics.Arcade.Sprite, part as Part),
      // A bullet that hit a body earlier in the same step is already gone.
      (bullet, part) => (bullet as Phaser.Physics.Arcade.Sprite).active
        && (bullet as Phaser.Physics.Arcade.Sprite).getData('faction') !== (part as Part).faction,
    );
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const grenade of this.grenades) this.removeGrenade(grenade);
      this.grenades = [];
      for (const ring of this.auras.values()) ring.destroy();
      this.auras.clear();
    });
  }

  private damageOf(from: Body, damage: number): number {
    const base = attackDamage(damage, from.elite);
    return from.faction === 'player' ? base * this.getStats().damageMultiplier : base;
  }

  get bulletsFired(): number {
    return this.fired;
  }

  addPart(part: Part): void {
    this.parts.add(part);
    (part.body as Phaser.Physics.Arcade.Body).setCircle(part.radius);
  }

  private partsOf(faction: Faction): Part[] {
    return (this.parts.getChildren() as Part[]).filter((p) => p.active && p.faction === faction);
  }

  shoot(from: Body, attack: Attack<'shoot'>, aim: Vec2): void {
    audio().play('shot');
    for (const dir of spreadDirections(aim, attack.count, attack.spreadDeg)) {
      const offset = from.def.radius + BULLET_RADIUS + 1;
      const bullet = this.bullets.create(from.x + dir.x * offset, from.y + dir.y * offset, BULLET.key) as Phaser.Physics.Arcade.Sprite;
      // setCircle takes source pixels before scaling: radius and offsets are divided by the scale.
      const s = BULLET.scale;
      const half = BULLET.size / 2;
      bullet.setScale(s).setOrigin(0.5, (half + SHOT_HEIGHT / s) / BULLET.size).setDepth(DEPTH.effect);
      bullet.setCircle(BULLET_RADIUS / s, half - BULLET_RADIUS / s, half + SHOT_HEIGHT / s - BULLET_RADIUS / s);
      bullet.setTint(from.faction === 'player' ? PLAYER_COLOR : ENEMY_SHOT_COLOR);
      bullet.setVelocity(dir.x * attack.projectileSpeed, dir.y * attack.projectileSpeed);
      bullet.setData({ faction: from.faction, damage: this.damageOf(from, attack.damage) });
      this.fired++;
    }
  }

  melee(from: Body, attack: Attack<'melee'>, aim: Vec2, time: number): void {
    audio().play('melee-hit');
    const damage = this.damageOf(from, attack.damage);
    for (const target of [...this.getBodies()]) {
      // A kill can kill the attacker back (host exit blast): a dead one hits nothing more.
      if (!from.active) return;
      if (target.faction === from.faction) continue;
      if (inMeleeArc(from, aim, target, target.def.radius, attack.range, MELEE_ARC_DEG)) {
        this.strike(target, damage, time, from);
      }
    }
    if (!from.active) return;
    for (const part of this.partsOf(opposite(from.faction))) {
      if (inMeleeArc(from, aim, part, part.radius, attack.range, MELEE_ARC_DEG)) part.takeDamage(damage);
    }
  }

  throwGrenade(from: Body, attack: Attack<'grenade'>, aimAt: Vec2, time: number): void {
    const dx = aimAt.x - from.x;
    const dy = aimAt.y - from.y;
    const distance = Math.hypot(dx, dy);
    const scale = distance > attack.range ? attack.range / distance : 1;
    const to = { x: from.x + dx * scale, y: from.y + dy * scale };
    audio().play('grenade-throw');
    this.grenades.push({
      from: { x: from.x, y: from.y }, to, thrownAt: time, fuseMs: attack.fuse * 1000,
      victims: opposite(from.faction), damage: this.damageOf(from, attack.damage), radius: attack.radius,
      landing: this.scene.add.circle(to.x, to.y, attack.radius).setStrokeStyle(2, LANDING_COLOR, 0.6),
      shadow: this.scene.add.image(from.x, from.y, SHADOW.key)
        .setOrigin(0.5, SHADOW.originY).setScale(GRENADE.shadowScale).setDepth(DEPTH.shadow),
      shell: this.scene.add.image(from.x, from.y, GRENADE.key).setScale(GRENADE.scale).setDepth(DEPTH.effect),
    });
  }

  slam(from: Body, attack: Attack<'slam'>, time: number): void {
    audio().play('slam');
    this.feel.impact(from, attack.radius);
    this.slamRing(from, attack.radius);
    const damage = this.damageOf(from, attack.damage);
    const victims = this.getBodies().filter((b) => b.faction !== from.faction);
    const hit = new Set(explosionTargets(
      from, attack.radius, victims.map((b) => ({ id: b.uid, pos: { x: b.x, y: b.y }, radius: b.def.radius })),
    ));
    for (const target of victims) {
      if (!from.active) return;
      if (!hit.has(target.uid)) continue;
      const dx = target.x - from.x;
      const dy = target.y - from.y;
      const len = Math.hypot(dx, dy);
      const blocked = target.armourTurns(from);
      this.strike(target, damage, time, from);
      if (target.active && !blocked) target.knockBack(len > 0 ? { x: dx / len, y: dy / len } : from.facing, attack.knockback, time);
    }
    if (!from.active) return;
    this.blastParts(from, attack.radius, damage, opposite(from.faction));
  }

  explode(at: Vec2, radius: number, damage: number, time: number, victims: Faction, exclude?: Body): void {
    const targets = this.getBodies().filter((b) => b.faction === victims && b !== exclude);
    const hit = new Set(
      // Body centres, not sprites: a blast fired mid physics step must see where bodies are now.
      explosionTargets(at, radius, targets.map((b) => ({ id: b.uid, pos: { x: b.body.center.x, y: b.body.center.y }, radius: b.def.radius }))),
    );
    for (const body of targets) if (hit.has(body.uid)) this.strike(body, damage, time, at);
    this.blastParts(at, radius, damage, victims);
    this.explosionFx(at, radius);
    this.feel.impact(at, radius);
  }

  explosionFx(at: Vec2, radius: number): void {
    audio().play('explosion');
    const scale = Math.max(1, Math.round(radius / EXPLOSION_RADIUS_PER_SCALE));
    const fx = this.scene.add.sprite(at.x, at.y, EXPLOSION.key).setScale(scale).setDepth(DEPTH.effect);
    fx.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => fx.destroy());
    fx.play(EXPLOSION.anim);
  }

  private blastParts(at: Vec2, radius: number, damage: number, victims: Faction): void {
    const parts = this.partsOf(victims);
    const hit = new Set(explosionTargets(at, radius, parts.map((p, i) => ({ id: i, pos: { x: p.x, y: p.y }, radius: p.radius }))));
    parts.forEach((part, i) => {
      if (hit.has(i)) part.takeDamage(damage);
    });
  }

  update(time: number, dtSec: number): void {
    const bounds = this.scene.physics.world.bounds;
    for (const child of this.bullets.getChildren()) {
      const bullet = child as Phaser.Physics.Arcade.Sprite;
      if (!bounds.contains(bullet.x, bullet.y)) bullet.destroy();
    }
    this.updateGrenades(time);
    this.updateAuras(time, dtSec);
  }

  private updateGrenades(time: number): void {
    const landed: Grenade[] = [];
    for (const grenade of this.grenades) {
      const t = Math.min(1, (time - grenade.thrownAt) / grenade.fuseMs);
      const x = grenade.from.x + (grenade.to.x - grenade.from.x) * t;
      const y = grenade.from.y + (grenade.to.y - grenade.from.y) * t;
      grenade.shadow.setPosition(x, y);
      grenade.shell.setPosition(x, y - 4 * GRENADE_ARC_PX * t * (1 - t));
      if (t >= 1) landed.push(grenade);
    }
    if (landed.length === 0) return;
    this.grenades = this.grenades.filter((g) => !landed.includes(g));
    for (const grenade of landed) {
      this.removeGrenade(grenade);
      this.explode(grenade.to, grenade.radius, grenade.damage, time, grenade.victims);
    }
  }

  private removeGrenade(grenade: Grenade): void {
    grenade.shadow.destroy();
    grenade.shell.destroy();
    grenade.landing.destroy();
  }

  private updateAuras(time: number, dtSec: number): void {
    const bodies = this.getBodies();
    for (const [medic, ring] of this.auras) {
      if (!bodies.includes(medic)) {
        ring.destroy();
        this.auras.delete(medic);
      }
    }
    for (const medic of bodies) {
      const { ability } = medic.def;
      if (ability.kind !== 'heal') continue;
      let ring = this.auras.get(medic);
      if (!ring) {
        ring = this.scene.add.circle(medic.x, medic.y, ability.auraRadius).setStrokeStyle(2, AURA_COLOR, AURA_ALPHA);
        this.auras.set(medic, ring);
      }
      const active = medic.faction === 'enemy' && time >= medic.stunnedUntil;
      ring.setPosition(medic.x, medic.y).setVisible(active);
      if (!active) continue;
      for (const other of bodies) {
        if (other === medic || other.faction !== 'enemy' || other.collapsed) continue;
        if (Math.hypot(other.x - medic.x, other.y - medic.y) > ability.auraRadius) continue;
        other.hp = Math.min(other.def.maxHp, other.hp + ability.auraRate * dtSec);
      }
    }
  }

  private slamRing(at: Vec2, radius: number): void {
    const ring = this.scene.add.circle(at.x, at.y, radius, SLAM_COLOR, 0.35).setScale(0.2);
    this.scene.tweens.add({
      targets: ring, scale: 1, alpha: 0, duration: SLAM_MS, onComplete: () => ring.destroy(),
    });
  }

  private strike(target: Body, damage: number, time: number, source: Vec2): void {
    const at = { x: target.body.center.x, y: target.body.center.y };
    if (target.takeDamage(damage, time, source)) this.feel.spark(at);
  }

  private hit(bullet: Phaser.Physics.Arcade.Sprite, target: Body): void {
    const ability = target.def.ability;
    const blocked = ability.kind === 'shield' && isBlockedByShield(target.facing, bullet.body!.velocity, ability.arcDeg);
    const damage = bullet.getData('damage') as number;
    const source = { x: bullet.body!.center.x, y: bullet.body!.center.y };
    bullet.destroy();
    this.feel.spark(source);
    if (!blocked) target.takeDamage(damage, this.getTime(), source);
  }

  private hitPart(bullet: Phaser.Physics.Arcade.Sprite, part: Part): void {
    const damage = bullet.getData('damage') as number;
    this.feel.spark(bullet.body!.center);
    bullet.destroy();
    part.takeDamage(damage);
  }
}
