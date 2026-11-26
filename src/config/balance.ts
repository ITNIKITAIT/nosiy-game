import type { RunStats } from '../logic/types';

export const TILE = 48;
export const ROOM_COLS = 20;
export const ROOM_ROWS = 12;
export const GAME_WIDTH = TILE * ROOM_COLS;
export const GAME_HEIGHT = TILE * ROOM_ROWS;

export const LEAP_SPEED = 900;
export const LEAP_COOLDOWN = 1.5;
export const EJECT_INVULN = 1.5;
export const EXIT_DAMAGE_FRACTION = 0.35;
export const RETURN_STUN = 1.0;
export const BOSS_REINFORCE_INTERVAL = 12;
export const BOSS_REINFORCE_TELEGRAPH = 1.0;
export const ROOM_START_GRACE = 0.8;
export const SHOOT_RANGE = 450;
export const MELEE_ARC_DEG = 120;
export const RANGE_TOLERANCE = 20;
export const DASH_MIN_DISTANCE = 80;
export const DASH_MAX_DISTANCE = 200;
export const RARE_CHANCE = 0.15;
export const KNOCKBACK_DURATION = 0.2;
export const SECOND_SKIN_INVULN = 0.3;
export const SEPARATION_WEIGHT = 0.6;
export const ELITE_HP_MUL = 1.5;
export const ELITE_DAMAGE_MUL = 1.2;
export const ELITE_POSSESS_AT = 0.5;
export const ELITE_OUTLINE = 0xff3030;

export const BASE_STATS: RunStats = {
  decayMultiplier: 1 / 3,
  leapRange: 160,
  nakedLeapRange: 220,
  damageMultiplier: 1,
  possessHealFraction: 0,
  possessStunRadius: 0,
  possessStunDuration: 0,
  speedMultiplier: 1,
  leapCooldownMultiplier: 1,
  killHeal: 0,
  acidDps: 0,
  acidDuration: 0,
  puppetDuration: 0,
  secondSkin: false,
  hybridDuration: 0,
};
