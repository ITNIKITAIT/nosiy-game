import { ELITE_POSSESS_AT } from '../config/balance';
import type { Faction, Vec2 } from './types';

export function possessThreshold(elite: boolean, bare: boolean): number {
  return elite && !bare ? ELITE_POSSESS_AT : 1;
}

export function canPossess(target: { faction: Faction; hp: number; maxHp: number }, threshold: number): boolean {
  return target.faction === 'enemy' && target.hp / target.maxHp <= threshold;
}

export function pickLeapTarget(
  from: Vec2,
  cursor: Vec2,
  candidates: { id: number; pos: Vec2; possessable: boolean }[],
  range: number,
): number | null {
  let bestId: number | null = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (!c.possessable) continue;
    if (Math.hypot(c.pos.x - from.x, c.pos.y - from.y) > range) continue;
    const toCursor = Math.hypot(c.pos.x - cursor.x, c.pos.y - cursor.y);
    if (toCursor < bestDist) {
      bestDist = toCursor;
      bestId = c.id;
    }
  }
  return bestId;
}

export function decayHp(hp: number, decayPerSec: number, multiplier: number, dtSec: number): number {
  return Math.max(0, hp - decayPerSec * multiplier * dtSec);
}

export function hpAfterExit(hp: number, maxHp: number, fraction: number): number {
  return Math.max(0, hp - maxHp * fraction);
}

export function hpOnPossess(hp: number, maxHp: number, healFraction: number): number {
  return Math.min(maxHp, hp + maxHp * healFraction);
}
