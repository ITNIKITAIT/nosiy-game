import { describe, expect, test } from 'vitest';
import { ROOM_COLS, ROOM_ROWS } from '../../src/config/balance';
import { ROOM_IDS } from '../../src/config/rooms';
import {
  autotile, INNER_CORNERS, PILLAR_CAP, PILLAR_FACE, PILLAR_SIDE, placeProps, PROP_FRAMES, roomSeed, SHEET_TILES, SPLICED,
  underHud, VOID,
} from '../../src/logic/autotile';
import { parseTiledRoom, wallGrid, type TiledMap } from '../../src/logic/tiled';
import type { GridPos, RoomId } from '../../src/logic/types';

const files = import.meta.glob<string>('../../public/maps/*.tmj', { query: '?raw', import: 'default', eager: true });
const loadRoom = (id: RoomId) => parseTiledRoom(id, JSON.parse(files[`../../public/maps/${id}.tmj`]) as TiledMap);

function room(...extra: GridPos[]): Uint8Array {
  const walls: GridPos[] = [...extra];
  for (let col = 0; col < ROOM_COLS; col++) walls.push({ col, row: 0 }, { col, row: ROOM_ROWS - 1 });
  for (let row = 1; row < ROOM_ROWS - 1; row++) walls.push({ col: 0, row }, { col: ROOM_COLS - 1, row });
  return wallGrid(walls);
}

const at = (tiles: number[], col: number, row: number) => tiles[row * ROOM_COLS + col];
const DOOR = { col: ROOM_COLS - 1, row: 5 };
function withDoorGap(grid: Uint8Array): Uint8Array {
  grid[DOOR.row * ROOM_COLS + DOOR.col] = 0;
  return grid;
}
const FLOOR_TILES = new Set(Array.from({ length: 32 }, (_, i) => 64 + i));
const isFace = (t: number) => [32, 33, 34, 35, 4, 5, 6, 7, PILLAR_FACE].includes(t);

describe('autotile', () => {
  const tiles = autotile(withDoorGap(room()), DOOR, 1);
  const last = ROOM_COLS - 1;
  const bottom = ROOM_ROWS - 1;

  test('верхня стіна над підлогою — лицьова сторона, бічні стіни — кант до кімнати', () => {
    for (let col = 1; col < last; col++) expect(isFace(at(tiles, col, 0)), `col ${col}`).toBe(true);
    for (let row = 1; row < bottom; row++) {
      expect(at(tiles, 0, row), `row ${row}`).toBe(11);
      expect(at(tiles, last, row), `row ${row}`).toBe(8);
    }
    for (let col = 1; col < last; col++) expect([1, 2], `col ${col}`).toContain(at(tiles, col, bottom));
  });

  test('кути кімнати: внутрішні знизу, смуги бічних стін угорі', () => {
    expect(at(tiles, 0, bottom)).toBe(37);
    expect(at(tiles, last, bottom)).toBe(36);
    expect(at(tiles, 0, 0)).toBe(11);
    expect(at(tiles, last, 0)).toBe(8);
  });

  test('двері рахуються стіною: сусіди не бачать у них проходу', () => {
    expect(at(tiles, DOOR.col, DOOR.row)).toBe(8);
    expect(at(tiles, DOOR.col, DOOR.row - 1)).toBe(8);
    expect(at(tiles, DOOR.col, DOOR.row + 1)).toBe(8);
    const open = autotile(withDoorGap(room()), null, 1);
    expect(FLOOR_TILES.has(at(open, DOOR.col, DOOR.row))).toBe(true);
  });

  test('колона 2×2: верх із кутами, низ — лицьова сторона з кінцями', () => {
    const t = autotile(room({ col: 5, row: 4 }, { col: 6, row: 4 }, { col: 5, row: 5 }, { col: 6, row: 5 }), null, 1);
    expect([at(t, 5, 4), at(t, 6, 4)]).toEqual([0, 3]);
    expect([at(t, 5, 5), at(t, 6, 5)]).toEqual([32, 35]);
  });

  test('колона шириною 1 і стіна, що виходить зі стіни кімнати, — зшиті плитки', () => {
    const t = autotile(room({ col: 7, row: 2 }, { col: 7, row: 3 }, { col: 7, row: 4 }, { col: 3, row: 1 }), null, 1);
    expect([at(t, 7, 2), at(t, 7, 3), at(t, 7, 4)]).toEqual([PILLAR_CAP, PILLAR_SIDE, PILLAR_FACE]);
    expect(at(t, 3, 0)).toBe(PILLAR_SIDE);
    expect(at(t, 3, 1)).toBe(PILLAR_FACE);
    const fromBottom = autotile(room({ col: 9, row: 10 }), null, 1);
    expect(at(fromBottom, 9, bottom)).toBe(INNER_CORNERS);
    expect(at(fromBottom, 9, 10)).toBe(PILLAR_CAP);
  });

  test('стіна без підлоги поруч — порожнеча', () => {
    const block = [];
    for (let col = 4; col <= 8; col++) for (let row = 3; row <= 7; row++) block.push({ col, row });
    const t = autotile(room(...block), null, 1);
    expect(at(t, 6, 5)).toBe(VOID);
  });

  test('зерно: та сама кімната завжди однакова, інша кімната — інша підлога', () => {
    expect(autotile(room(), DOOR, roomSeed('lab-c'))).toEqual(autotile(room(), DOOR, roomSeed('lab-c')));
    expect(autotile(room(), DOOR, roomSeed('lab-c'))).not.toEqual(autotile(room(), DOOR, roomSeed('lab-d')));
  });

  test('підлога кладеться блоками 2×2 від внутрішнього краю', () => {
    const t = autotile(room(), null, roomSeed('start'));
    for (let row = 1; row < bottom; row += 2) {
      for (let col = 1; col < last; col += 2) {
        const top = at(t, col, row);
        expect(FLOOR_TILES.has(top)).toBe(true);
        expect([at(t, col + 1, row), at(t, col, row + 1), at(t, col + 1, row + 1)]).toEqual([top + 1, top + 8, top + 9]);
      }
    }
  });

  test('усі 27 кімнат: кожна плитка є в листі або серед зшитих, підлога лише на прохідних клітинках', () => {
    for (const id of ROOM_IDS) {
      const r = loadRoom(id);
      const grid = wallGrid(r.walls);
      const t = autotile(grid, r.door, roomSeed(id));
      t.forEach((tile, i) => {
        expect(tile < SHEET_TILES || tile in SPLICED, `${id} ${i}`).toBe(true);
        const walkable = !grid[i] && !(r.door && i === r.door.row * ROOM_COLS + r.door.col);
        expect(FLOOR_TILES.has(tile), `${id} ${i}`).toBe(walkable);
      });
    }
  });
});

describe('placeProps', () => {
  test('2–4 предмети лише на лицьових сторонах, не поруч, не під HUD, сталі для кімнати', () => {
    for (const id of ROOM_IDS) {
      const r = loadRoom(id);
      const t = autotile(wallGrid(r.walls), r.door, roomSeed(id));
      const props = placeProps(t, roomSeed(id));
      expect(props.length, id).toBeGreaterThanOrEqual(2);
      expect(props.length, id).toBeLessThanOrEqual(4);
      for (const p of props) {
        expect([32, 33, 34, 35, PILLAR_FACE], id).toContain(at(t, p.col, p.row));
        expect(PROP_FRAMES, id).toContain(p.frame);
        expect(props.filter((q) => q.row === p.row && Math.abs(q.col - p.col) <= 1), id).toHaveLength(1);
        expect(underHud(p.col, p.row), `${id} ${p.col}`).toBe(false);
      }
      expect(placeProps(t, roomSeed(id)), id).toEqual(props);
    }
  });
});

describe('underHud', () => {
  test('верхні два ряди під текстом HUD зліва й справа, між ними вільно', () => {
    expect([0, 8, 12, 19].map((col) => underHud(col, 0))).toEqual([true, true, true, true]);
    expect([9, 10, 11].map((col) => underHud(col, 0))).toEqual([false, false, false]);
    expect(underHud(3, 1)).toBe(true);
    expect(underHud(15, 2)).toBe(false);
  });

  test('ліва смуга HUD сягає третього ряду: під рядком гібридної атаки', () => {
    expect([0, 6, 8].map((col) => underHud(col, 2))).toEqual([true, true, true]);
    expect([9, 12].map((col) => underHud(col, 2))).toEqual([false, false]);
    expect(underHud(6, 3)).toBe(false);
  });

  test('у control-d ящик більше не стоїть під лівою смугою HUD', () => {
    const r = loadRoom('control-d');
    const t = autotile(wallGrid(r.walls), r.door, roomSeed('control-d'));
    expect(placeProps(t, roomSeed('control-d')).filter((p) => p.row === 2 && p.col < 9)).toEqual([]);
  });
});
