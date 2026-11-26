import type Phaser from 'phaser';
import { WARDEN } from '../config/bosses';
import type { AttackDef } from '../logic/types';
import { audio } from '../systems/Audio';
import { turnToward, wardenTurnRate } from '../logic/warden';
import type { Body } from './Body';
import { bodyFits, EnemyController, type ControlIntent, type Controller, type Navigation } from './controllers';

const ARMOUR_COLOR = 0xe8d27a;
const SHIELD_COLOR = 0x8a8fb0;
const ARMOUR_WIDTH = 5;
const ARC_ALPHA = 0.7;
const ARMOUR_GAP = 3;
const WARNING_COLOR = 0xff3b30;
const WARNING_FILL_ALPHA = 0.15;

export class WardenController implements Controller {
  private readonly base: EnemyController;
  private lastTime: number | null = null;
  private slamAt: number | null = null;
  private slamReadyAt = 0;
  private enraged = false;

  constructor(
    private readonly getTarget: () => Body | null,
    private readonly nav: Navigation,
    private readonly activeFrom: number,
  ) {
    this.base = new EnemyController(getTarget, nav, activeFrom);
  }

  get warning(): boolean {
    return this.slamAt !== null;
  }

  getIntent(body: Body, time: number): ControlIntent {
    const dt = this.lastTime === null ? 0 : Math.max(0, time - this.lastTime) / 1000;
    this.lastTime = time;
    if (!this.enraged && body.hp / body.def.maxHp <= WARDEN.enragedAt) {
      this.enraged = true;
      audio().play('boss-phase');
    }
    const intent = this.base.getIntent(body, time);
    intent.attack = false;
    const target = this.getTarget();
    if (time < this.activeFrom || body.stunnedAt(time) || !target) {
      this.slamAt = null;
      return intent;
    }

    const toTarget = { x: target.x - body.x, y: target.y - body.y };
    const distance = Math.hypot(toTarget.x, toTarget.y);
    const want = intent.move;
    const moving = want.x !== 0 || want.y !== 0;
    const direct = this.nav.canSee(body, target) && bodyFits(this.nav, body, target, body.def.radius);
    const heading = moving && !direct ? want : toTarget;
    const current = Math.atan2(body.facing.y, body.facing.x);
    const angle = heading.x !== 0 || heading.y !== 0
      ? turnToward(current, Math.atan2(heading.y, heading.x), wardenTurnRate(body.hp / body.def.maxHp), dt)
      : current;
    const facing = { x: Math.cos(angle), y: Math.sin(angle) };
    intent.aim = facing;

    const slam = body.def.attack as Extract<AttackDef, { kind: 'slam' }>;
    if (this.slamAt === null && time >= this.slamReadyAt && distance <= slam.radius + WARDEN.slamReach) {
      this.slamAt = time + WARDEN.slamTelegraph * 1000;
    }
    if (this.slamAt !== null) {
      intent.move = { x: 0, y: 0 };
      if (time >= this.slamAt) {
        intent.attack = true;
        this.slamAt = null;
        this.slamReadyAt = time + slam.cooldown * 1000;
      }
      return intent;
    }

    const along = moving ? (facing.x * want.x + facing.y * want.y) / Math.hypot(want.x, want.y) : 0;
    intent.move = along > 0 ? { x: facing.x * along, y: facing.y * along } : { x: 0, y: 0 };
    return intent;
  }
}

export type FrontArc = { start: number; end: number; radius: number; color: number };

export function frontArc(body: Body): FrontArc | null {
  const { ability } = body.def;
  const arcDeg = body.armourArcDeg ?? (ability.kind === 'shield' ? ability.arcDeg : null);
  if (arcDeg === null || body.collapsed) return null;
  const angle = Math.atan2(body.facing.y, body.facing.x);
  const half = (arcDeg / 2) * (Math.PI / 180);
  return {
    start: angle - half, end: angle + half, radius: body.def.radius + ARMOUR_GAP,
    color: body.armourArcDeg !== null ? ARMOUR_COLOR : SHIELD_COLOR,
  };
}

export function drawFrontArc(g: Phaser.GameObjects.Graphics, body: Body): boolean {
  const arc = frontArc(body);
  if (!arc) return false;
  g.lineStyle(ARMOUR_WIDTH, arc.color, ARC_ALPHA);
  g.beginPath();
  g.arc(body.x, body.y, arc.radius, arc.start, arc.end);
  g.strokePath();
  return true;
}

export function drawWarden(g: Phaser.GameObjects.Graphics, body: Body, brain: WardenController): void {
  if (!brain.warning || body.def.attack.kind !== 'slam') return;
  const { radius } = body.def.attack;
  g.fillStyle(WARNING_COLOR, WARNING_FILL_ALPHA).fillCircle(body.x, body.y, radius);
  g.lineStyle(3, WARNING_COLOR, 0.9).strokeCircle(body.x, body.y, radius);
  g.lineStyle(g.defaultStrokeWidth, g.defaultStrokeColor, g.defaultStrokeAlpha);
}
