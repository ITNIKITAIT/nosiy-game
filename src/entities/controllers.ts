import Phaser from 'phaser';
import { SEPARATION_WEIGHT } from '../config/balance';
import { CHIEF_CHARGE } from '../config/bosses';
import { decideIntent, IDLE_INTENT } from '../logic/behavior';
import { chiefPhase, nextChargeState, type ChargeState } from '../logic/boss';
import { attackDamage } from '../logic/combat';
import { separation } from '../logic/pathfinding';
import { turnToward } from '../logic/warden';
import type { BossPhase, HostDef, Intent, Vec2 } from '../logic/types';
import { audio } from '../systems/Audio';
import type { Feel } from '../systems/Feel';
import type { Body } from './Body';

export type ControlIntent = Intent & { aimAt: Vec2 | null; speedMul?: number };

export interface Controller {
  getIntent(body: Body, time: number): ControlIntent;
}

type PlayerKey = 'up' | 'left' | 'down' | 'right' | 'leap' | 'eject' | 'ability';
type TapAction = 'leap' | 'eject' | 'ability' | 'attack' | 'attack2';

export class PlayerController implements Controller {
  private readonly input: Phaser.Input.InputPlugin;
  private readonly keys: Record<PlayerKey, Phaser.Input.Keyboard.Key>;
  private readonly tapped: Record<TapAction, boolean> = {
    leap: false, eject: false, ability: false, attack: false, attack2: false,
  };

  constructor(scene: Phaser.Scene) {
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.input = scene.input;
    this.keys = scene.input.keyboard!.addKeys({
      up: K.W, left: K.A, down: K.S, right: K.D, leap: K.SPACE, eject: K.E, ability: K.SHIFT,
    }) as Record<PlayerKey, Phaser.Input.Keyboard.Key>;
    // Polling misses a press and release in the same frame, so presses are latched until read.
    for (const action of ['leap', 'eject', 'ability'] as const) {
      this.keys[action].on('down', () => {
        this.tapped[action] = true;
      });
    }
    scene.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.leftButtonDown()) this.tapped.attack = true;
      if (pointer.rightButtonDown()) this.tapped.attack2 = true;
    });
  }

  clearTaps(): void {
    for (const action of Object.keys(this.tapped) as TapAction[]) this.tapped[action] = false;
  }

  cursor(): Vec2 {
    const pointer = this.input.activePointer;
    return { x: pointer.worldX, y: pointer.worldY };
  }

  getIntent(body: Body): ControlIntent {
    const { keys } = this;
    const mx = Number(keys.right.isDown) - Number(keys.left.isDown);
    const my = Number(keys.down.isDown) - Number(keys.up.isDown);
    const moveLen = Math.hypot(mx, my);

    const pointer = this.input.activePointer;
    const cursor = this.cursor();
    const ax = cursor.x - body.x;
    const ay = cursor.y - body.y;
    const aimLen = Math.hypot(ax, ay);

    return {
      move: moveLen > 0 ? { x: mx / moveLen, y: my / moveLen } : { x: 0, y: 0 },
      aim: aimLen > 0 ? { x: ax / aimLen, y: ay / aimLen } : null,
      aimAt: cursor,
      attack: this.take('attack') || pointer.leftButtonDown(),
      attack2: this.take('attack2') || pointer.rightButtonDown(),
      ability: this.take('ability'),
      leap: this.take('leap'),
      eject: this.take('eject'),
    };
  }

  private take(action: TapAction): boolean {
    const tapped = this.tapped[action];
    this.tapped[action] = false;
    return tapped;
  }
}

export interface Navigation {
  toward(from: Vec2, radius: number, to: Vec2): Vec2;
  canSee(from: Vec2, to: Vec2): boolean;
  neighbours(self: Body): { pos: Vec2; radius: number }[];
}

function needsSight(def: HostDef): boolean {
  return def.attack.kind === 'shoot' || def.attack.kind === 'grenade';
}

export function bodyFits(nav: Navigation, from: Vec2, to: Vec2, radius: number): boolean {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len === 0) return true;
  const ox = (-(to.y - from.y) / len) * radius;
  const oy = ((to.x - from.x) / len) * radius;
  return nav.canSee({ x: from.x + ox, y: from.y + oy }, { x: to.x + ox, y: to.y + oy })
    && nav.canSee({ x: from.x - ox, y: from.y - oy }, { x: to.x - ox, y: to.y - oy });
}

function idleIntent(): ControlIntent {
  return { ...IDLE_INTENT, move: { ...IDLE_INTENT.move }, aimAt: null };
}

export class EnemyController implements Controller {
  private lastTime: number | null = null;

  constructor(
    private readonly getTarget: () => Vec2 | null,
    private readonly nav: Navigation,
    private readonly activeFrom: number,
  ) {}

  getIntent(body: Body, time: number): ControlIntent {
    if (time < this.activeFrom) return idleIntent();
    const pos = { x: body.x, y: body.y };
    const target = this.getTarget();
    const stunned = body.stunnedAt(time);
    const aimAt = target && { x: target.x, y: target.y };
    const intent: ControlIntent = { ...decideIntent({ pos, def: body.def, stunned }, target), aimAt };
    // The first active frame has no last time: the shield snaps to the target once.
    const dt = this.lastTime === null ? Infinity : Math.max(0, time - this.lastTime) / 1000;
    this.lastTime = time;
    if (target === null || stunned) return intent;

    const { ability } = body.def;
    if (ability.kind === 'shield' && intent.aim) {
      const angle = turnToward(
        Math.atan2(body.facing.y, body.facing.x), Math.atan2(intent.aim.y, intent.aim.x),
        (ability.turnDegPerSec * Math.PI) / 180, dt,
      );
      intent.aim = { x: Math.cos(angle), y: Math.sin(angle) };
    }

    const sees = this.nav.canSee(pos, target);
    const approaching = intent.move.x * (target.x - pos.x) + intent.move.y * (target.y - pos.y) > 0;
    if (!sees || (approaching && !bodyFits(this.nav, pos, target, body.def.radius))) {
      intent.move = this.nav.toward(pos, body.def.radius, target);
    }
    if (!sees && needsSight(body.def)) intent.attack = false;
    const push = separation(pos, this.nav.neighbours(body), body.def.radius);
    const x = intent.move.x + push.x * SEPARATION_WEIGHT;
    const y = intent.move.y + push.y * SEPARATION_WEIGHT;
    const len = Math.hypot(x, y);
    intent.move = len > 0 ? { x: x / len, y: y / len } : { x: 0, y: 0 };
    return intent;
  }
}

const CONTACT_SLACK = 4;

export class BossController implements Controller {
  private readonly base: EnemyController;
  private charge: ChargeState | null = null;
  private phase: BossPhase | null = null;

  constructor(
    private readonly getTarget: () => Body | null,
    nav: Navigation,
    private readonly activeFrom: number,
    private readonly feel: Feel,
  ) {
    this.base = new EnemyController(getTarget, nav, activeFrom);
  }

  get telegraphTo(): Vec2 | null {
    return this.charge?.kind === 'telegraph' ? this.charge.to : null;
  }

  get charging(): boolean {
    return this.charge?.kind === 'charge';
  }

  getIntent(body: Body, time: number): ControlIntent {
    const target = this.getTarget();
    const phase = chiefPhase(body.hp / body.def.maxHp);
    if (this.phase !== null && phase !== this.phase) audio().play('boss-phase');
    this.phase = phase;
    const stunned = time < this.activeFrom || body.stunnedAt(time);
    const hitWall = this.charge?.kind === 'charge' && !body.body.blocked.none;
    this.charge = nextChargeState(this.charge, time, { phase, stunned, target, hitWall });
    const charge = this.charge;
    if (charge === null || charge.kind === 'wait') return this.base.getIntent(body, time);

    const dx = charge.to.x - body.x;
    const dy = charge.to.y - body.y;
    const distance = Math.hypot(dx, dy);
    const intent = idleIntent();
    if (distance > 0) intent.aim = { x: dx / distance, y: dy / distance };
    if (charge.kind === 'telegraph') return intent;

    const touching = target
      && Math.hypot(target.x - body.x, target.y - body.y) <= body.def.radius + target.def.radius + CONTACT_SLACK;
    if (touching && !charge.hit) {
      audio().play('melee-hit');
      this.feel.shake('strong');
      target.takeDamage(attackDamage(CHIEF_CHARGE.damage, body.elite), time, body);
      this.charge = { ...charge, hit: true };
    }
    if (intent.aim && distance > body.def.radius) intent.move = intent.aim;
    intent.speedMul = CHIEF_CHARGE.speedMul;
    return intent;
  }
}
