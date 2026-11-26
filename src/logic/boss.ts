import { BOSS_COLLAPSE, CHIEF_ATTACKS, CHIEF_CHARGE, CHIEF_PHASE_2_AT, CHIEF_PHASE_3_AT } from '../config/bosses';
import { applyDamage } from './combat';
import type { AttackDef, BossPhase, Vec2 } from './types';

export type BossHealth = { hp: number; collapsedUntil: number | null };

export function damageBoss(boss: BossHealth, amount: number, time: number): BossHealth {
  if (boss.collapsedUntil !== null) return boss;
  const hp = applyDamage(boss.hp, amount);
  return { hp, collapsedUntil: hp > 0 ? null : time + BOSS_COLLAPSE.collapseSec * 1000 };
}

export function recoverBoss(boss: BossHealth, maxHp: number, time: number): BossHealth {
  if (boss.collapsedUntil === null || time < boss.collapsedUntil) return boss;
  return { hp: maxHp * BOSS_COLLAPSE.recoverFraction, collapsedUntil: null };
}

export function canPossessBoss(boss: BossHealth): boolean {
  return boss.collapsedUntil !== null;
}

export function chiefPhase(hpFraction: number): BossPhase {
  if (hpFraction <= CHIEF_PHASE_3_AT) return 3;
  if (hpFraction <= CHIEF_PHASE_2_AT) return 2;
  return 1;
}

export function chiefAttack(phase: BossPhase): AttackDef {
  return CHIEF_ATTACKS[phase];
}

export type ChargeState =
  | { kind: 'wait'; until: number }
  | { kind: 'telegraph'; telegraphAt: number; to: Vec2 }
  | { kind: 'charge'; telegraphAt: number; to: Vec2; hit: boolean };

export interface ChargeInput { phase: BossPhase; stunned: boolean; target: Vec2 | null; hitWall: boolean }

export function nextChargeState(
  state: ChargeState | null,
  time: number,
  { phase, stunned, target, hitWall }: ChargeInput,
): ChargeState | null {
  if (phase !== 3) return null;
  const { interval, telegraph, duration } = CHIEF_CHARGE;
  if (state === null || stunned) return { kind: 'wait', until: time + interval * 1000 };
  switch (state.kind) {
    case 'wait':
      if (time < state.until || target === null) return state;
      return { kind: 'telegraph', telegraphAt: time, to: { x: target.x, y: target.y } };
    case 'telegraph':
      if (time < state.telegraphAt + telegraph * 1000) return state;
      return { kind: 'charge', telegraphAt: state.telegraphAt, to: state.to, hit: false };
    case 'charge':
      if (!hitWall && time < state.telegraphAt + (telegraph + duration) * 1000) return state;
      return { kind: 'wait', until: state.telegraphAt + interval * 1000 };
  }
}
