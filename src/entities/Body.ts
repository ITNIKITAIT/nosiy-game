import Phaser from 'phaser';
import { ELITE_OUTLINE, KNOCKBACK_DURATION, SECOND_SKIN_INVULN } from '../config/balance';
import {
  ART_ANIMS, BODY_ART, bodyOriginY, DEPTH, GORE, MUZZLE, PLAYER_COLOR, SHADOW, SHOT_HEIGHT, type ArtAnims, type BodyArt,
  type Dir,
} from '../config/sprites';
import { damageBoss, recoverBoss } from '../logic/boss';
import { applyDamage, eliteHost } from '../logic/combat';
import { armourBlocks } from '../logic/warden';
import type { AttackDef, Faction, HostDef, Vec2 } from '../logic/types';
import { audio } from '../systems/Audio';
import type { CombatSystem } from '../systems/CombatSystem';
import type { ControlIntent, Controller } from './controllers';

const HIT_FLASH_MS = 80;
const BURN_TICK_MS = 1000;
const ACID_TINT = 0x9dff6a;
const OUTLINE_PX = 3;
const OUTLINE_SIDES = [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }];
const MOVING_SPEED_SQ = 20 * 20;
const TURN_BIAS = 1.25;
const LUNGE_PX = 8;
const LUNGE_MS = 140;
const RECOIL_PX = 4;
const RECOIL_MS = 90;
const MUZZLE_MS = 60;
const ATTACK_POSE_MS = 160;
const BOB_PX = 2;
const BOB_PERIOD_MS = 700;
const WOBBLE_PX = 3;
const WOBBLE_PERIOD_MS = 260;
const DEATH_FADE_MS = 140;
const GORE_PIECES = 3;
const GORE_SPREAD_PX = 34;
const GORE_FLY_MS = 260;
const GORE_STAY_MS = 3000;
const GORE_FADE_MS = 800;
const CLANG_COLOR = 0xfff2a8;
const CLANG_RADIUS = 7;
const CLANG_MS = 160;
const COLLAPSE_TILT_DEG = 80;
const COLLAPSE_ALPHA = 0.7;
const COLLAPSE_RING_GAP = 20;
const COLLAPSE_RING_WIDTH = 3;
const COLLAPSE_RING_FLATTEN = 0.5;
const COLLAPSE_BLINK_MS = 400;

let nextUid = 1;

export type HybridAttack = { attack: AttackDef; until: number };

export class Body extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  readonly uid = nextUid++;
  def: HostDef;
  hp: number;
  faction: Faction;
  controller: Controller;
  facing: Vec2 = { x: 1, y: 0 };
  stunnedUntil = 0;
  invulnerableUntil = 0;
  attackOverride: ((body: Body) => AttackDef) | null = null;
  hybrid: HybridAttack | null = null;
  secondSkinReady = false;
  blockHit: ((time: number) => boolean) | null = null;
  abilityReadyAt = 0;
  armourArcDeg: number | null = null;
  attackedAt = -Infinity;
  collapsedUntil: number | null = null;
  private readonly art: BodyArt;
  private readonly animKeys: ArtAnims;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly shadow: Phaser.GameObjects.Image;
  private outline: Phaser.GameObjects.Sprite[] | null = null;
  private muzzle: Phaser.GameObjects.Image | null = null;
  private collapseRing: Phaser.GameObjects.Ellipse | null = null;
  private animKey = '';
  private dir: Dir = 'down';
  private lookLeft = false;
  private stunned = false;
  private lying = false;
  private clock = 0;
  private kick: Vec2 = { x: 0, y: 0 };
  private kickPx = 0;
  private kickMs = 0;
  private kickTotalMs = 1;
  private muzzleMs = 0;
  private poseMs = 0;
  private corpse = false;
  private nextAttackAt = 0;
  private nextAttack2At = 0;
  private burn: { damage: number; nextAt: number; lastAt: number } | null = null;
  private flashTimer: Phaser.Time.TimerEvent | null = null;
  private dashUntil = 0;
  private knockbackUntil = 0;
  private knockback: Vec2 = { x: 0, y: 0 };

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    def: HostDef,
    faction: Faction,
    controller: Controller,
    private readonly combat: CombatSystem,
  ) {
    super(scene, x, y, '__DEFAULT');
    this.def = def;
    this.hp = def.maxHp;
    this.faction = faction;
    this.controller = controller;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    // Hidden by alpha, not setVisible: syncArt copies `visible` onto the art.
    this.setAlpha(0);
    this.setCircle(def.radius, this.width / 2 - def.radius, this.height / 2 - def.radius);

    const art = BODY_ART[def.id];
    this.art = art;
    this.animKeys = ART_ANIMS[art.sheet];
    this.shadow = scene.add.image(x, y, SHADOW.key)
      .setOrigin(0.5, SHADOW.originY).setScale(art.shadowScale).setDepth(DEPTH.shadow);
    this.sprite = scene.add.sprite(x, y, art.sheet).setOrigin(0.5, bodyOriginY(art)).setScale(art.scale);
    // After the physics step has moved the body, so the art is never a frame behind.
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, this.syncArt, this);
    this.once(Phaser.GameObjects.Events.DESTROY, () => {
      scene.events.off(Phaser.Scenes.Events.POST_UPDATE, this.syncArt, this);
      this.shadow.destroy();
      if (!this.corpse) this.sprite.destroy();
      for (const part of this.outline ?? []) part.destroy();
      this.muzzle?.destroy();
      this.collapseRing?.destroy();
    });
  }

  override setTint(topLeft?: number, topRight?: number, bottomLeft?: number, bottomRight?: number): this {
    this.sprite.setTint(topLeft, topRight, bottomLeft, bottomRight);
    return this;
  }

  override setTintMode(mode: number | Phaser.TintModes): this {
    this.sprite.setTintMode(mode);
    return this;
  }

  override clearTint(): this {
    this.sprite.clearTint();
    return this;
  }

  get elite(): boolean {
    return this.outline !== null;
  }

  makeElite(): void {
    if (this.outline) return;
    this.def = eliteHost(this.def);
    this.hp = this.def.maxHp;
    const { art } = this;
    this.outline = OUTLINE_SIDES.map(() => this.scene.add.sprite(this.x, this.y, art.sheet)
      .setOrigin(0.5, bodyOriginY(art)).setScale(art.scale).setTint(ELITE_OUTLINE).setTintMode(Phaser.TintModes.FILL));
  }

  get attackDef(): AttackDef {
    return this.attackOverride?.(this) ?? this.def.attack;
  }

  get burning(): boolean {
    return this.burn !== null;
  }

  get collapsed(): boolean {
    return this.collapsedUntil !== null;
  }

  stunnedAt(time: number): boolean {
    return time < this.stunnedUntil || this.collapsed;
  }

  recover(time: number): void {
    ({ hp: this.hp, collapsedUntil: this.collapsedUntil } = recoverBoss(this, this.def.maxHp, time));
  }

  ignite(dps: number, durationSec: number, time: number): void {
    this.burn = { damage: dps, nextAt: time + BURN_TICK_MS, lastAt: time + durationSec * 1000 };
    if (!this.flashTimer) this.setTint(ACID_TINT);
  }

  stun(until: number, time: number): void {
    this.stunnedUntil = Math.max(this.stunnedUntil, until);
    this.dashUntil = Math.min(this.dashUntil, time);
    this.setVelocity(0, 0);
  }

  knockBack(dir: Vec2, speed: number, time: number): void {
    this.knockback = { x: dir.x * speed, y: dir.y * speed };
    this.knockbackUntil = time + KNOCKBACK_DURATION * 1000;
    this.dashUntil = Math.min(this.dashUntil, time);
  }

  step(time: number, intent: ControlIntent): void {
    this.tickBurn(time);
    if (!this.active) return;
    this.stunned = this.stunnedAt(time);
    if (time < this.knockbackUntil && !this.collapsed) {
      const left = (this.knockbackUntil - time) / (KNOCKBACK_DURATION * 1000);
      this.setVelocity(this.knockback.x * left, this.knockback.y * left);
      return;
    }
    if (this.stunned) {
      this.setVelocity(0, 0);
      return;
    }
    if (intent.aim) this.facing = { ...intent.aim };

    const { ability, speed } = this.def;
    let move = intent.move;
    let speedMul = intent.speedMul ?? 1;
    if (ability.kind === 'heal' && intent.ability && time >= this.abilityReadyAt) {
      this.hp = Math.min(this.def.maxHp, this.hp + ability.selfFraction * this.def.maxHp);
      this.abilityReadyAt = time + ability.cooldown * 1000;
    }
    if (ability.kind === 'dash') {
      if (intent.ability && time >= this.abilityReadyAt) {
        this.dashUntil = time + ability.duration * 1000;
        this.abilityReadyAt = time + ability.cooldown * 1000;
      }
      if (time < this.dashUntil) {
        if (move.x === 0 && move.y === 0) move = this.facing;
        speedMul *= ability.speedMul;
      }
    }
    this.setVelocity(move.x * speed * speedMul, move.y * speed * speedMul);
    this.turnArt(intent.aim ?? move);

    if (intent.attack && time >= this.nextAttackAt) {
      const readyAt = this.fire(this.attackDef, intent, time);
      if (!this.active) return;
      if (readyAt !== null) {
        this.nextAttackAt = readyAt;
        this.attackedAt = time;
      }
    }
    const hybrid = this.hybrid && time < this.hybrid.until ? this.hybrid.attack : null;
    if (hybrid && intent.attack2 && time >= this.nextAttack2At) {
      this.nextAttack2At = this.fire(hybrid, intent, time) ?? this.nextAttack2At;
    }
  }

  takeDamage(amount: number, time: number, source?: Vec2): boolean {
    if (time < this.invulnerableUntil || time < this.dashUntil || this.collapsed) return false;
    if (source && this.armourTurns(source)) {
      this.clang(source);
      return false;
    }
    if (this.blockHit?.(time)) return false;
    if (this.secondSkinReady) {
      this.secondSkinReady = false;
      this.invulnerableUntil = time + SECOND_SKIN_INVULN * 1000;
      this.flash();
      return false;
    }
    const before = this.hp;
    if (this.def.boss && this.faction === 'enemy') {
      ({ hp: this.hp, collapsedUntil: this.collapsedUntil } = damageBoss(this, amount, time));
    } else this.hp = applyDamage(this.hp, amount);
    this.scene.events.emit('body-hurt', this);
    if (this.collapsed) {
      this.setVelocity(0, 0);
      audio().play('boss-phase');
    } else if (this.hp > 0) this.flash();
    else this.die();
    return this.hp < before;
  }

  armourTurns(source: Vec2): boolean {
    // Body centre, not sprite: a bullet hit lands mid physics step.
    return this.armourArcDeg !== null && armourBlocks(this.facing, this.body.center, source, this.armourArcDeg);
  }

  die(): void {
    this.hp = 0;
    this.scene.events.emit('body-died', this);
    this.leaveRemains();
    this.destroy();
  }

  private leaveRemains(): void {
    const { scene, sprite } = this;
    const at = { x: this.x, y: this.y };
    if (this.art.death === 'explode') {
      this.combat.explosionFx(at, this.def.radius * 2);
      return;
    }
    this.corpse = true;
    sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    scene.tweens.add({ targets: sprite, alpha: 0, duration: DEATH_FADE_MS, onComplete: () => sprite.destroy() });

    const pick = (frames: number[]) => frames[Math.floor(Math.random() * frames.length)];
    const gore = [scene.add.image(at.x, at.y, GORE.key, pick(GORE.stains))];
    const chest = at.y - (sprite.displayHeight * sprite.originY) / 2;
    for (let i = 0; i < GORE_PIECES; i++) {
      const angle = Math.random() * Math.PI * 2;
      const reach = GORE_SPREAD_PX * (0.5 + Math.random() / 2);
      const piece = scene.add.image(at.x, chest, GORE.key, pick(GORE.pieces)).setFlipX(Math.random() < 0.5);
      scene.tweens.add({
        targets: piece, x: at.x + Math.cos(angle) * reach, y: at.y + Math.sin(angle) * reach * 0.6,
        duration: GORE_FLY_MS, ease: 'Quad.easeOut',
      });
      gore.push(piece);
    }
    for (const bit of gore) bit.setScale(GORE.scale).setDepth(DEPTH.gore);
    scene.tweens.add({
      targets: gore, alpha: 0, delay: GORE_STAY_MS, duration: GORE_FADE_MS,
      onComplete: () => {
        for (const bit of gore) bit.destroy();
      },
    });
  }

  private turnArt(v: Vec2): void {
    if (v.x === 0 && v.y === 0) return;
    const ax = Math.abs(v.x);
    const ay = Math.abs(v.y);
    const sideways = this.dir === 'left' || this.dir === 'right' ? ax * TURN_BIAS >= ay : ax > ay * TURN_BIAS;
    if (sideways) this.dir = v.x < 0 ? 'left' : 'right';
    else this.dir = v.y < 0 ? 'up' : 'down';
    if (v.x !== 0) this.lookLeft = v.x < 0;
  }

  private syncArt(_time: number, delta: number): void {
    const { sprite, shadow, art, outline } = this;
    this.clock += delta;
    this.muzzleMs -= delta;
    const shown = this.visible;
    sprite.setVisible(shown);
    shadow.setVisible(shown);
    this.muzzle?.setVisible(shown && this.muzzleMs > 0);
    if (outline) for (const part of outline) part.setVisible(shown);
    this.drawCollapse(shown);
    if (!shown) return;

    const { velocity } = this.body;
    const speedSq = velocity.x * velocity.x + velocity.y * velocity.y;
    const moving = speedSq > MOVING_SPEED_SQ;
    let x = this.x;
    let y = this.y - art.lift;
    if (art.lift > 0) y += Math.sin((this.clock / BOB_PERIOD_MS) * Math.PI * 2) * BOB_PX;
    if (art.wobble && moving) {
      const sway = (Math.sin((this.clock / WOBBLE_PERIOD_MS) * Math.PI * 2) * WOBBLE_PX) / Math.sqrt(speedSq);
      x -= velocity.y * sway;
      y += velocity.x * sway;
    }
    if (this.kickMs > 0) {
      this.kickMs = Math.max(0, this.kickMs - delta);
      const push = Math.sin((this.kickMs / this.kickTotalMs) * Math.PI) * this.kickPx;
      x += this.kick.x * push;
      y += this.kick.y * push;
    }
    sprite.setPosition(x, y).setDepth(DEPTH.body + this.y * DEPTH.bodyPerPx);
    shadow.setPosition(this.x, this.y);

    if (this.poseMs > 0) this.poseMs -= delta;
    else {
      const set = this.stunned && this.animKeys.stun ? this.animKeys.stun : moving ? this.animKeys.walk : this.animKeys.idle;
      const key = set[art.faceRightOnly ? 'right' : this.dir];
      if (key !== this.animKey) {
        sprite.play(key);
        this.animKey = key;
      }
    }
    sprite.setFlipX(art.faceRightOnly && this.lookLeft);

    if (outline) {
      for (let i = 0; i < outline.length; i++) {
        const side = OUTLINE_SIDES[i];
        outline[i].setPosition(x + side.x * OUTLINE_PX, y + side.y * OUTLINE_PX)
          .setFrame(sprite.frame.name).setFlipX(sprite.flipX).setDepth(sprite.depth - DEPTH.bodyPerPx / 2);
      }
    }
  }

  private drawCollapse(shown: boolean): void {
    const down = this.collapsed;
    if (down !== this.lying) {
      this.lying = down;
      const originY = down ? 0.5 : bodyOriginY(this.art);
      const angle = down ? (this.lookLeft ? -COLLAPSE_TILT_DEG : COLLAPSE_TILT_DEG) : 0;
      for (const part of [this.sprite, ...(this.outline ?? [])]) {
        part.setOrigin(0.5, originY).setAngle(angle).setAlpha(down ? COLLAPSE_ALPHA : 1);
      }
    }
    if (!down) {
      this.collapseRing?.setVisible(false);
      return;
    }
    const r = this.def.radius + COLLAPSE_RING_GAP;
    this.collapseRing ??= this.scene.add.ellipse(0, 0, r * 2, r * 2 * COLLAPSE_RING_FLATTEN)
      .setStrokeStyle(COLLAPSE_RING_WIDTH, PLAYER_COLOR).setDepth(DEPTH.arc);
    const on = Math.floor(this.clock / COLLAPSE_BLINK_MS) % 2 === 0;
    this.collapseRing.setPosition(this.x, this.y).setVisible(shown).setAlpha(on ? 1 : 0.25);
  }

  private showAttack(attack: AttackDef, aim: Vec2 | null): void {
    const dir = aim ?? this.facing;
    if (aim) this.turnArt(aim);
    const shot = attack.kind === 'shoot';
    this.kick = dir;
    this.kickPx = shot ? -RECOIL_PX : LUNGE_PX;
    this.kickMs = shot ? RECOIL_MS : LUNGE_MS;
    this.kickTotalMs = this.kickMs;
    if (shot) {
      this.muzzle ??= this.scene.add.image(0, 0, MUZZLE.key).setScale(MUZZLE.scale).setDepth(DEPTH.effect);
      const reach = this.def.radius + 4;
      this.muzzle.setPosition(this.x + dir.x * reach, this.y + dir.y * reach - SHOT_HEIGHT);
      this.muzzleMs = MUZZLE_MS;
    }
    const pose = this.art.attack;
    if (pose) {
      this.sprite.stop().setFrame(pose[this.dir]);
      this.animKey = '';
      this.poseMs = ATTACK_POSE_MS;
    }
  }

  flash(): void {
    this.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    this.flashTimer?.remove();
    this.flashTimer = this.scene.time.delayedCall(HIT_FLASH_MS, () => {
      this.flashTimer = null;
      if (!this.active) return;
      this.clearTint();
      if (this.burn) this.setTint(ACID_TINT);
    });
  }

  get flashing(): boolean {
    return this.sprite.tintMode === Phaser.TintModes.FILL && this.sprite.tintTopLeft === 0xffffff;
  }

  private clang(source: Vec2): void {
    const { center } = this.body;
    const dx = source.x - center.x;
    const dy = source.y - center.y;
    const len = Math.hypot(dx, dy);
    const r = this.def.radius;
    const spark = this.scene.add
      .circle(center.x + (dx / len) * r, center.y + (dy / len) * r, CLANG_RADIUS)
      .setStrokeStyle(3, CLANG_COLOR)
      .setDepth(1);
    this.scene.tweens.add({ targets: spark, scale: 2.5, alpha: 0, duration: CLANG_MS, onComplete: () => spark.destroy() });
  }

  private tickBurn(time: number): void {
    while (this.burn && time >= this.burn.nextAt) {
      const { damage, nextAt, lastAt } = this.burn;
      this.burn = nextAt + BURN_TICK_MS <= lastAt ? { damage, nextAt: nextAt + BURN_TICK_MS, lastAt } : null;
      if (!this.burn) this.clearTint();
      this.takeDamage(damage, time);
      if (!this.active) return;
    }
  }

  private fire(attack: AttackDef, { aim, aimAt }: ControlIntent, time: number): number | null {
    switch (attack.kind) {
      case 'none':
        return null;
      case 'shoot':
        if (!aim) return null;
        this.combat.shoot(this, attack, aim);
        break;
      case 'melee':
        if (!aim) return null;
        this.combat.melee(this, attack, aim, time);
        break;
      case 'grenade':
        if (!aimAt) return null;
        this.combat.throwGrenade(this, attack, aimAt, time);
        break;
      case 'slam':
        this.combat.slam(this, attack, time);
        break;
      default: {
        const unknown: never = attack;
        throw new Error(`Unknown attack ${JSON.stringify(unknown)}`);
      }
    }
    // The attack can kill its own attacker (host exit blast): its art is gone by now.
    if (!this.active) return null;
    this.showAttack(attack, aim);
    return time + attack.cooldown * 1000;
  }
}
