import { ROOM_COLS, ROOM_ROWS, TILE } from '../config/balance';
import { HUD_LEFT_BOTTOM, HUD_RIGHT_BOTTOM } from '../config/ui';
import type { GridPos } from './types';

export const SHEET_COLS = 8;
export const SHEET_TILES = 96;
export const VOID = 38;

export const PILLAR_CAP = SHEET_TILES;
export const PILLAR_SIDE = SHEET_TILES + 1;
export const PILLAR_FACE = SHEET_TILES + 2;
export const INNER_CORNERS = SHEET_TILES + 3;
export const SPLICED: Record<number, readonly [left: number, right: number]> = {
  [PILLAR_CAP]: [0, 3],
  [PILLAR_SIDE]: [8, 11],
  [PILLAR_FACE]: [32, 35],
  [INNER_CORNERS]: [36, 37],
};

export const DOOR_FRAMES = [48, 50, 52, 54] as const;

export const PROP_FRAMES = [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16] as const;

const FACE_MIDDLE = [33, 34];
const TOP_MIDDLE = [1, 2];
// Only façade blocks A and B have the top rim in every sheet.
const FACE_VARIANTS = [[4, 5], [6, 7]];
const FLOOR_VARIANTS = 3;
const FLOOR_PLAIN_PCT = 85;
const FACE_VARIANT_PCT = 20;
const SALT_FACE = 0x5bd1e995;
const SALT_PROPS = 0x27d4eb2f;

export interface Prop { col: number; row: number; frame: number }

export function roomSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function hash(seed: number, a: number, b: number): number {
  let h = seed ^ Math.imul(a + 1, 0x27d4eb2d) ^ Math.imul(b + 1, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function autotile(grid: Uint8Array, door: GridPos | null, seed: number): number[] {
  const wall = (col: number, row: number) =>
    col < 0 || row < 0 || col >= ROOM_COLS || row >= ROOM_ROWS || grid[row * ROOM_COLS + col] === 1
    || (door !== null && door.col === col && door.row === row);

  const wallTile = (col: number, row: number): number => {
    const n = !wall(col, row - 1);
    const s = !wall(col, row + 1);
    const w = !wall(col - 1, row);
    const e = !wall(col + 1, row);
    if (s) return w && e ? PILLAR_FACE : w ? 32 : e ? 35 : FACE_MIDDLE[col & 1];
    if (n) return w && e ? PILLAR_CAP : w ? 0 : e ? 3 : TOP_MIDDLE[col & 1];
    if (w && e) return PILLAR_SIDE;
    if (w) return 8;
    if (e) return 11;
    const sw = !wall(col - 1, row + 1);
    const se = !wall(col + 1, row + 1);
    if (sw && se) return PILLAR_SIDE;
    if (sw) return 8;
    if (se) return 11;
    const nw = !wall(col - 1, row - 1);
    const ne = !wall(col + 1, row - 1);
    if (nw && ne) return INNER_CORNERS;
    if (nw) return 36;
    if (ne) return 37;
    return VOID;
  };

  const floorTile = (col: number, row: number): number => {
    const h = hash(seed, (col - 1) >> 1, (row - 1) >> 1);
    const block = h % 100 < FLOOR_PLAIN_PCT ? 0 : 1 + ((h >>> 8) % FLOOR_VARIANTS);
    return 64 + (block >> 2) * 16 + (block & 3) * 2 + ((col - 1) & 1) + ((row - 1) & 1) * SHEET_COLS;
  };

  const tiles: number[] = [];
  for (let row = 0; row < ROOM_ROWS; row++) {
    for (let col = 0; col < ROOM_COLS; col++) tiles.push(wall(col, row) ? wallTile(col, row) : floorTile(col, row));
  }

  for (let row = 0; row < ROOM_ROWS; row++) {
    for (let col = 0; col + 1 < ROOM_COLS; col += 2) {
      const i = row * ROOM_COLS + col;
      if (tiles[i] !== FACE_MIDDLE[0] || tiles[i + 1] !== FACE_MIDDLE[1]) continue;
      const h = hash(seed ^ SALT_FACE, col, row);
      if (h % 100 >= FACE_VARIANT_PCT) continue;
      const [left, right] = FACE_VARIANTS[(h >>> 8) % FACE_VARIANTS.length];
      tiles[i] = left;
      tiles[i + 1] = right;
    }
  }
  return tiles;
}

const PLAIN_FACES = new Set([32, 33, 34, 35, PILLAR_FACE]);

const LEFT_HUD_ROWS = Math.ceil(HUD_LEFT_BOTTOM / TILE);
const RIGHT_HUD_ROWS = Math.ceil(HUD_RIGHT_BOTTOM / TILE);

export function underHud(col: number, row: number): boolean {
  return (col < 9 && row < LEFT_HUD_ROWS) || (col > 11 && row < RIGHT_HUD_ROWS);
}

export function placeProps(tiles: number[], seed: number): Prop[] {
  const free = tiles
    .flatMap((tile, i) => (PLAIN_FACES.has(tile) && !underHud(i % ROOM_COLS, Math.floor(i / ROOM_COLS)) ? [i] : []))
    .map((i) => ({ i, order: hash(seed ^ SALT_PROPS, i, 0) }))
    .sort((a, b) => a.order - b.order || a.i - b.i);
  const want = 2 + (hash(seed ^ SALT_PROPS, -1, -1) % 3);
  const props: Prop[] = [];
  for (const { i, order } of free) {
    if (props.length === want) break;
    const col = i % ROOM_COLS;
    const row = Math.floor(i / ROOM_COLS);
    if (props.some((p) => p.row === row && Math.abs(p.col - col) <= 1)) continue;
    props.push({ col, row, frame: PROP_FRAMES[(order >>> 8) % PROP_FRAMES.length] });
  }
  return props;
}
