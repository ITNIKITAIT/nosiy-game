import type { UpgradeId } from '../logic/meta';
import type { MutationId } from '../logic/types';
import { MUTATIONS } from './mutations';

export const BIOMASS_PER_KILL = 1;
export const BIOMASS_PER_ROOM = 3;
export const BIOMASS_PER_BOSS = 15;

// Keep in sync with the 0,2 с in the «Швидкий старт» description.
export const FAST_START_LEAP_CUT = 0.2;

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  description: string;
  price: number;
  unlocks?: MutationId;
}

function unlock(id: 'acid_blood' | 'puppet' | 'second_skin' | 'hybrid', price: number): UpgradeDef {
  return { id, name: MUTATIONS[id].name, description: MUTATIONS[id].description, price, unlocks: id };
}

export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  reserve: {
    id: 'reserve', name: 'Запас', price: 30,
    description: '+1 переброс пропозиції мутацій за забіг',
  },
  fast_start: {
    id: 'fast_start', name: 'Швидкий старт', price: 50,
    description: 'Перезарядка стрибка на 0,2 с коротша',
  },
  starting_mutation: {
    id: 'starting_mutation', name: 'Стартова мутація', price: 60,
    description: 'Забіг починається з випадкової звичайної мутації',
  },
  thick_skin: {
    id: 'thick_skin', name: 'Товста шкіра', price: 90,
    description: 'Паразит без тіла переживає один удар на кожному поверсі',
  },
  acid_blood: unlock('acid_blood', 40),
  puppet: unlock('puppet', 50),
  second_skin: unlock('second_skin', 60),
  hybrid: unlock('hybrid', 80),
};

export const UPGRADE_IDS: UpgradeId[] = [
  'reserve', 'fast_start', 'starting_mutation', 'thick_skin', 'acid_blood', 'puppet', 'second_skin', 'hybrid',
];
