import { BASE_STATS } from '../config/balance';
import { COMBAT_ROOMS_PER_FLOOR, FLOORS } from '../config/floors';
import { ALL_MUTATIONS } from '../config/mutations';
import { biomassFor, runStart, unlockedMutations, type RunStart, type SaveData } from './meta';
import type { CarriedHost, MutationId, Rarity, RoomId, RoomKind, RunCounters, RunState } from './types';

export interface RunUpgrades extends RunStart {
  pool: MutationId[];
}

export const NO_UPGRADES: RunUpgrades = {
  stats: BASE_STATS, mutations: [], rerolls: 0, thickSkin: false, pool: ALL_MUTATIONS,
};

export function runUpgrades(save: SaveData, rand: () => number): RunUpgrades {
  return { ...runStart(save, BASE_STATS, rand), pool: unlockedMutations(save) };
}

function shuffled<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function floorRoute(floor: number, rand: () => number): RoomId[] {
  const { start, pool, boss } = FLOORS[floor];
  return [start, ...shuffled(pool, rand).slice(0, COMBAT_ROOMS_PER_FLOOR), boss];
}

export function createRun(rand: () => number, now: number, floor = 0, upgrades = NO_UPGRADES): RunState {
  return {
    floor,
    route: floorRoute(floor, rand),
    roomIndex: 0,
    mutations: [...upgrades.mutations],
    carriedHost: null,
    leapReadyIn: 0,
    dashReadyIn: 0,
    startedAt: now,
    baseStats: { ...upgrades.stats },
    pool: [...upgrades.pool],
    rerolls: upgrades.rerolls,
    thickSkin: upgrades.thickSkin,
    thickSkinReady: upgrades.thickSkin,
    counters: { kills: 0, possessions: 0, combatRoomsCleared: 0, bossesBeaten: 0 },
  };
}

export function addCount(run: RunState, counter: keyof RunCounters): RunState {
  return { ...run, counters: { ...run.counters, [counter]: run.counters[counter] + 1 } };
}

export function runBiomass(run: RunState): number {
  return biomassFor(run.counters);
}

export function spendReroll(run: RunState): RunState {
  if (run.rerolls <= 0) throw new Error('No rerolls left');
  return { ...run, rerolls: run.rerolls - 1 };
}

export function currentRoom(run: RunState): RoomId {
  return run.route[run.roomIndex];
}

export function roomKind(id: RoomId): RoomKind {
  if (FLOORS.some((f) => f.start === id)) return 'start';
  if (FLOORS.some((f) => f.boss === id)) return 'boss';
  return 'combat';
}

export function isBossRoom(run: RunState): boolean {
  return run.roomIndex === run.route.length - 1;
}

export function isLastFloor(run: RunState): boolean {
  return run.floor === FLOORS.length - 1;
}

export function advanceRoom(
  run: RunState, carriedHost: CarriedHost | null, leapReadyIn: number, dashReadyIn: number,
): RunState {
  if (isBossRoom(run)) throw new Error('No room after the boss room');
  return { ...run, roomIndex: run.roomIndex + 1, carriedHost: carriedHost && { ...carriedHost }, leapReadyIn, dashReadyIn };
}

export function advanceFloor(run: RunState, rand: () => number): RunState {
  if (!isBossRoom(run)) throw new Error('A floor ends only in its boss room');
  if (isLastFloor(run)) throw new Error('No floor after the last one');
  const floor = run.floor + 1;
  return {
    ...run, floor, route: floorRoute(floor, rand), roomIndex: 0, carriedHost: null, leapReadyIn: 0, dashReadyIn: 0,
    thickSkinReady: run.thickSkin,
  };
}

export function roomsCleared(run: RunState, victory: boolean): number {
  const perFloor = COMBAT_ROOMS_PER_FLOOR + 2;
  return run.floor * perFloor + run.roomIndex + (victory ? 1 : 0);
}

export function takeMutation(run: RunState, id: MutationId): RunState {
  if (run.mutations.includes(id)) throw new Error(`Mutation already taken: ${id}`);
  return { ...run, mutations: [...run.mutations, id] };
}

export function offerMutations(
  all: MutationId[],
  taken: MutationId[],
  rand: () => number,
  count: number,
  rarityOf: (id: MutationId) => Rarity,
  rareChance: number,
): MutationId[] {
  const remaining = shuffled(all.filter((id) => !taken.includes(id)), rand);
  const pools: Record<Rarity, MutationId[]> = {
    common: remaining.filter((id) => rarityOf(id) === 'common'),
    rare: remaining.filter((id) => rarityOf(id) === 'rare'),
  };
  const offer: MutationId[] = [];
  while (offer.length < count) {
    const wanted: Rarity = rand() < rareChance ? 'rare' : 'common';
    const pool = pools[wanted].length > 0 ? pools[wanted] : pools[wanted === 'rare' ? 'common' : 'rare'];
    const next = pool.pop();
    if (next === undefined) break;
    offer.push(next);
  }
  return offer;
}

export function rerollOffer(
  all: MutationId[],
  taken: MutationId[],
  shown: MutationId[],
  rand: () => number,
  rarityOf: (id: MutationId) => Rarity,
  rareChance: number,
): MutationId[] {
  const fresh = offerMutations(all, [...taken, ...shown], rand, shown.length, rarityOf, rareChance);
  const cards = [...fresh, ...shuffled(shown, rand)];
  // A stable sort, so unseen cards stay ahead within each rarity.
  if (rareChance >= 1) cards.sort((a, b) => Number(rarityOf(b) === 'rare') - Number(rarityOf(a) === 'rare'));
  return cards.slice(0, shown.length);
}

export type TutorialStep = 'move' | 'leap' | 'attack' | 'eject' | 'door';

export const TUTORIAL_STEPS: readonly TutorialStep[] = ['move', 'leap', 'attack', 'eject', 'door'];

export function isTutorialRoom(run: RunState, tutorialDone: boolean): boolean {
  return !tutorialDone && run.floor === 0 && roomKind(currentRoom(run)) === 'start';
}

export function tutorialStep(done: ReadonlySet<TutorialStep>): TutorialStep | null {
  return TUTORIAL_STEPS.find((step) => !done.has(step)) ?? null;
}
