import { describe, expect, it } from 'vitest';
import labBoss from '../../public/maps/lab-boss.tmj?raw';
import { HOSTS } from '../../src/config/hosts';
import {
  buildFlowField, FlowFields, flowDirection, hasLineOfSight, separation, wideWalkable, type Walkable,
} from '../../src/logic/pathfinding';
import { parseTiledRoom, wallGrid, type TiledMap } from '../../src/logic/tiled';
import type { GridPos, Vec2 } from '../../src/logic/types';

const TILE = 48;
const COLS = 5;
const ROWS = 5;

const LAYOUT = [
  '.....',
  '.....',
  '..#..',
  '....#',
  '...#.',
];

const walkable: Walkable = (col, row) =>
  col >= 0 && row >= 0 && col < COLS && row < ROWS && LAYOUT[row]![col] === '.';

const TARGET: GridPos = { col: 1, row: 2 };

function center(col: number, row: number): Vec2 {
  return { x: (col + 0.5) * TILE, y: (row + 0.5) * TILE };
}

function distAt(field: Int32Array, col: number, row: number): number {
  return field[row * COLS + col]!;
}

describe('buildFlowField', () => {
  const field = buildFlowField(walkable, COLS, ROWS, [TARGET]);

  it('puts 0 on the target and counts every step, diagonals included, as 1', () => {
    expect(distAt(field, 1, 2)).toBe(0);
    expect(distAt(field, 0, 2)).toBe(1);
    expect(distAt(field, 0, 1)).toBe(1);
    expect(distAt(field, 1, 1)).toBe(1);
    expect(distAt(field, 2, 0)).toBe(2);
  });

  it('does not cut the corners of the pillar', () => {
    expect(distAt(field, 2, 1)).toBe(2);
    expect(distAt(field, 2, 3)).toBe(2);
    expect(distAt(field, 3, 2)).toBe(4);
  });

  it('marks walls and sealed cells as -1', () => {
    expect(distAt(field, 2, 2)).toBe(-1);
    expect(distAt(field, 4, 4)).toBe(-1);
  });

  it('marks every cell as -1 when the target is a wall', () => {
    const blocked = buildFlowField(walkable, COLS, ROWS, [{ col: 2, row: 2 }]);
    expect(Array.from(blocked).every((d) => d === -1)).toBe(true);
  });
});

describe('flowDirection', () => {
  const field = buildFlowField(walkable, COLS, ROWS, [TARGET]);
  const dir = (from: Vec2) => flowDirection(field, COLS, ROWS, walkable, from, TILE);

  it('returns zero inside the target cell', () => {
    expect(dir(center(1, 2))).toEqual({ x: 0, y: 0 });
    expect(dir({ x: TILE + 5, y: 2 * TILE + 40 })).toEqual({ x: 0, y: 0 });
  });

  it('goes around the pillar instead of into it', () => {
    const d = dir(center(3, 2));
    expect(d.x).toBeCloseTo(0);
    expect(Math.abs(d.y)).toBeCloseTo(1);
  });

  it('leads a walker from behind the pillar to the target without touching walls', () => {
    const pos = center(3, 2);
    let steps = 0;
    for (; steps < 500; steps++) {
      const d = dir(pos);
      if (d.x === 0 && d.y === 0) break;
      expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
      pos.x += d.x * 4;
      pos.y += d.y * 4;
      expect(walkable(Math.floor(pos.x / TILE), Math.floor(pos.y / TILE))).toBe(true);
    }
    expect(steps).toBeLessThan(500);
    expect({ col: Math.floor(pos.x / TILE), row: Math.floor(pos.y / TILE) }).toEqual(TARGET);
  });

  it('returns zero from an unreachable cell', () => {
    expect(distAt(field, 4, 4)).toBe(-1);
    expect(dir(center(4, 4))).toEqual({ x: 0, y: 0 });
  });

  it('returns zero from a wall cell and from outside the grid', () => {
    expect(distAt(field, 2, 2)).toBe(-1);
    expect(dir(center(2, 2))).toEqual({ x: 0, y: 0 });
    expect(dir({ x: -TILE / 2, y: 2.5 * TILE })).toEqual({ x: 0, y: 0 });
    expect(dir({ x: COLS * TILE + 5, y: 2.5 * TILE })).toEqual({ x: 0, y: 0 });
  });

  it('returns zero everywhere when nothing is reachable', () => {
    const blocked = buildFlowField(walkable, COLS, ROWS, [{ col: 2, row: 2 }]);
    expect(flowDirection(blocked, COLS, ROWS, walkable, center(0, 0), TILE)).toEqual({ x: 0, y: 0 });
  });
});

describe('hasLineOfSight', () => {
  const los = (a: Vec2, b: Vec2) => hasLineOfSight(walkable, TILE, a, b);

  it('is blocked by the pillar', () => {
    expect(los(center(0, 2), center(4, 2))).toBe(false);
    expect(los(center(2, 0), center(2, 4))).toBe(false);
    expect(los(center(1, 1), center(3, 3))).toBe(false);
  });

  it('is clear past the pillar', () => {
    expect(los(center(0, 1), center(4, 1))).toBe(true);
    expect(los(center(0, 0), center(4, 0))).toBe(true);
    expect(los(center(1, 0), center(1, 4))).toBe(true);
    expect(los(center(3, 2), center(4, 0))).toBe(true);
  });

  it('is blocked when an endpoint is in a wall', () => {
    expect(los(center(1, 2), center(2, 2))).toBe(false);
    expect(los(center(2, 2), center(2, 2))).toBe(false);
  });

  it('does not slip between two diagonal walls', () => {
    expect(los(center(3, 3), center(4, 4))).toBe(false);
  });

  it('is clear from a cell to itself', () => {
    expect(los(center(0, 0), { x: 10, y: 30 })).toBe(true);
  });
});

describe('separation', () => {
  it('pushes away from an overlapping neighbour', () => {
    const push = separation({ x: 100, y: 100 }, [{ pos: { x: 110, y: 100 }, radius: 16 }], 16);
    expect(push.x).toBeLessThan(0);
    expect(push.y).toBeCloseTo(0);
    expect(push.x).toBeCloseTo(-(38.4 - 10) / 38.4);
  });

  it('ignores neighbours outside the limit', () => {
    const push = separation({ x: 0, y: 0 }, [{ pos: { x: 0, y: 40 }, radius: 16 }], 16);
    expect(push).toEqual({ x: 0, y: 0 });
  });

  it('sums pushes from several neighbours without normalising', () => {
    const push = separation(
      { x: 0, y: 0 },
      [
        { pos: { x: -5, y: 0 }, radius: 16 },
        { pos: { x: 0, y: -5 }, radius: 16 },
      ],
      16,
    );
    const each = (38.4 - 5) / 38.4;
    expect(push.x).toBeCloseTo(each);
    expect(push.y).toBeCloseTo(each);
  });

  it('gives a finite push when both bodies share a position', () => {
    const push = separation({ x: 50, y: 50 }, [{ pos: { x: 50, y: 50 }, radius: 16 }], 16);
    expect(Number.isFinite(push.x)).toBe(true);
    expect(Number.isFinite(push.y)).toBe(true);
    expect(Math.hypot(push.x, push.y)).toBeCloseTo(1);
  });
});

function grid(layout: string[]): { walkable: Walkable; cols: number; rows: number } {
  const cols = layout[0]!.length;
  const rows = layout.length;
  return { cols, rows, walkable: (col, row) => col >= 0 && row >= 0 && col < cols && row < rows && layout[row]![col] === '.' };
}

function fits(walkable: Walkable, cols: number, rows: number, pos: Vec2, radius: number): boolean {
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (walkable(col, row)) continue;
      const nx = Math.max(col * TILE, Math.min(pos.x, (col + 1) * TILE));
      const ny = Math.max(row * TILE, Math.min(pos.y, (row + 1) * TILE));
      if (Math.hypot(pos.x - nx, pos.y - ny) < radius - 1e-6) return false;
    }
  }
  return true;
}

function walk(
  flow: FlowFields, map: ReturnType<typeof grid>, from: Vec2, radius: number, to: Vec2, mustFit = radius,
): Vec2 {
  const pos = { ...from };
  for (let steps = 0; steps < 2000; steps++) {
    const d = flow.direction(pos, radius, to);
    if (d.x === 0 && d.y === 0) return pos;
    pos.x += d.x * 4;
    pos.y += d.y * 4;
    expect(fits(map.walkable, map.cols, map.rows, pos, mustFit), `overlaps a wall at ${pos.x}, ${pos.y}`).toBe(true);
  }
  throw new Error('never arrived');
}

const ONE_GAP = grid([
  '#########',
  '#...#...#',
  '#...#...#',
  '#.......#',
  '#...#...#',
  '#...#...#',
  '#########',
]);
const TWO_GAP = grid([
  '#########',
  '#...#...#',
  '#...#...#',
  '#.......#',
  '#.......#',
  '#...#...#',
  '#########',
]);
const WIDE_RADIUS = HOSTS.chief.radius;

describe('wideWalkable', () => {
  it('opens a corner only where all four cells around it are floor', () => {
    const wide = wideWalkable(TWO_GAP.walkable);
    expect(wide(1, 1)).toBe(true);
    expect(wide(3, 3)).toBe(true);
    expect(wide(3, 2)).toBe(false);
    expect(wide(0, 1)).toBe(false);
    expect(wideWalkable(ONE_GAP.walkable)(3, 3)).toBe(false);
  });

  it('has no path through a one-cell gap and has one through a two-cell gap', () => {
    const targets = [{ col: 1, row: 1 }];
    const from = 1 * TWO_GAP.cols + 6;
    expect(buildFlowField(wideWalkable(ONE_GAP.walkable), ONE_GAP.cols, ONE_GAP.rows, targets)[from]).toBe(-1);
    expect(buildFlowField(wideWalkable(TWO_GAP.walkable), TWO_GAP.cols, TWO_GAP.rows, targets)[from]).toBeGreaterThan(0);
    expect(buildFlowField(ONE_GAP.walkable, ONE_GAP.cols, ONE_GAP.rows, targets)[from]).toBeGreaterThan(0);
  });
});

describe('FlowFields', () => {
  const left = center(1, 3);
  const right = { x: 7 * TILE, y: 6 * TILE - WIDE_RADIUS };

  it('leads a wide body through a two-cell gap without touching walls', () => {
    const flow = new FlowFields(TWO_GAP.walkable, TWO_GAP.cols, TWO_GAP.rows, TILE);
    const end = walk(flow, TWO_GAP, right, WIDE_RADIUS, left);
    expect(end.x).toBeLessThan(4 * TILE);
    expect(Math.hypot(end.x - left.x, end.y - left.y)).toBeLessThan(TILE * 1.5);
  });

  it('leads a narrow body through a one-cell gap', () => {
    const flow = new FlowFields(ONE_GAP.walkable, ONE_GAP.cols, ONE_GAP.rows, TILE);
    const end = walk(flow, ONE_GAP, center(7, 5), HOSTS.guard.radius, left, 0);
    expect({ col: Math.floor(end.x / TILE), row: Math.floor(end.y / TILE) }).toEqual({ col: 1, row: 3 });
  });

  it('brings a wide body to the mouth of a gap it cannot pass and stops there', () => {
    const flow = new FlowFields(ONE_GAP.walkable, ONE_GAP.cols, ONE_GAP.rows, TILE);
    const end = walk(flow, ONE_GAP, right, WIDE_RADIUS, left);
    expect(end.x).toBeGreaterThan(5 * TILE);
    expect(end.x).toBeLessThan(6.5 * TILE);
    expect(Math.abs(end.y - 3.5 * TILE)).toBeLessThan(TILE);
  });

  it('falls back to the cell field off the corner grid', () => {
    const flow = new FlowFields(ONE_GAP.walkable, ONE_GAP.cols, ONE_GAP.rows, TILE);
    const d = flow.direction(center(4, 3), WIDE_RADIUS, left);
    expect(d.x).toBeCloseTo(-1);
  });

  it('builds each field once per target cell', () => {
    const flow = new FlowFields(TWO_GAP.walkable, TWO_GAP.cols, TWO_GAP.rows, TILE);
    const a = flow.direction(center(6, 2), HOSTS.guard.radius, left);
    const b = flow.direction(center(6, 2), HOSTS.guard.radius, { x: left.x + 10, y: left.y - 10 });
    expect(b).toEqual(a);
  });
});

describe('lab-boss', () => {
  const room = parseTiledRoom('lab-boss', JSON.parse(labBoss) as TiledMap);
  const blocked = wallGrid(room.walls);
  const map = grid(Array.from({ length: 12 }, (_, row) =>
    Array.from({ length: 20 }, (_, col) => (blocked[row * 20 + col] ? '#' : '.')).join('')));
  const chief = room.enemies.find((e) => e.type === 'chief')!;

  const starts = [center(chief.at.col, chief.at.row), { x: 840, y: 80 }, { x: 120, y: 470 }];
  const spots: GridPos[] = [
    room.spawn, { col: 1, row: 1 }, { col: 1, row: 10 }, { col: 18, row: 1 }, { col: 18, row: 10 },
    { col: 9, row: 1 }, { col: 10, row: 10 },
  ];

  it.each(spots)('brings the chief to ($col, $row) around the gaps without touching a wall', (spot) => {
    const flow = new FlowFields(map.walkable, map.cols, map.rows, TILE);
    const to = center(spot.col, spot.row);
    for (const start of starts) {
      const end = walk(flow, map, start, WIDE_RADIUS, to);
      expect(Math.hypot(end.x - to.x, end.y - to.y)).toBeLessThan(TILE * 1.5);
    }
  });

  it.each([{ col: 7, row: 1 }, { col: 12, row: 10 }])('brings the chief to the mouth of the gap at ($col, $row)', (spot) => {
    const flow = new FlowFields(map.walkable, map.cols, map.rows, TILE);
    const to = center(spot.col, spot.row);
    for (const start of starts) {
      const end = walk(flow, map, start, WIDE_RADIUS, to);
      expect(Math.hypot(end.x - to.x, end.y - to.y)).toBeLessThan(TILE * 2.5);
    }
  });

  it('brings the chief from the top right round the pillar to a parasite above the left one', () => {
    const flow = new FlowFields(map.walkable, map.cols, map.rows, TILE);
    const to = { x: 312, y: 72 };
    const end = walk(flow, map, { x: 700, y: 76 }, WIDE_RADIUS, to);
    expect(Math.hypot(end.x - to.x, end.y - to.y)).toBeLessThan(TILE * 3);
  });
});
