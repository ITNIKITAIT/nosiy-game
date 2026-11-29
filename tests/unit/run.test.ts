import { describe, expect, test } from 'vitest';
import { BASE_STATS, LEAP_COOLDOWN, RARE_CHANCE } from '../../src/config/balance';
import { COMBAT_ROOMS_PER_FLOOR, FLOORS } from '../../src/config/floors';
import { ALL_MUTATIONS, MUTATIONS } from '../../src/config/mutations';
import { defaultSave, type SaveData } from '../../src/logic/meta';
import {
  addCount, advanceFloor, advanceRoom, createRun, currentRoom, isBossRoom, isLastFloor, isTutorialRoom, NO_UPGRADES,
  offerMutations, rerollOffer, roomKind, roomsCleared, runBiomass, runUpgrades, spendReroll, takeMutation, TUTORIAL_STEPS,
  tutorialStep, type TutorialStep,
} from '../../src/logic/run';
import type { CarriedHost, MutationId, Rarity, RunState } from '../../src/logic/types';

function seq(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

const rarityOf = (id: MutationId): Rarity => MUTATIONS[id].rarity;

const RUNNER: CarriedHost = {
  type: 'runner', hp: 31, elite: true, abilityReadyIn: 700, hybrid: { attack: { kind: 'none' }, leftMs: 4_000 },
};

function toBoss(run: RunState): RunState {
  let next = run;
  while (!isBossRoom(next)) next = advanceRoom(next, null, 0, 0);
  return next;
}

describe('run state', () => {
  test('маршрут поверху: старт, 4 різні бойові кімнати з пулу поверху, бос', () => {
    FLOORS.forEach((floor, i) => {
      for (let attempt = 0; attempt < 20; attempt++) {
        const run = createRun(Math.random, 1000, i);
        expect(run.floor).toBe(i);
        expect(run.route).toHaveLength(COMBAT_ROOMS_PER_FLOOR + 2);
        expect(run.route[0]).toBe(floor.start);
        expect(run.route.at(-1)).toBe(floor.boss);
        const combat = run.route.slice(1, -1);
        expect(new Set(combat).size).toBe(4);
        for (const id of combat) expect(floor.pool).toContain(id);
      }
    });
  });

  test('новий забіг: перший поверх, стартова кімната, без тіла і мутацій', () => {
    const run = createRun(seq(0.1, 0.7, 0.4), 1000);
    expect(run).toMatchObject({
      floor: 0, roomIndex: 0, mutations: [], carriedHost: null, leapReadyIn: 0, dashReadyIn: 0, startedAt: 1000,
    });
    expect(currentRoom(run)).toBe('start');
    expect(isBossRoom(run)).toBe(false);
    expect(isLastFloor(run)).toBe(false);
  });

  test('createRun не мутує пул поверху', () => {
    const before = structuredClone(FLOORS);
    createRun(seq(0.9, 0.1, 0.5), 0, 1);
    expect(FLOORS).toEqual(before);
  });

  test('вид кімнати', () => {
    expect(roomKind('start')).toBe('start');
    expect(roomKind('barracks-start')).toBe('start');
    expect(roomKind('control-start')).toBe('start');
    expect(roomKind('lab-a')).toBe('combat');
    expect(roomKind('barracks-g')).toBe('combat');
    expect(roomKind('lab-boss')).toBe('boss');
    expect(roomKind('barracks-boss')).toBe('boss');
    expect(roomKind('control-boss')).toBe('boss');
  });

  test('advanceRoom переносить тіло з таймерами, перезарядку стрибка й ривка, не мутує вхідний стан', () => {
    const run = createRun(seq(0.1, 0.7, 0.4), 1000);
    const before = structuredClone(run);
    const next = advanceRoom(run, RUNNER, 900, 700);
    expect(next).not.toBe(run);
    expect(next.roomIndex).toBe(1);
    expect(next.carriedHost).toEqual(RUNNER);
    expect(next.carriedHost).not.toBe(RUNNER);
    expect(next.leapReadyIn).toBe(900);
    expect(next.dashReadyIn).toBe(700);
    expect(currentRoom(next)).toBe(run.route[1]);
    expect(run).toEqual(before);
  });

  test('advanceRoom у кімнаті боса — помилка', () => {
    const run = toBoss(createRun(seq(0.1, 0.7, 0.4), 0));
    expect(run.roomIndex).toBe(5);
    expect(currentRoom(run)).toBe('lab-boss');
    expect(() => advanceRoom(run, null, 0, 0)).toThrow();
  });

  test('advanceFloor: наступний поверх з його маршрутом, паразит без тіла, мутації лишаються', () => {
    const boss = { ...toBoss(advanceRoom(createRun(seq(0.3), 500), RUNNER, 900, 700)), mutations: ['hybrid'] as MutationId[] };
    const before = structuredClone(boss);
    const next = advanceFloor(boss, seq(0.6, 0.2));
    expect(next).toMatchObject({
      floor: 1, roomIndex: 0, carriedHost: null, leapReadyIn: 0, dashReadyIn: 0, mutations: ['hybrid'], startedAt: 500,
    });
    expect(currentRoom(next)).toBe('barracks-start');
    expect(next.route.at(-1)).toBe('barracks-boss');
    for (const id of next.route.slice(1, -1)) expect(FLOORS[1].pool).toContain(id);
    expect(boss).toEqual(before);
  });

  test('advanceFloor не з кімнати боса — помилка', () => {
    expect(() => advanceFloor(createRun(seq(0.5), 0), seq(0.5))).toThrow();
  });

  test('останній бос — кінець забігу: після третього поверху поверху немає', () => {
    let run = createRun(seq(0.4, 0.8), 0);
    for (let floor = 0; floor < 2; floor++) {
      run = toBoss(run);
      expect(isLastFloor(run)).toBe(false);
      run = advanceFloor(run, seq(0.4, 0.8));
    }
    run = toBoss(run);
    expect(run.floor).toBe(2);
    expect(currentRoom(run)).toBe('control-boss');
    expect(isLastFloor(run)).toBe(true);
    expect(() => advanceFloor(run, seq(0.5))).toThrow();
  });

  test('пройдені кімнати рахуються через поверхи: повний забіг — 18', () => {
    const run = createRun(seq(0.5), 0);
    expect(roomsCleared(run, false)).toBe(0);
    expect(roomsCleared(advanceRoom(run, null, 0, 0), false)).toBe(1);
    const third = advanceFloor(toBoss(advanceFloor(toBoss(run), seq(0.5))), seq(0.5));
    expect(roomsCleared(third, false)).toBe(12);
    expect(roomsCleared(toBoss(third), true)).toBe(18);
  });

  test('takeMutation додає мутацію і не мутує вхідний стан', () => {
    const run = createRun(seq(0.5), 0);
    const next = takeMutation(run, 'long_leap');
    expect(next.mutations).toEqual(['long_leap']);
    expect(run.mutations).toEqual([]);
  });

  test('takeMutation двічі ту саму — помилка', () => {
    const run = takeMutation(createRun(seq(0.5), 0), 'thick_shell');
    expect(() => takeMutation(run, 'thick_shell')).toThrow();
  });
});

describe('offerMutations', () => {
  test('пропозиція: не більше 3, без повторів і вже взятих', () => {
    const offer = offerMutations(ALL_MUTATIONS, ['thick_shell'], Math.random, 3, rarityOf, RARE_CHANCE);
    expect(offer).toHaveLength(3);
    expect(new Set(offer).size).toBe(3);
    expect(offer).not.toContain('thick_shell');
  });

  test('лишилося дві мутації — пропонуються обидві', () => {
    const taken = ALL_MUTATIONS.slice(0, -2);
    const offer = offerMutations(ALL_MUTATIONS, taken, seq(0.3, 0.8), 3, rarityOf, RARE_CHANCE);
    expect([...offer].sort()).toEqual(ALL_MUTATIONS.slice(-2).sort());
  });

  test('усі взяті — порожня пропозиція', () => {
    expect(offerMutations(ALL_MUTATIONS, [...ALL_MUTATIONS], Math.random, 3, rarityOf, RARE_CHANCE)).toEqual([]);
  });

  test('не мутує вхідні масиви', () => {
    const all = [...ALL_MUTATIONS];
    const taken: typeof ALL_MUTATIONS = ['rage'];
    offerMutations(all, taken, seq(0.9, 0.2, 0.6), 3, rarityOf, RARE_CHANCE);
    expect(all).toEqual(ALL_MUTATIONS);
    expect(taken).toEqual(['rage']);
  });
});

describe('offerMutations: рідкість', () => {
  const RARE = ALL_MUTATIONS.filter((id) => rarityOf(id) === 'rare');
  const COMMON = ALL_MUTATIONS.filter((id) => rarityOf(id) === 'common');

  test('шанс рідкісної 15%', () => {
    expect(RARE_CHANCE).toBe(0.15);
  });

  test('rareChance 1 — тільки рідкісні, поки вони є', () => {
    for (let i = 0; i < 20; i++) {
      const offer = offerMutations(ALL_MUTATIONS, [], Math.random, 3, rarityOf, 1);
      expect(offer).toHaveLength(3);
      for (const id of offer) expect(RARE).toContain(id);
    }
  });

  test('rareChance 0 — тільки звичайні', () => {
    for (let i = 0; i < 20; i++) {
      const offer = offerMutations(ALL_MUTATIONS, [], Math.random, 3, rarityOf, 0);
      expect(offer).toHaveLength(3);
      for (const id of offer) expect(COMMON).toContain(id);
    }
  });

  test('без повторів і без уже взятих', () => {
    const taken: MutationId[] = ['puppet', 'thick_shell'];
    for (const chance of [0, 0.5, 1]) {
      for (let i = 0; i < 20; i++) {
        const offer = offerMutations(ALL_MUTATIONS, taken, Math.random, 3, rarityOf, chance);
        expect(offer).toHaveLength(3);
        expect(new Set(offer).size).toBe(3);
        expect(offer).not.toContain('puppet');
        expect(offer).not.toContain('thick_shell');
      }
    }
  });

  test('коли рідкісних не лишилося, бере звичайні', () => {
    const taken = RARE.slice(0, -1);
    const offer = offerMutations(ALL_MUTATIONS, taken, Math.random, 3, rarityOf, 1);
    expect(offer).toHaveLength(3);
    expect(offer).toContain(RARE[RARE.length - 1]);
    expect(offer.filter((id) => COMMON.includes(id))).toHaveLength(2);
  });

  test('коли звичайних не лишилося, бере рідкісні', () => {
    const offer = offerMutations(ALL_MUTATIONS, COMMON, Math.random, 3, rarityOf, 0);
    expect(offer).toHaveLength(3);
    for (const id of offer) expect(RARE).toContain(id);
  });
});

describe('прогрес у забігу', () => {
  const COMMON = ALL_MUTATIONS.filter((id) => rarityOf(id) === 'common');
  const RARE = ALL_MUTATIONS.filter((id) => rarityOf(id) === 'rare');
  const withSave = (patch: Partial<SaveData>): SaveData => ({ ...defaultSave(), ...patch });

  test('без «Інкубатора»: базові числа, усі мутації в пулі, лічильники з нуля', () => {
    const run = createRun(seq(0.5), 0);
    expect(run).toMatchObject({
      baseStats: BASE_STATS, pool: ALL_MUTATIONS, rerolls: 0, thickSkin: false, thickSkinReady: false,
      counters: { kills: 0, possessions: 0, combatRoomsCleared: 0, bossesBeaten: 0 },
    });
    expect(runBiomass(run)).toBe(0);
    expect(NO_UPGRADES.pool).toEqual(ALL_MUTATIONS);
  });

  test('забіг із меню без покупок: у пулі тільки звичайні мутації', () => {
    const run = createRun(seq(0.5), 0, 0, runUpgrades(defaultSave(), seq(0.5)));
    expect(run.pool).toEqual(COMMON);
    expect(run).toMatchObject({ mutations: [], rerolls: 0, thickSkin: false, baseStats: BASE_STATS });
  });

  test('покупки: рідкісна в пулі, стартова мутація, переброс, коротший стрибок, товста шкіра', () => {
    const save = withSave({ upgrades: ['reserve', 'fast_start', 'starting_mutation', 'thick_skin', 'hybrid'] });
    const run = createRun(seq(0.5), 0, 0, runUpgrades(save, seq(0)));
    expect(run.pool).toEqual([...COMMON, 'hybrid']);
    expect(run.mutations).toEqual([COMMON[0]]);
    expect(run).toMatchObject({ rerolls: 1, thickSkin: true, thickSkinReady: true });
    expect(LEAP_COOLDOWN * run.baseStats.leapCooldownMultiplier).toBeCloseTo(1.3);
  });

  test('лічильники й біомаса: 1 за вбивство, 3 за кімнату, 15 за боса', () => {
    let run = createRun(seq(0.5), 0);
    for (let i = 0; i < 4; i++) run = addCount(run, 'kills');
    run = addCount(addCount(run, 'possessions'), 'possessions');
    run = addCount(addCount(run, 'combatRoomsCleared'), 'bossesBeaten');
    expect(run.counters).toEqual({ kills: 4, possessions: 2, combatRoomsCleared: 1, bossesBeaten: 1 });
    expect(runBiomass(run)).toBe(4 + 3 + 15);
  });

  test('лічильники, перекидання й товста шкіра переживають перехід між кімнатами', () => {
    const run = { ...addCount(createRun(seq(0.5), 0, 0, { ...NO_UPGRADES, rerolls: 1, thickSkin: true }), 'kills'), thickSkinReady: false };
    const next = advanceRoom(run, null, 0, 0);
    expect(next).toMatchObject({ rerolls: 1, thickSkinReady: false, counters: { kills: 1 } });
  });

  test('товста шкіра оновлюється на новому поверсі, лише якщо куплена', () => {
    const bought = { ...toBoss(createRun(seq(0.5), 0, 0, { ...NO_UPGRADES, thickSkin: true })), thickSkinReady: false };
    expect(advanceFloor(bought, seq(0.5)).thickSkinReady).toBe(true);
    expect(advanceFloor(toBoss(createRun(seq(0.5), 0)), seq(0.5)).thickSkinReady).toBe(false);
  });

  test('переброс витрачається і не йде в мінус', () => {
    const run = createRun(seq(0.5), 0, 0, { ...NO_UPGRADES, rerolls: 1 });
    const spent = spendReroll(run);
    expect(spent.rerolls).toBe(0);
    expect(run.rerolls).toBe(1);
    expect(() => spendReroll(spent)).toThrow();
  });

  test('переброс дає нові картки, а без запасу добирає показані', () => {
    const shown: MutationId[] = ['thick_shell', 'shock_leap', 'rage'];
    for (let i = 0; i < 20; i++) {
      const offer = rerollOffer(COMMON, [], shown, Math.random, rarityOf, 0);
      expect(offer).toHaveLength(3);
      for (const id of shown) expect(offer).not.toContain(id);
    }
    const taken = COMMON.filter((id) => !shown.includes(id)).slice(1);
    const tight = rerollOffer(COMMON, taken, shown, Math.random, rarityOf, 0);
    expect(tight).toHaveLength(3);
    expect(new Set(tight).size).toBe(3);
    expect(tight.filter((id) => !shown.includes(id))).toHaveLength(1);
  });

  test('переброс нагороди боса з однією рідкісною лишає її, а дві інші — нові звичайні', () => {
    const pool: MutationId[] = [...COMMON, 'hybrid'];
    const taken = COMMON.slice(0, 4);
    const shown: MutationId[] = ['hybrid', COMMON[4], COMMON[5]];
    for (let i = 0; i < 50; i++) {
      const offer = rerollOffer(pool, taken, shown, Math.random, rarityOf, 1);
      expect(offer).toHaveLength(3);
      expect(offer[0]).toBe('hybrid');
      expect([...offer.slice(1)].sort()).toEqual(COMMON.slice(6).sort());
    }
  });

  test('переброс нагороди боса з чотирма рідкісними дає три рідкісні, і серед них непоказана', () => {
    const shown = RARE.slice(0, 3);
    for (let i = 0; i < 50; i++) {
      const offer = rerollOffer(ALL_MUTATIONS, [], shown, Math.random, rarityOf, 1);
      expect(offer).toHaveLength(3);
      expect(new Set(offer).size).toBe(3);
      for (const id of offer) expect(RARE).toContain(id);
      expect(offer[0]).toBe(RARE[3]);
    }
  });
});

describe('навчання', () => {
  test('тільки в стартовій кімнаті першого поверху і поки воно не пройдене', () => {
    const run = createRun(seq(0.5), 0);
    expect(isTutorialRoom(run, false)).toBe(true);
    expect(isTutorialRoom(run, true)).toBe(false);
    expect(isTutorialRoom(advanceRoom(run, null, 0, 0), false)).toBe(false);
    expect(isTutorialRoom(createRun(seq(0.5), 0, 1), false)).toBe(false);
  });

  test('кроки йдуть по порядку: рух → стрибок → атака → E → двері', () => {
    expect(TUTORIAL_STEPS).toEqual(['move', 'leap', 'attack', 'eject', 'door']);
    const done = new Set<TutorialStep>();
    for (const step of TUTORIAL_STEPS) {
      expect(tutorialStep(done)).toBe(step);
      done.add(step);
    }
    expect(tutorialStep(done)).toBeNull();
  });

  test('крок, зроблений наперед, не повторюється', () => {
    expect(tutorialStep(new Set<TutorialStep>(['leap', 'attack']))).toBe('move');
    expect(tutorialStep(new Set<TutorialStep>(['move', 'leap', 'attack']))).toBe('eject');
  });
});
