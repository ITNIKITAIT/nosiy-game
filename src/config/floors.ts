import type { FloorDef } from '../logic/types';

export const COMBAT_ROOMS_PER_FLOOR = 4;
export const FLOOR_TITLE_SEC = 1.5;

export const FLOORS: FloorDef[] = [
  {
    id: 'lab', name: 'Лабораторія', start: 'start', boss: 'lab-boss', tileset: 'lab',
    pool: ['lab-a', 'lab-b', 'lab-c', 'lab-d', 'lab-e', 'lab-f', 'lab-g'],
  },
  {
    id: 'barracks', name: 'Казарми', start: 'barracks-start', boss: 'barracks-boss', tileset: 'barracks',
    pool: ['barracks-a', 'barracks-b', 'barracks-c', 'barracks-d', 'barracks-e', 'barracks-f', 'barracks-g'],
  },
  {
    id: 'control', name: 'Центр керування', start: 'control-start', boss: 'control-boss', tileset: 'control',
    pool: ['control-a', 'control-b', 'control-c', 'control-d', 'control-e', 'control-f', 'control-g'],
  },
];
