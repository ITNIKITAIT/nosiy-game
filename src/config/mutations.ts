import type { MutationId, Rarity, RunStats } from '../logic/types';

export interface MutationDef {
  id: MutationId;
  name: string;
  description: string;
  rarity: Rarity;
  apply(s: RunStats): RunStats;
}

export const MUTATIONS: Record<MutationId, MutationDef> = {
  thick_shell: {
    id: 'thick_shell',
    name: 'Міцна оболонка',
    description: 'Тіло руйнується на 25% повільніше',
    rarity: 'common',
    apply: (s) => ({ ...s, decayMultiplier: s.decayMultiplier * 0.75 }),
  },
  shock_leap: {
    id: 'shock_leap',
    name: 'Ударний стрибок',
    description: 'Після захоплення вороги поруч оглушені на 1 с',
    rarity: 'common',
    apply: (s) => ({ ...s, possessStunRadius: 120, possessStunDuration: 1 }),
  },
  rage: {
    id: 'rage',
    name: 'Лють',
    description: 'Атаки тіла завдають на 25% більше урону',
    rarity: 'common',
    apply: (s) => ({ ...s, damageMultiplier: s.damageMultiplier * 1.25 }),
  },
  fresh_body: {
    id: 'fresh_body',
    name: 'Свіже тіло',
    description: 'Захоплене тіло відновлює 30% здоров\'я',
    rarity: 'common',
    apply: (s) => ({ ...s, possessHealFraction: 0.3 }),
  },
  long_leap: {
    id: 'long_leap',
    name: 'Довгий стрибок',
    description: 'Стрибок далі в 1,5 раза — і з тіла, і без нього',
    rarity: 'common',
    apply: (s) => ({ ...s, leapRange: s.leapRange * 1.5, nakedLeapRange: s.nakedLeapRange * 1.5 }),
  },
  swift_legs: {
    id: 'swift_legs',
    name: 'Швидкі ноги',
    description: 'Захоплені тіла рухаються на 15% швидше',
    rarity: 'common',
    apply: (s) => ({ ...s, speedMultiplier: s.speedMultiplier * 1.15 }),
  },
  cold_blood: {
    id: 'cold_blood',
    name: 'Холоднокровність',
    description: 'Перезарядка стрибка на 30% коротша',
    rarity: 'common',
    apply: (s) => ({ ...s, leapCooldownMultiplier: s.leapCooldownMultiplier * 0.7 }),
  },
  gluttony: {
    id: 'gluttony',
    name: 'Ненажерливість',
    description: 'Вбивство ворога відновлює тілу 10 здоров\'я',
    rarity: 'common',
    apply: (s) => ({ ...s, killHeal: 10 }),
  },
  acid_blood: {
    id: 'acid_blood',
    name: 'Кислотна кров',
    description: 'Покинуте тіло горить 3 с: 5 урону щосекунди',
    rarity: 'rare',
    apply: (s) => ({ ...s, acidDps: 5, acidDuration: 3 }),
  },
  puppet: {
    id: 'puppet',
    name: 'Маріонетка',
    description: 'Покинуте тіло ще 3 с б\'ється за вас',
    rarity: 'rare',
    apply: (s) => ({ ...s, puppetDuration: 3 }),
  },
  second_skin: {
    id: 'second_skin',
    name: 'Друга шкіра',
    description: 'Паразит без тіла переживає один удар у кожній кімнаті',
    rarity: 'rare',
    apply: (s) => ({ ...s, secondSkin: true }),
  },
  hybrid: {
    id: 'hybrid',
    name: 'Гібрид',
    description: 'Атака попереднього тіла лишається на ПКМ ще 10 с',
    rarity: 'rare',
    apply: (s) => ({ ...s, hybridDuration: 10 }),
  },
};

export const ALL_MUTATIONS: MutationId[] = [
  'thick_shell', 'shock_leap', 'rage', 'fresh_body', 'long_leap',
  'swift_legs', 'cold_blood', 'gluttony', 'acid_blood', 'puppet', 'second_skin', 'hybrid',
];
