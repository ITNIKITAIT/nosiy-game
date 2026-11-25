import type { GridPos, Vec2 } from './types';

export type Walkable = (col: number, row: number) => boolean;

// Orthogonal first, so ties in flowDirection prefer straight moves.
const STEPS: readonly (readonly [number, number])[] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

function canStep(walkable: Walkable, col: number, row: number, dc: number, dr: number): boolean {
  if (!walkable(col + dc, row + dr)) return false;
  return dc === 0 || dr === 0 || (walkable(col + dc, row) && walkable(col, row + dr));
}

export function buildFlowField(walkable: Walkable, cols: number, rows: number, targets: readonly GridPos[]): Int32Array {
  const field = new Int32Array(cols * rows).fill(-1);
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;
  for (const target of targets) {
    if (!walkable(target.col, target.row)) continue;
    const index = target.row * cols + target.col;
    if (field[index] === 0) continue;
    field[index] = 0;
    queue[tail++] = index;
  }

  while (head < tail) {
    const index = queue[head++]!;
    const col = index % cols;
    const row = (index - col) / cols;
    const next = field[index]! + 1;
    for (const [dc, dr] of STEPS) {
      if (!canStep(walkable, col, row, dc, dr)) continue;
      const neighbour = (row + dr) * cols + col + dc;
      if (field[neighbour] !== -1) continue;
      field[neighbour] = next;
      queue[tail++] = neighbour;
    }
  }
  return field;
}

export function wideWalkable(walkable: Walkable): Walkable {
  return (col, row) => walkable(col, row) && walkable(col + 1, row) && walkable(col, row + 1) && walkable(col + 1, row + 1);
}

export class FlowFields {
  private readonly fields = new Map<string, Int32Array>();
  private readonly wide: Walkable;
  private areas: Int32Array | null = null;

  constructor(
    private readonly walkable: Walkable,
    private readonly cols: number,
    private readonly rows: number,
    private readonly tile: number,
  ) {
    this.wide = wideWalkable(walkable);
  }

  clear(): void {
    this.fields.clear();
    this.areas = null;
  }

  direction(from: Vec2, radius: number, to: Vec2): Vec2 {
    const { cols, rows, tile } = this;
    if (radius * 2 > tile) {
      const shifted = { x: from.x - tile / 2, y: from.y - tile / 2 };
      const field = this.wideField(shifted, to);
      if (field) return flowDirection(field, cols, rows, this.wide, shifted, tile);
    }
    return flowDirection(this.narrowField(to), cols, rows, this.walkable, from, tile);
  }

  private narrowField(to: Vec2): Int32Array {
    const col = Math.floor(to.x / this.tile);
    const row = Math.floor(to.y / this.tile);
    const key = `n${col},${row}`;
    let field = this.fields.get(key);
    if (!field) {
      field = buildFlowField(this.walkable, this.cols, this.rows, [{ col, row }]);
      this.fields.set(key, field);
    }
    return field;
  }

  private wideField(at: Vec2, to: Vec2): Int32Array | null {
    const { cols, rows, tile } = this;
    const col = Math.floor(at.x / tile);
    const row = Math.floor(at.y / tile);
    const areas = this.areaMap();
    const area = col >= 0 && row >= 0 && col < cols && row < rows ? areas[row * cols + col]! : -1;
    if (area < 0) return null;
    const key = `w${Math.floor(to.x / tile)},${Math.floor(to.y / tile)}:${area}`;
    let field = this.fields.get(key);
    if (field) return field;

    const narrow = this.narrowField(to);
    let best = -1;
    let targets: GridPos[] = [];
    for (let i = 0; i < areas.length; i++) {
      if (areas[i] !== area) continue;
      const d = Math.min(...[i, i + 1, i + cols, i + cols + 1].map((j) => narrow[j]!).filter((cell) => cell >= 0));
      if (d === Infinity || (best >= 0 && d > best)) continue;
      if (d !== best) targets = [];
      best = d;
      targets.push({ col: i % cols, row: (i - (i % cols)) / cols });
    }
    field = buildFlowField(this.wide, cols, rows, targets);
    this.fields.set(key, field);
    return field;
  }

  private areaMap(): Int32Array {
    if (this.areas) return this.areas;
    const { cols, rows } = this;
    const areas = new Int32Array(cols * rows).fill(-1);
    let next = 0;
    for (let i = 0; i < areas.length; i++) {
      const col = i % cols;
      const row = (i - col) / cols;
      if (areas[i] !== -1 || !this.wide(col, row)) continue;
      const field = buildFlowField(this.wide, cols, rows, [{ col, row }]);
      for (let j = 0; j < field.length; j++) if (field[j]! >= 0) areas[j] = next;
      next++;
    }
    this.areas = areas;
    return areas;
  }
}

export function flowDirection(
  field: Int32Array,
  cols: number,
  rows: number,
  walkable: Walkable,
  from: Vec2,
  tile: number,
): Vec2 {
  const col = Math.floor(from.x / tile);
  const row = Math.floor(from.y / tile);
  const inside = col >= 0 && row >= 0 && col < cols && row < rows;
  const here = inside ? field[row * cols + col]! : -1;
  if (here <= 0) return { x: 0, y: 0 };

  let best = -1;
  let bestCol = 0;
  let bestRow = 0;
  for (const [dc, dr] of STEPS) {
    if (!canStep(walkable, col, row, dc, dr)) continue;
    const c = col + dc;
    const r = row + dr;
    if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
    const d = field[r * cols + c]!;
    if (d < 0) continue;
    if (best === -1 || d < best) {
      best = d;
      bestCol = c;
      bestRow = r;
    }
  }
  if (best === -1) return { x: 0, y: 0 };

  const dx = (bestCol + 0.5) * tile - from.x;
  const dy = (bestRow + 0.5) * tile - from.y;
  const len = Math.hypot(dx, dy);
  return { x: dx / len, y: dy / len };
}

export function hasLineOfSight(walkable: Walkable, tile: number, a: Vec2, b: Vec2): boolean {
  let col = Math.floor(a.x / tile);
  let row = Math.floor(a.y / tile);
  const endCol = Math.floor(b.x / tile);
  const endRow = Math.floor(b.y / tile);
  if (!walkable(col, row)) return false;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const stepCol = Math.sign(dx);
  const stepRow = Math.sign(dy);
  const deltaX = dx !== 0 ? tile / Math.abs(dx) : Infinity;
  const deltaY = dy !== 0 ? tile / Math.abs(dy) : Infinity;
  let maxX = dx > 0 ? ((col + 1) * tile - a.x) / dx : dx < 0 ? (col * tile - a.x) / dx : Infinity;
  let maxY = dy > 0 ? ((row + 1) * tile - a.y) / dy : dy < 0 ? (row * tile - a.y) / dy : Infinity;

  while (col !== endCol || row !== endRow) {
    const needCol = col !== endCol;
    const needRow = row !== endRow;
    if (needCol && (!needRow || maxX < maxY - 1e-9)) {
      col += stepCol;
      maxX += deltaX;
    } else if (needRow && (!needCol || maxY < maxX - 1e-9)) {
      row += stepRow;
      maxY += deltaY;
    } else {
      if (!walkable(col + stepCol, row) || !walkable(col, row + stepRow)) return false;
      col += stepCol;
      row += stepRow;
      maxX += deltaX;
      maxY += deltaY;
    }
    if (!walkable(col, row)) return false;
  }
  return true;
}

export function separation(self: Vec2, others: { pos: Vec2; radius: number }[], selfRadius: number): Vec2 {
  let x = 0;
  let y = 0;
  for (const other of others) {
    const limit = (selfRadius + other.radius) * 1.2;
    const dx = self.x - other.pos.x;
    const dy = self.y - other.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= limit) continue;
    const strength = (limit - dist) / limit;
    if (dist === 0) {
      x += strength;
      continue;
    }
    x += (dx / dist) * strength;
    y += (dy / dist) * strength;
  }
  return { x, y };
}
