import { describe, expect, test } from 'vitest';
import { BASE_STATS } from '../../src/config/balance';
import { UPGRADE_IDS, UPGRADES } from '../../src/config/incubator';
import { MUTATIONS } from '../../src/config/mutations';
import {
  biomassFor, buy, canBuy, defaultSave, parseSave, recordRun, runStart, serializeSave, unlockedMutations,
  type SaveData,
} from '../../src/logic/meta';

const withSave = (patch: Partial<SaveData>): SaveData => ({ ...defaultSave(), ...patch });

describe('parseSave', () => {
  test('без збереження — значення за замовчуванням', () => {
    expect(parseSave(null)).toEqual(defaultSave());
    expect(defaultSave()).toMatchObject({ version: 1, biomass: 0, upgrades: [], tutorialDone: false, bestFloor: 0, runs: 0, wins: 0 });
  });

  test('збереження переживає запис і читання', () => {
    const save = withSave({
      biomass: 42, upgrades: ['reserve', 'hybrid'], tutorialDone: true, bestFloor: 2, runs: 5, wins: 1,
      settings: { musicVolume: 30, sfxVolume: 100, screenShake: false },
    });
    expect(parseSave(serializeSave(save))).toEqual(save);
  });

  test('пошкоджений JSON — значення за замовчуванням', () => {
    for (const raw of ['', '{', 'не json', '{"version":1,', 'null', '[]', '42', '"save"']) {
      expect(parseSave(raw)).toEqual(defaultSave());
    }
  });

  test('чужа або стара версія — значення за замовчуванням', () => {
    for (const version of [0, 2, '1', null, undefined]) {
      expect(parseSave(JSON.stringify({ ...withSave({ biomass: 99 }), version }))).toEqual(defaultSave());
    }
  });

  test('погане поле замінюється своїм значенням за замовчуванням, решта лишається', () => {
    const raw = JSON.stringify({
      version: 1, biomass: -5, upgrades: ['reserve', 'laser', 'reserve', 7], tutorialDone: 'yes',
      bestFloor: 9, runs: 1.5, wins: 2,
      settings: { musicVolume: 55, sfxVolume: 40, screenShake: 'off' },
    });
    expect(parseSave(raw)).toEqual(withSave({
      upgrades: ['reserve'], wins: 2, settings: { musicVolume: 70, sfxVolume: 40, screenShake: true },
    }));
  });

  test('без налаштувань і покращень — значення за замовчуванням для них', () => {
    expect(parseSave('{"version":1,"biomass":12,"settings":[1],"upgrades":"reserve"}')).toEqual(withSave({ biomass: 12 }));
  });
});

describe('biomassFor', () => {
  test('1 за вбивство, 3 за бойову кімнату, 15 за боса', () => {
    expect(biomassFor({ kills: 0, combatRoomsCleared: 0, bossesBeaten: 0 })).toBe(0);
    expect(biomassFor({ kills: 7, combatRoomsCleared: 0, bossesBeaten: 0 })).toBe(7);
    expect(biomassFor({ kills: 0, combatRoomsCleared: 4, bossesBeaten: 0 })).toBe(12);
    expect(biomassFor({ kills: 0, combatRoomsCleared: 0, bossesBeaten: 2 })).toBe(30);
    expect(biomassFor({ kills: 20, combatRoomsCleared: 4, bossesBeaten: 1 })).toBe(47);
  });
});

describe('recordRun', () => {
  test('додає біомасу, рахує забіги й перемоги, найкращий поверх не зменшується', () => {
    const summary = { kills: 3, combatRoomsCleared: 1, bossesBeaten: 0 };
    const first = recordRun(withSave({ biomass: 10 }), { summary, floor: 1, won: false });
    expect(first).toMatchObject({ biomass: 16, bestFloor: 2, runs: 1, wins: 0 });
    const second = recordRun(first, { summary, floor: 0, won: false });
    expect(second).toMatchObject({ biomass: 22, bestFloor: 2, runs: 2, wins: 0 });
    expect(recordRun(second, { summary, floor: 2, won: true })).toMatchObject({ bestFloor: 3, runs: 3, wins: 1 });
  });
});

describe('купівля', () => {
  test('ціни з рішень плану', () => {
    expect(Object.fromEntries(UPGRADE_IDS.map((id) => [id, UPGRADES[id].price]))).toEqual({
      reserve: 30, fast_start: 50, starting_mutation: 60, thick_skin: 90,
      acid_blood: 40, puppet: 50, second_skin: 60, hybrid: 80,
    });
  });

  test('купується, коли біомаси достатньо, і списує ціну', () => {
    const save = withSave({ biomass: 30 });
    expect(canBuy(save, 'reserve')).toBe(true);
    const after = buy(save, 'reserve');
    expect(after).toMatchObject({ biomass: 0, upgrades: ['reserve'] });
    expect(save).toMatchObject({ biomass: 30, upgrades: [] });
  });

  test('не купується без біомаси', () => {
    const save = withSave({ biomass: 29 });
    expect(canBuy(save, 'reserve')).toBe(false);
    expect(buy(save, 'reserve')).toBe(save);
  });

  test('куплене вдруге не купується', () => {
    const save = withSave({ biomass: 500, upgrades: ['thick_skin'] });
    expect(canBuy(save, 'thick_skin')).toBe(false);
    expect(buy(save, 'thick_skin')).toBe(save);
    expect(buy(save, 'hybrid')).toMatchObject({ biomass: 420, upgrades: ['thick_skin', 'hybrid'] });
  });
});

describe('unlockedMutations', () => {
  test('на старті тільки 8 звичайних', () => {
    const pool = unlockedMutations(defaultSave());
    expect(pool).toHaveLength(8);
    expect(pool.every((id) => MUTATIONS[id].rarity === 'common')).toBe(true);
  });

  test('куплена рідкісна додається, інші покращення пул не змінюють', () => {
    const pool = unlockedMutations(withSave({ upgrades: ['reserve', 'puppet', 'hybrid', 'thick_skin'] }));
    expect(pool).toHaveLength(10);
    expect(pool.filter((id) => MUTATIONS[id].rarity === 'rare')).toEqual(['puppet', 'hybrid']);
  });
});

describe('runStart', () => {
  test('без покращень нічого не змінює', () => {
    expect(runStart(defaultSave(), BASE_STATS, () => 0)).toEqual({ stats: BASE_STATS, mutations: [], rerolls: 0, thickSkin: false });
  });

  test('Швидкий старт: перезарядка стрибка на 0.2 с коротша', () => {
    const { stats } = runStart(withSave({ upgrades: ['fast_start'] }), BASE_STATS, () => 0);
    expect(1.5 * stats.leapCooldownMultiplier).toBeCloseTo(1.3);
    expect({ ...stats, leapCooldownMultiplier: 1 }).toEqual(BASE_STATS);
  });

  test('Стартова мутація: одна звичайна з rand', () => {
    const save = withSave({ upgrades: ['starting_mutation', 'hybrid'] });
    expect(runStart(save, BASE_STATS, () => 0).mutations).toEqual(['thick_shell']);
    expect(runStart(save, BASE_STATS, () => 0.999).mutations).toEqual(['gluttony']);
  });

  test('Запас дає переброс, Товста шкіра — прапорець', () => {
    expect(runStart(withSave({ upgrades: ['reserve', 'thick_skin'] }), BASE_STATS, () => 0))
      .toMatchObject({ rerolls: 1, thickSkin: true, mutations: [] });
  });
});
