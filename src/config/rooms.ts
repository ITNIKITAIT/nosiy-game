import type { RoomId } from '../logic/types';

export const ROOM_LAYOUTS: Record<RoomId, { hint?: string }> = {
  start: { hint: 'Space — стрибнути у ворога' },
  'lab-a': {},
  'lab-b': {},
  'lab-c': {},
  'lab-d': {},
  'lab-e': {},
  'lab-f': {},
  'lab-g': {},
  'lab-boss': {},
  'barracks-start': {},
  'barracks-a': {},
  'barracks-b': {},
  'barracks-c': {},
  'barracks-d': {},
  'barracks-e': {},
  'barracks-f': {},
  'barracks-g': {},
  'barracks-boss': {},
  'control-start': {},
  'control-a': {},
  'control-b': {},
  'control-c': {},
  'control-d': {},
  'control-e': {},
  'control-f': {},
  'control-g': {},
  'control-boss': {},
};

export const ROOM_IDS = Object.keys(ROOM_LAYOUTS) as RoomId[];
