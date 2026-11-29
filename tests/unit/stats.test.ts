import { describe, expect, test } from 'vitest';
import { BASE_STATS } from '../../src/config/balance';
import { ALL_MUTATIONS, MUTATIONS } from '../../src/config/mutations';
import { applyMutations } from '../../src/logic/stats';
import type { MutationId, Rarity } from '../../src/logic/types';

describe('applyMutations', () => {
  test('без мутацій — базові статистики', () => {
    expect(applyMutations(BASE_STATS, [])).toEqual(BASE_STATS);
    expect(applyMutations(BASE_STATS, [])).toMatchObject({ leapRange: 160, nakedLeapRange: 220, damageMultiplier: 1 });
  });

  test('Міцна оболонка сповільнює руйнування', () => {
    expect(applyMutations(BASE_STATS, ['thick_shell']).decayMultiplier).toBeCloseTo(BASE_STATS.decayMultiplier * 0.75);
  });

  test('Лють додає атакам 25% урону', () => {
    expect(applyMutations(BASE_STATS, ['rage']).damageMultiplier).toBeCloseTo(1.25);
  });

  test('Довгий стрибок збільшує обидві дальності', () => {
    expect(applyMutations(BASE_STATS, ['long_leap'])).toMatchObject({ leapRange: 240, nakedLeapRange: 330 });
  });

  test('Ударний стрибок оглушує після захоплення', () => {
    expect(applyMutations(BASE_STATS, ['shock_leap'])).toMatchObject({ possessStunRadius: 120, possessStunDuration: 1 });
  });

  test('Свіже тіло лікує при захопленні', () => {
    expect(applyMutations(BASE_STATS, ['fresh_body']).possessHealFraction).toBe(0.3);
  });

  test('нові поля без мутацій нейтральні', () => {
    expect(BASE_STATS).toMatchObject({
      speedMultiplier: 1, leapCooldownMultiplier: 1, killHeal: 0, acidDps: 0, acidDuration: 0,
      puppetDuration: 0, secondSkin: false, hybridDuration: 0,
    });
  });

  test('Швидкі ноги прискорюють тіла на 15%', () => {
    expect(applyMutations(BASE_STATS, ['swift_legs']).speedMultiplier).toBeCloseTo(1.15);
  });

  test('Холоднокровність скорочує перезарядку стрибка на 30%', () => {
    expect(applyMutations(BASE_STATS, ['cold_blood']).leapCooldownMultiplier).toBeCloseTo(0.7);
  });

  test('Ненажерливість лікує на 10 за вбивство', () => {
    expect(applyMutations(BASE_STATS, ['gluttony']).killHeal).toBe(10);
  });

  test('Кислотна кров: 5 урону/с протягом 3 с', () => {
    expect(applyMutations(BASE_STATS, ['acid_blood'])).toMatchObject({ acidDps: 5, acidDuration: 3 });
  });

  test('Маріонетка: 3 с на боці гравця', () => {
    expect(applyMutations(BASE_STATS, ['puppet']).puppetDuration).toBe(3);
  });

  test('Друга шкіра вмикається', () => {
    expect(applyMutations(BASE_STATS, ['second_skin']).secondSkin).toBe(true);
  });

  test('Гібрид: атака попереднього тіла на 10 с', () => {
    expect(applyMutations(BASE_STATS, ['hybrid']).hybridDuration).toBe(10);
  });

  test('кожна нова мутація змінює тільки своє поле', () => {
    const own: Partial<Record<MutationId, string[]>> = {
      swift_legs: ['speedMultiplier'], cold_blood: ['leapCooldownMultiplier'], gluttony: ['killHeal'],
      acid_blood: ['acidDps', 'acidDuration'], puppet: ['puppetDuration'], second_skin: ['secondSkin'],
      hybrid: ['hybridDuration'],
    };
    for (const [id, fields] of Object.entries(own) as [MutationId, string[]][]) {
      const stats = applyMutations(BASE_STATS, [id]);
      const changed = Object.keys(BASE_STATS).filter((k) => stats[k as keyof typeof stats] !== BASE_STATS[k as keyof typeof BASE_STATS]);
      expect(changed.sort(), id).toEqual([...fields].sort());
    }
  });

  test('не мутує базові статистики', () => {
    const before = { ...BASE_STATS };
    applyMutations(BASE_STATS, ALL_MUTATIONS);
    expect(BASE_STATS).toEqual(before);
  });
});

describe('мутації: склад і рідкість', () => {
  test('12 мутацій, у кожної назва й опис', () => {
    expect(ALL_MUTATIONS).toHaveLength(12);
    expect(new Set(ALL_MUTATIONS).size).toBe(12);
    expect(Object.keys(MUTATIONS).sort()).toEqual([...ALL_MUTATIONS].sort());
    for (const id of ALL_MUTATIONS) {
      expect(MUTATIONS[id].id, id).toBe(id);
      expect(MUTATIONS[id].name, id).not.toBe('');
      expect(MUTATIONS[id].description, id).not.toBe('');
    }
  });

  test('рідкість як у плані', () => {
    const expected: Record<MutationId, Rarity> = {
      thick_shell: 'common', shock_leap: 'common', rage: 'common', fresh_body: 'common', long_leap: 'common',
      swift_legs: 'common', cold_blood: 'common', gluttony: 'common',
      acid_blood: 'rare', puppet: 'rare', second_skin: 'rare', hybrid: 'rare',
    };
    for (const id of ALL_MUTATIONS) expect(MUTATIONS[id].rarity, id).toBe(expected[id]);
  });

  test('назви нових мутацій', () => {
    expect(ALL_MUTATIONS.slice(5).map((id) => MUTATIONS[id].name)).toEqual([
      'Швидкі ноги', 'Холоднокровність', 'Ненажерливість', 'Кислотна кров', 'Маріонетка', 'Друга шкіра', 'Гібрид',
    ]);
  });
});
