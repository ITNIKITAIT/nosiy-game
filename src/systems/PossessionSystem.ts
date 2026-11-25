import Phaser from 'phaser';
import {
  EJECT_INVULN, EXIT_DAMAGE_FRACTION, LEAP_COOLDOWN, LEAP_SPEED, RETURN_STUN, SECOND_SKIN_INVULN,
} from '../config/balance';
import { BODY_ART, bodyOriginY, DEPTH, PLAYER_COLOR } from '../config/sprites';
import type { Body, HybridAttack } from '../entities/Body';
import type { Controller, PlayerController } from '../entities/controllers';
import { canPossessBoss } from '../logic/boss';
import { attackDamage } from '../logic/combat';
import { canPossess, decayHp, hpAfterExit, hpOnPossess, pickLeapTarget, possessThreshold } from '../logic/possession';
import type { CarriedHost, RunStats, Vec2 } from '../logic/types';
import { audio } from './Audio';
import type { CombatSystem } from './CombatSystem';

const RING_GAP = 4;
const RING_WIDTH = 2;
const RING_FLATTEN = 0.5;
const RING_LOW_HP = 0.25;
const RING_PULSE_MS = 400;
const TRAIL_LENGTH = 6;
const TRAIL_STEP_MS = 25;
const TRAIL_ALPHA = 0.5;
const TRAIL_FADE_PER_SEC = 2;
const PUPPET_DASHES = 12;

export function isPossessable(body: Body, bare: boolean): boolean {
  if (body.def.boss) return body.faction === 'enemy' && canPossessBoss(body);
  return canPossess(
    { faction: body.faction, hp: body.hp, maxHp: body.def.maxHp }, possessThreshold(body.elite, bare),
  );
}

type Flight = { target: Body; to: Vec2; protectedUntil: number; hybrid: HybridAttack | null; bare: boolean };
type Puppet = { body: Body; until: number };

export interface ControllerFactory {
  enemy(): Controller;
  puppet(puppet: Body): Controller;
}

export class PossessionSystem {
  host: Body | null = null;
  thickSkinReady = false;
  private flight: Flight | null = null;
  private leapReadyAt = 0;
  private acquiredAt = 0;
  private ring: Phaser.GameObjects.Ellipse | null = null;
  private readonly trail: Phaser.GameObjects.Image[];
  private trailNext = 0;
  private trailAt = 0;
  private puppets: Puppet[] = [];
  private readonly puppetRings: Phaser.GameObjects.Graphics;

  constructor(
    private readonly scene: Phaser.Scene,
    public readonly parasite: Body,
    private readonly combat: CombatSystem,
    private readonly getStats: () => RunStats,
    private readonly getBodies: () => Body[],
    private readonly player: PlayerController,
    private readonly getTime: () => number,
    private readonly controllers: ControllerFactory,
  ) {
    this.puppetRings = scene.add.graphics({ lineStyle: { width: RING_WIDTH, color: parasite.def.color } });
    const art = BODY_ART.parasite;
    this.trail = Array.from({ length: TRAIL_LENGTH }, () => scene.add.image(0, 0, art.sheet, 0)
      .setOrigin(0.5, bodyOriginY(art)).setScale(art.scale).setDepth(DEPTH.ring)
      .setTint(PLAYER_COLOR).setTintMode(Phaser.TintModes.FILL).setAlpha(0));
    parasite.blockHit = (time) => this.spendThickSkin(time);
    scene.events.on('body-died', this.onBodyDied, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off('body-died', this.onBodyDied, this));
  }

  get avatar(): Body {
    return this.host ?? this.parasite;
  }

  get leaping(): boolean {
    return this.flight !== null;
  }

  get leapCooldownMs(): number {
    return LEAP_COOLDOWN * this.getStats().leapCooldownMultiplier * 1000;
  }

  tryLeap(cursor: Vec2, time: number): boolean {
    if (this.leaping || time < this.leapReadyAt) return false;
    const stats = this.getStats();
    const range = this.host ? stats.leapRange : stats.nakedLeapRange;
    const from = { x: this.avatar.x, y: this.avatar.y };
    const enemies = this.getBodies().filter((b) => b.faction === 'enemy');
    const bare = !this.host;
    // Elites are targets at any HP and fail on landing above threshold; elite bosses are not.
    const candidates = enemies.map((b) => ({
      id: b.uid, pos: { x: b.x, y: b.y }, possessable: (b.elite && !b.def.boss) || isPossessable(b, bare),
    }));
    const targetId = pickLeapTarget(from, cursor, candidates, range);
    const target = enemies.find((b) => b.uid === targetId);
    if (!target) return false;

    this.leapReadyAt = time + this.leapCooldownMs;
    audio().play('leap');
    const hybrid = this.leave(time, 'leap', target);

    this.flight = {
      target, to: { x: target.x, y: target.y }, protectedUntil: this.parasite.invulnerableUntil, hybrid, bare,
    };
    this.parasite.disableBody(false, false);
    this.parasite.invulnerableUntil = Infinity;
    return true;
  }

  possess(target: Body, time: number, hybrid: HybridAttack | null, onPossessEffects = true): void {
    target.faction = 'player';
    target.controller = this.player;
    target.recover(Infinity);
    if (onPossessEffects) {
      audio().play('possess');
      const stats = this.getStats();
      target.hp = hpOnPossess(target.hp, target.def.maxHp, stats.possessHealFraction);
      if (stats.possessStunRadius > 0) {
        const stunnedUntil = time + stats.possessStunDuration * 1000;
        for (const b of this.getBodies()) {
          if (b.faction === 'enemy' && Math.hypot(b.x - target.x, b.y - target.y) <= stats.possessStunRadius) {
            b.stun(stunnedUntil, time);
          }
        }
      }
    }

    this.host = target;
    target.hybrid = hybrid;
    this.acquiredAt = time;
    this.parasite.disableBody(false, true);
    this.parasite.setPosition(target.x, target.y);
    this.removeParasite();

    const ringRadius = target.def.radius + RING_GAP;
    this.ring = this.scene.add
      .ellipse(target.x, target.y, ringRadius * 2, ringRadius * 2 * RING_FLATTEN)
      .setStrokeStyle(RING_WIDTH, PLAYER_COLOR).setDepth(DEPTH.ring);

    this.scene.events.emit('possessed', target);
  }

  leapReadyIn(time: number): number {
    return Math.max(0, this.leapReadyAt - time);
  }

  carry(time: number): CarriedHost | null {
    const host = this.host;
    if (!host) return null;
    const { hybrid } = host;
    return {
      type: host.def.id,
      hp: host.hp,
      elite: host.elite,
      abilityReadyIn: Math.max(0, host.abilityReadyAt - time),
      hybrid: hybrid && hybrid.until > time ? { attack: hybrid.attack, leftMs: hybrid.until - time } : null,
    };
  }

  resume(body: Body, carried: CarriedHost, time: number): void {
    if (carried.elite) body.makeElite();
    body.hp = carried.hp;
    body.abilityReadyAt = time + carried.abilityReadyIn;
    const hybrid = carried.hybrid && { attack: carried.hybrid.attack, until: time + carried.hybrid.leftMs };
    this.possess(body, time, hybrid, false);
  }

  delayLeap(readyIn: number, time: number): void {
    this.leapReadyAt = time + readyIn;
  }

  leave(time: number, mode: 'leap' | 'tear', exclude?: Body): HybridAttack | null {
    const host = this.host;
    if (!host) return null;
    const at = this.release(host, time);
    audio().play(mode === 'tear' ? 'tear' : 'eject');
    const stats = this.getStats();
    const blast = host.def.exitBlast;
    // Before the side change: the host is still the player's, so its own blast cannot hit it.
    if (blast) this.combat.explode(at, blast.radius, attackDamage(blast.damage, host.elite), time, 'enemy', exclude);
    const hybrid = mode === 'leap' && stats.hybridDuration > 0
      ? { attack: host.attackDef, until: time + stats.hybridDuration * 1000 }
      : null;
    host.hp = hpAfterExit(host.hp, host.def.maxHp, EXIT_DAMAGE_FRACTION);
    if (host.hp <= 0) host.die();
    else if (stats.puppetDuration > 0) {
      host.controller = this.controllers.puppet(host);
      this.puppets.push({ body: host, until: time + stats.puppetDuration * 1000 });
    } else this.turnHostile(host, time);
    return hybrid;
  }

  expirePuppets(time: number): void {
    const left: Puppet[] = [];
    for (const puppet of this.puppets) {
      if (!puppet.body.active) continue;
      if (time < puppet.until) left.push(puppet);
      else this.turnHostile(puppet.body, time);
    }
    this.puppets = left;
  }

  update(time: number, dtSec: number): void {
    if (this.flight) this.fly(this.flight, time, dtSec);
    this.drawTrail(time, dtSec);
    this.drawPuppetRings();
    const host = this.host;
    if (!host) return;
    const occupiedSec = Math.min(dtSec, (time - this.acquiredAt) / 1000);
    host.hp = decayHp(host.hp, host.def.decayPerSec, this.getStats().decayMultiplier, occupiedSec);
    if (host.hp <= 0) {
      host.die();
      return;
    }
    this.parasite.setPosition(host.x, host.y);
    const low = host.hp < host.def.maxHp * RING_LOW_HP;
    const pulse = low ? Math.sin((time / RING_PULSE_MS) * Math.PI * 2) : 0;
    this.ring?.setPosition(host.x, host.y).setAlpha(1 - 0.6 * Math.abs(pulse)).setScale(1 + 0.12 * pulse);
  }

  private drawTrail(time: number, dtSec: number): void {
    for (const ghost of this.trail) if (ghost.alpha > 0) ghost.setAlpha(Math.max(0, ghost.alpha - TRAIL_FADE_PER_SEC * dtSec));
    const flight = this.flight;
    if (!flight || time < this.trailAt) return;
    this.trailAt = time + TRAIL_STEP_MS;
    const { parasite } = this;
    this.trail[this.trailNext]
      .setPosition(parasite.x, parasite.y)
      .setFlipX(flight.to.x < parasite.x)
      .setAlpha(TRAIL_ALPHA);
    this.trailNext = (this.trailNext + 1) % TRAIL_LENGTH;
  }

  private spendThickSkin(time: number): boolean {
    if (!this.thickSkinReady) return false;
    const { parasite } = this;
    this.thickSkinReady = false;
    parasite.invulnerableUntil = time + SECOND_SKIN_INVULN * 1000;
    parasite.flash();
    return true;
  }

  private turnHostile(body: Body, time: number): void {
    const stats = this.getStats();
    body.faction = 'enemy';
    body.controller = this.controllers.enemy();
    body.stun(time + RETURN_STUN * 1000, time);
    if (stats.acidDps > 0) body.ignite(stats.acidDps, stats.acidDuration, time);
  }

  private drawPuppetRings(): void {
    this.puppetRings.clear();
    const dash = Math.PI / PUPPET_DASHES;
    for (const { body } of this.puppets) {
      if (!body.active) continue;
      for (let i = 0; i < PUPPET_DASHES; i++) {
        this.puppetRings.beginPath();
        this.puppetRings.arc(body.x, body.y, body.def.radius + RING_GAP, i * 2 * dash, i * 2 * dash + dash);
        this.puppetRings.strokePath();
      }
    }
  }

  private fly(flight: Flight, time: number, dtSec: number): void {
    const { parasite } = this;
    if (flight.target.active) flight.to = { x: flight.target.x, y: flight.target.y };
    const dx = flight.to.x - parasite.x;
    const dy = flight.to.y - parasite.y;
    const remaining = Math.hypot(dx, dy);
    const stepPx = LEAP_SPEED * dtSec;
    if (remaining <= stepPx) {
      parasite.setPosition(flight.to.x, flight.to.y);
      this.land(flight, time);
      return;
    }
    parasite.setPosition(parasite.x + (dx / remaining) * stepPx, parasite.y + (dy / remaining) * stepPx);
  }

  private land({ target, to, protectedUntil, hybrid, bare }: Flight, time: number): void {
    this.flight = null;
    this.player.clearTaps();
    if (target.active && isPossessable(target, bare)) {
      this.possess(target, time, hybrid);
      return;
    }
    this.leapReadyAt = time;
    this.parasite.enableBody(true, to.x, to.y, true, true);
    this.parasite.invulnerableUntil = Math.max(protectedUntil, time);
  }

  private release(host: Body, time: number): Vec2 {
    // A bullet kill lands mid physics step, before the sprite catches up with its body.
    const at = { x: host.body.center.x, y: host.body.center.y };
    this.host = null;
    host.hybrid = null;
    this.ring?.destroy();
    this.ring = null;
    this.parasite.enableBody(true, at.x, at.y, true, true);
    this.parasite.invulnerableUntil = time + EJECT_INVULN * 1000;
    this.getBodies().push(this.parasite);
    return at;
  }

  private removeParasite(): void {
    const bodies = this.getBodies();
    const i = bodies.indexOf(this.parasite);
    if (i >= 0) bodies.splice(i, 1);
  }

  private onBodyDied(body: Body): void {
    const host = this.host;
    if (body === host) {
      const time = this.getTime();
      const at = this.release(body, time);
      audio().play('eject');
      const blast = body.def.exitBlast;
      if (blast) this.combat.explode(at, blast.radius, attackDamage(blast.damage, body.elite), time, 'enemy');
    } else if (host && body.faction === 'enemy') {
      host.hp = Math.min(host.def.maxHp, host.hp + this.getStats().killHeal);
    }
  }
}
