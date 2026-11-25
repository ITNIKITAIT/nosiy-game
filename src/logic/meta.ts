import { LEAP_COOLDOWN } from '../config/balance';
import { FLOORS } from '../config/floors';
import {
  BIOMASS_PER_BOSS, BIOMASS_PER_KILL, BIOMASS_PER_ROOM, FAST_START_LEAP_CUT, UPGRADE_IDS, UPGRADES,
} from '../config/incubator';
import { ALL_MUTATIONS, MUTATIONS } from '../config/mutations';
import type { MutationId, RunStats } from './types';

export const SAVE_VERSION = 1;
export const VOLUME_STEP = 10;

export type UpgradeId =
  | 'reserve' | 'fast_start' | 'starting_mutation' | 'thick_skin'
  | 'acid_blood' | 'puppet' | 'second_skin' | 'hybrid';

export interface Settings {
  musicVolume: number;
  sfxVolume: number;
  screenShake: boolean;
}

export interface SaveData {
  version: typeof SAVE_VERSION;
  biomass: number;
  upgrades: UpgradeId[];
  settings: Settings;
  tutorialDone: boolean;
  bestFloor: number;
  runs: number;
  wins: number;
}

export interface RunSummary {
  kills: number;
  combatRoomsCleared: number;
  bossesBeaten: number;
}

export interface RunStart {
  stats: RunStats;
  mutations: MutationId[];
  rerolls: number;
  thickSkin: boolean;
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    biomass: 0,
    upgrades: [],
    settings: { musicVolume: 70, sfxVolume: 80, screenShake: true },
    tutorialDone: false,
    bestFloor: 0,
    runs: 0,
    wins: 0,
  };
}

type Fields = Record<string, unknown>;

const isFields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
const volume = (v: unknown, fallback: number): number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100 && (v as number) % VOLUME_STEP === 0
    ? (v as number) : fallback;

export function parseSave(raw: string | null): SaveData {
  const save = defaultSave();
  if (raw === null) return save;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return save;
  }
  if (!isFields(data) || data.version !== SAVE_VERSION) return save;
  const settings = isFields(data.settings) ? data.settings : {};
  const upgrades = Array.isArray(data.upgrades) ? data.upgrades : [];
  const bestFloor = count(data.bestFloor);
  return {
    version: SAVE_VERSION,
    biomass: count(data.biomass),
    upgrades: UPGRADE_IDS.filter((id) => upgrades.includes(id)),
    settings: {
      musicVolume: volume(settings.musicVolume, save.settings.musicVolume),
      sfxVolume: volume(settings.sfxVolume, save.settings.sfxVolume),
      screenShake: typeof settings.screenShake === 'boolean' ? settings.screenShake : save.settings.screenShake,
    },
    tutorialDone: data.tutorialDone === true,
    bestFloor: bestFloor <= FLOORS.length ? bestFloor : 0,
    runs: count(data.runs),
    wins: count(data.wins),
  };
}

export function serializeSave(save: SaveData): string {
  return JSON.stringify(save);
}

export function biomassFor(summary: RunSummary): number {
  return summary.kills * BIOMASS_PER_KILL
    + summary.combatRoomsCleared * BIOMASS_PER_ROOM
    + summary.bossesBeaten * BIOMASS_PER_BOSS;
}

export function recordRun(save: SaveData, result: { summary: RunSummary; floor: number; won: boolean }): SaveData {
  return {
    ...save,
    biomass: save.biomass + biomassFor(result.summary),
    bestFloor: Math.max(save.bestFloor, result.floor + 1),
    runs: save.runs + 1,
    wins: save.wins + (result.won ? 1 : 0),
  };
}

export function canBuy(save: SaveData, id: UpgradeId): boolean {
  return !save.upgrades.includes(id) && save.biomass >= UPGRADES[id].price;
}

export function buy(save: SaveData, id: UpgradeId): SaveData {
  if (!canBuy(save, id)) return save;
  return { ...save, biomass: save.biomass - UPGRADES[id].price, upgrades: UPGRADE_IDS.filter((u) => u === id || save.upgrades.includes(u)) };
}

export function unlockedMutations(save: SaveData): MutationId[] {
  const bought = save.upgrades.map((id) => UPGRADES[id].unlocks);
  return ALL_MUTATIONS.filter((id) => MUTATIONS[id].rarity === 'common' || bought.includes(id));
}

export function runStart(save: SaveData, base: RunStats, rand: () => number): RunStart {
  const owns = (id: UpgradeId) => save.upgrades.includes(id);
  const commons = ALL_MUTATIONS.filter((id) => MUTATIONS[id].rarity === 'common');
  const cut = owns('fast_start') ? (LEAP_COOLDOWN - FAST_START_LEAP_CUT) / LEAP_COOLDOWN : 1;
  return {
    stats: { ...base, leapCooldownMultiplier: base.leapCooldownMultiplier * cut },
    mutations: owns('starting_mutation') ? [commons[Math.floor(rand() * commons.length)]] : [],
    rerolls: owns('reserve') ? 1 : 0,
    thickSkin: owns('thick_skin'),
  };
}
