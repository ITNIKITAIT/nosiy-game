import { describe, expect, test } from 'vitest';
import { ROOM_COLS, ROOM_ROWS, TILE } from '../../src/config/balance';
import { HOSTS } from '../../src/config/hosts';
import { COMBAT_ROOMS_PER_FLOOR, FLOORS } from '../../src/config/floors';
import { ROOM_IDS, ROOM_LAYOUTS } from '../../src/config/rooms';
import { roomKind } from '../../src/logic/run';
import { parseTiledRoom, type TiledMap } from '../../src/logic/tiled';
import type { GridPos, HostTypeId, RoomData, RoomId } from '../../src/logic/types';

const files = import.meta.glob<string>('../../public/maps/*.tmj', { query: '?raw', import: 'default', eager: true });
const ROOMS = ROOM_IDS.map((id) => parseTiledRoom(id, JSON.parse(files[`../../public/maps/${id}.tmj`]) as TiledMap));

function countEnemies(room: RoomData): Partial<Record<HostTypeId, number>> {
  const counts: Partial<Record<HostTypeId, number>> = {};
  for (const e of room.enemies) counts[e.type] = (counts[e.type] ?? 0) + 1;
  return counts;
}

function reachableFrom(room: RoomData): Set<string> {
  const key = (p: GridPos) => `${p.col},${p.row}`;
  const walls = new Set(room.walls.map(key));
  const seen = new Set([key(room.spawn)]);
  const queue = [room.spawn];
  while (queue.length > 0) {
    const { col, row } = queue.shift()!;
    for (const next of [
      { col: col + 1, row }, { col: col - 1, row }, { col, row: row + 1 }, { col, row: row - 1 },
    ]) {
      const k = key(next);
      const inside = next.col >= 0 && next.col < ROOM_COLS && next.row >= 0 && next.row < ROOM_ROWS;
      if (!inside || walls.has(k) || seen.has(k)) continue;
      seen.add(k);
      queue.push(next);
    }
  }
  return seen;
}

function clearanceReachable(room: RoomData, radius: number, from: GridPos): Set<string> {
  const key = (p: GridPos) => `${p.col},${p.row}`;
  const fits = (col: number, row: number) => {
    const cx = (col + 0.5) * TILE;
    const cy = (row + 0.5) * TILE;
    return room.walls.every((w) => {
      const dx = Math.max(w.col * TILE - cx, 0, cx - (w.col + 1) * TILE);
      const dy = Math.max(w.row * TILE - cy, 0, cy - (w.row + 1) * TILE);
      return Math.hypot(dx, dy) >= radius;
    });
  };
  const seen = new Set<string>();
  if (!fits(from.col, from.row)) return seen;
  seen.add(key(from));
  const queue = [from];
  while (queue.length > 0) {
    const { col, row } = queue.shift()!;
    for (const next of [
      { col: col + 1, row }, { col: col - 1, row }, { col, row: row + 1 }, { col, row: row - 1 },
    ]) {
      const inside = next.col >= 0 && next.col < ROOM_COLS && next.row >= 0 && next.row < ROOM_ROWS;
      if (!inside || seen.has(key(next)) || !fits(next.col, next.row)) continue;
      seen.add(key(next));
      queue.push(next);
    }
  }
  return seen;
}

describe('кімнати', () => {
  test('підказка стартової кімнати', () => {
    expect(ROOM_LAYOUTS.start.hint).toBe('Space — стрибнути у ворога');
  });

  test('усі кімнати розбираються, склад ворогів як у дизайні', () => {
    const start = { runner: 1 };
    const labA = { guard: 3 };
    const labB = { runner: 2, guard: 1, medic: 1 };
    const labC = { shield: 1, guard: 2, medic: 1 };
    const labD = { shield: 2, runner: 2 };
    const barracksA = { heavy: 1, guard: 2, medic: 1 };
    const barracksB = { bomber: 2, shield: 1, runner: 1 };
    const boss = { chief: 1, guard: 2 };
    const expected: Record<RoomId, Partial<Record<HostTypeId, number>>> = {
      start,
      'lab-a': labA, 'lab-b': labB, 'lab-c': labC, 'lab-d': labD,
      'lab-e': { guard: 2, runner: 1, medic: 1 },
      'lab-f': { guard: 2, shield: 1, runner: 1, medic: 1 },
      'lab-g': { guard: 2, shield: 1, runner: 1 },
      'lab-boss': boss,
      'barracks-start': start,
      'barracks-a': barracksA, 'barracks-b': barracksB,
      'barracks-c': { heavy: 1, guard: 2, bomber: 1, medic: 1 },
      'barracks-d': { heavy: 1, bomber: 2, guard: 1, runner: 1 },
      'barracks-e': { shield: 2, guard: 2, bomber: 1, medic: 1 },
      'barracks-f': { heavy: 1, runner: 2, guard: 1, bomber: 1 },
      'barracks-g': { heavy: 2, shield: 1, guard: 1, medic: 1 },
      'barracks-boss': { warden: 1, guard: 1, bomber: 1 },
      'control-start': start,
      'control-a': { guard: 2, shield: 1, medic: 1, heavy: 1, bomber: 1 },
      'control-b': { guard: 2, runner: 1, medic: 1, shield: 1, heavy: 1, bomber: 1 },
      'control-c': { bomber: 1, medic: 1, heavy: 1, shield: 1, guard: 1, runner: 1 },
      'control-d': { bomber: 1, shield: 1, guard: 2, medic: 1, runner: 1, heavy: 1 },
      'control-e': { guard: 1, bomber: 1, heavy: 1, shield: 1, medic: 1, runner: 1 },
      'control-f': { guard: 2, bomber: 1, heavy: 1, medic: 1, shield: 1 },
      'control-g': { bomber: 1, guard: 1, heavy: 2, medic: 1, runner: 1 },
      'control-boss': { director: 1, guard: 2 },
    };
    const elites: Partial<Record<RoomId, Partial<Record<HostTypeId, number>>>> = {
      'control-a': { guard: 1, heavy: 1 },
      'control-b': { guard: 1, bomber: 1 },
      'control-c': { shield: 1, guard: 1 },
      'control-d': { runner: 1, heavy: 1 },
      'control-e': { bomber: 1 },
      'control-f': { bomber: 1, guard: 1 },
      'control-g': { guard: 1, heavy: 1 },
    };
    for (const room of ROOMS) {
      const id = room.id;
      expect(countEnemies(room), id).toEqual(expected[id]);
      expect(countEnemies({ ...room, enemies: room.enemies.filter((e) => e.elite) }), id).toEqual(elites[id] ?? {});
      if (roomKind(id) === 'boss') expect(room.door, id).toBeNull();
      else expect(room.door, id).not.toBeNull();
    }
  });

  test('суцільна рамка, двері на правій стіні, старт ліворуч, жодного ворога ближче 5 клітинок до старту', () => {
    const cheb = (a: GridPos, b: GridPos) => Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
    for (const room of ROOMS) {
      const id = room.id;
      const walls = new Set(room.walls.map((w) => `${w.col},${w.row}`));
      for (let row = 0; row < ROOM_ROWS; row++) {
        for (let col = 0; col < ROOM_COLS; col++) {
          const border = row === 0 || row === ROOM_ROWS - 1 || col === 0 || col === ROOM_COLS - 1;
          const isDoor = room.door?.col === col && room.door?.row === row;
          if (border && !isDoor) expect(walls.has(`${col},${row}`), `${id} ${col},${row}`).toBe(true);
        }
      }
      if (room.door) expect(room.door.col, id).toBe(ROOM_COLS - 1);
      expect(room.spawn.col, id).toBeLessThan(ROOM_COLS / 4);
      for (const e of room.enemies) expect(cheb(e.at, room.spawn), `${id} ${e.type}`).toBeGreaterThanOrEqual(5);
    }
  });

  test('поверхи: старт, пул із 7 бойових кімнат і бос; кожна кімната рівно на одному поверсі', () => {
    expect(FLOORS.map((f) => [f.id, f.name])).toEqual([
      ['lab', 'Лабораторія'], ['barracks', 'Казарми'], ['control', 'Центр керування'],
    ]);
    expect(FLOORS.map((f) => f.tileset)).toEqual(['lab', 'barracks', 'control']);
    expect(COMBAT_ROOMS_PER_FLOOR).toBe(4);
    const all = FLOORS.flatMap((f) => [f.start, ...f.pool, f.boss]);
    expect([...all].sort()).toEqual([...ROOM_IDS].sort());
    for (const floor of FLOORS) {
      expect(floor.pool, floor.id).toHaveLength(7);
      expect(roomKind(floor.start), floor.id).toBe('start');
      expect(roomKind(floor.boss), floor.id).toBe('boss');
      for (const id of floor.pool) expect(roomKind(id), id).toBe('combat');
    }
  });

  test('у кімнаті боса є бос, в інших — ні', () => {
    for (const room of ROOMS) {
      const bosses = room.enemies.filter((e) => HOSTS[e.type].boss);
      expect(bosses, room.id).toHaveLength(roomKind(room.id) === 'boss' ? 1 : 0);
    }
  });

  test('у кожній кімнаті вся підлога, вороги й двері досяжні від старту', () => {
    for (const room of ROOMS) {
      const id = room.id;
      const reached = reachableFrom(room);
      const walls = new Set(room.walls.map((w) => `${w.col},${w.row}`));
      const targets: GridPos[] = [
        ...room.enemies.map((e) => e.at), ...room.reinforcements, ...(room.door ? [room.door] : []),
      ];
      for (let row = 0; row < ROOM_ROWS; row++) {
        for (let col = 0; col < ROOM_COLS; col++) {
          if (!walls.has(`${col},${row}`)) targets.push({ col, row });
        }
      }
      const unreached = targets.filter((p) => !reached.has(`${p.col},${p.row}`));
      expect(unreached, id).toEqual([]);
    }
  });

  test('тіло, ширше за пів клітинки, проходить від свого місця до старту', () => {
    for (const room of ROOMS) {
      for (const enemy of room.enemies) {
        const { radius } = HOSTS[enemy.type];
        if (radius <= TILE / 2) continue;
        const reached = clearanceReachable(room, radius, enemy.at);
        expect(reached.has(`${room.spawn.col},${room.spawn.row}`), `${room.id} ${enemy.type}`).toBe(true);
      }
    }
  });

  test('у кімнаті боса 2 точки підкріплення далеко від старту і не поруч із босом, в інших кімнатах їх немає', () => {
    for (const room of ROOMS) {
      const id = room.id;
      if (roomKind(id) !== 'boss') {
        expect(room.reinforcements, id).toEqual([]);
        continue;
      }
      expect(room.reinforcements, id).toHaveLength(2);
      const boss = room.enemies.find((e) => HOSTS[e.type].boss)!.at;
      const cheb = (a: GridPos, b: GridPos) => Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
      for (const p of room.reinforcements) {
        expect(cheb(p, room.spawn)).toBeGreaterThanOrEqual(5);
        expect(cheb(p, boss)).toBeGreaterThan(1);
      }
    }
  });
});
