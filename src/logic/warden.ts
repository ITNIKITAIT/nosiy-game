import { WARDEN } from '../config/bosses';
import type { Vec2 } from './types';

const EDGE_EPS = 1e-9;

export function armourBlocks(facing: Vec2, pos: Vec2, source: Vec2, arcDeg: number): boolean {
  const dx = source.x - pos.x;
  const dy = source.y - pos.y;
  const toSource = Math.hypot(dx, dy);
  const facingLen = Math.hypot(facing.x, facing.y);
  if (toSource === 0 || facingLen === 0) return false;
  const cos = (facing.x * dx + facing.y * dy) / (facingLen * toSource);
  return cos >= Math.cos((arcDeg / 2) * (Math.PI / 180)) - EDGE_EPS;
}

function wrapAngle(rad: number): number {
  const wrapped = (((rad + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return wrapped === -Math.PI ? Math.PI : wrapped;
}

export function turnToward(current: number, desired: number, maxRadPerSec: number, dt: number): number {
  const diff = wrapAngle(desired - current);
  const max = maxRadPerSec * dt;
  return wrapAngle(current + Math.max(-max, Math.min(max, diff)));
}

export function wardenTurnRate(hpFraction: number): number {
  const deg = hpFraction <= WARDEN.enragedAt ? WARDEN.enragedTurnDegPerSec : WARDEN.turnDegPerSec;
  return (deg * Math.PI) / 180;
}
