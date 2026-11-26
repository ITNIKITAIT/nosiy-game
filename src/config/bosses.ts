import type { AttackDef, BossPhase, HostTypeId } from '../logic/types';

export const BOSS_COLLAPSE = { collapseSec: 4, recoverFraction: 0.3 };

export const CHIEF_PHASE_2_AT = 0.66;
export const CHIEF_PHASE_3_AT = 0.33;

const CHIEF_FAN_5: AttackDef = { kind: 'shoot', damage: 10, cooldown: 0.9, projectileSpeed: 380, count: 5, spreadDeg: 50 };

export const CHIEF_ATTACKS: Record<BossPhase, AttackDef> = {
  1: { kind: 'shoot', damage: 10, cooldown: 1.0, projectileSpeed: 380, count: 3, spreadDeg: 30 },
  2: CHIEF_FAN_5,
  3: CHIEF_FAN_5,
};

export const CHIEF_CHARGE = { interval: 4, telegraph: 0.6, duration: 0.4, speedMul: 3.5, damage: 20 };

export const WARDEN = {
  armourArcDeg: 180, turnDegPerSec: 90, enragedTurnDegPerSec: 120, enragedAt: 0.5,
  slamTelegraph: 0.5, slamReach: 10,
};

type Squad = { type: HostTypeId; elite: boolean }[];

export const DIRECTOR = {
  modules: { count: 3, hp: 150, radius: 14, orbit: 64, degPerSec: 60 },
  ring: { count: 12, interval: 3, damage: 10, projectileSpeed: 260 },
  drones: { count: 2, interval: 8, max: 4 },
  armouredSquad: [{ type: 'guard', elite: false }, { type: 'runner', elite: false }] as Squad,
};

export const BOSS_REINFORCEMENTS: Partial<Record<HostTypeId, Squad>> = {
  chief: [{ type: 'guard', elite: false }, { type: 'runner', elite: false }],
  warden: [{ type: 'shield', elite: false }, { type: 'bomber', elite: false }],
  director: [{ type: 'guard', elite: true }, { type: 'heavy', elite: true }],
};

export function bossSquad(id: HostTypeId): Squad {
  const squad = BOSS_REINFORCEMENTS[id];
  if (!squad?.length) throw new Error(`No reinforcement squad for ${id}`);
  return squad;
}
