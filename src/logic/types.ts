export type Vec2 = { x: number; y: number };
export type GridPos = { col: number; row: number };
export type Faction = 'player' | 'enemy';
export type HostTypeId = 'parasite' | 'guard' | 'shield' | 'runner' | 'chief' | 'bomber' | 'heavy' | 'medic'
  | 'warden' | 'director' | 'drone';
export type MutationId =
  | 'thick_shell' | 'shock_leap' | 'rage' | 'fresh_body' | 'long_leap'
  | 'swift_legs' | 'cold_blood' | 'gluttony' | 'acid_blood' | 'puppet' | 'second_skin' | 'hybrid';
export type Rarity = 'common' | 'rare';
export type FloorId = 'lab' | 'barracks' | 'control';
type Pool<F extends string> = `${F}-${'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g'}`;
export type RoomId =
  | 'start' | Pool<'lab'> | 'lab-boss'
  | 'barracks-start' | Pool<'barracks'> | 'barracks-boss'
  | 'control-start' | Pool<'control'> | 'control-boss';
export type RoomKind = 'start' | 'combat' | 'boss';
export type BossPhase = 1 | 2 | 3;

export type AttackDef =
  | { kind: 'none' }
  | { kind: 'shoot'; damage: number; cooldown: number; projectileSpeed: number; count: number; spreadDeg: number }
  | { kind: 'melee'; damage: number; cooldown: number; range: number }
  | { kind: 'grenade'; damage: number; radius: number; cooldown: number; range: number; fuse: number }
  | { kind: 'slam'; damage: number; radius: number; cooldown: number; knockback: number };

export type AbilityDef =
  | { kind: 'none' }
  | { kind: 'dash'; speedMul: number; duration: number; cooldown: number }
  | { kind: 'shield'; arcDeg: number; turnDegPerSec: number }
  | { kind: 'heal'; selfFraction: number; cooldown: number; auraRate: number; auraRadius: number };

export interface HostDef {
  id: HostTypeId; name: string; maxHp: number; speed: number; radius: number; color: number;
  decayPerSec: number; boss: boolean; attack: AttackDef; ability: AbilityDef; preferredRange: number;
  exitBlast?: { damage: number; radius: number };
}

export interface Intent {
  move: Vec2; aim: Vec2 | null; attack: boolean; attack2: boolean; ability: boolean; leap: boolean; eject: boolean;
}

export interface RunStats {
  decayMultiplier: number; leapRange: number; nakedLeapRange: number;
  damageMultiplier: number;
  possessHealFraction: number; possessStunRadius: number; possessStunDuration: number;
  speedMultiplier: number; leapCooldownMultiplier: number; killHeal: number;
  acidDps: number; acidDuration: number; puppetDuration: number; secondSkin: boolean; hybridDuration: number;
}

export interface RoomData {
  id: RoomId; walls: GridPos[]; spawn: GridPos; door: GridPos | null;
  enemies: { type: HostTypeId; at: GridPos; elite?: boolean }[]; reinforcements: GridPos[];
}

export interface FloorDef {
  id: FloorId; name: string; start: RoomId; pool: RoomId[]; boss: RoomId;
  tileset: string;
}

export interface CarriedHost {
  type: HostTypeId; hp: number; elite: boolean; abilityReadyIn: number;
  hybrid: { attack: AttackDef; leftMs: number } | null;
}

export interface RunCounters { kills: number; possessions: number; combatRoomsCleared: number; bossesBeaten: number }

export interface RunState {
  floor: number;
  route: RoomId[]; roomIndex: number; mutations: MutationId[];
  carriedHost: CarriedHost | null;
  leapReadyIn: number;
  dashReadyIn: number;
  startedAt: number;
  baseStats: RunStats;
  pool: MutationId[];
  rerolls: number;
  thickSkin: boolean; thickSkinReady: boolean;
  counters: RunCounters;
}
