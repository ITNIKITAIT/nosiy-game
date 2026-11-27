import { ROOM_COLS, ROOM_ROWS, TILE } from '../config/balance';
import { HOSTS } from '../config/hosts';
import type { GridPos, HostTypeId, RoomData, RoomId } from './types';

export const WALL_GID = 2;
const FLOOR_GID = 1;
// Tiled keeps flip and rotation flags in the top bits of a gid.
const GID_MASK = 0x1fffffff;

export interface TiledObject {
  id: number; x: number; y: number; type?: string;
  properties?: { name: string; type: string; value: unknown }[];
}

export type TiledLayer =
  | { type: 'tilelayer'; name: string; data: number[] | string }
  | { type: 'objectgroup'; name: string; objects: TiledObject[] };

export interface TiledMap { width: number; height: number; tilewidth: number; tileheight: number; layers: TiledLayer[] }

const byCell = (a: GridPos, b: GridPos) => a.row - b.row || a.col - b.col;

function isEnemyHost(host: unknown): host is HostTypeId {
  return typeof host === 'string' && host !== 'parasite' && Object.hasOwn(HOSTS, host);
}

export function wallGrid(walls: GridPos[]): Uint8Array {
  const grid = new Uint8Array(ROOM_COLS * ROOM_ROWS);
  for (const { col, row } of walls) grid[row * ROOM_COLS + col] = 1;
  return grid;
}

export function parseTiledRoom(id: RoomId, map: TiledMap): RoomData {
  const wallLayer = map.layers.find((l) => l.name === 'walls');
  const objectLayer = map.layers.find((l) => l.name === 'objects');
  if (wallLayer?.type !== 'tilelayer' || !Array.isArray(wallLayer.data)) {
    throw new Error(`Room ${id}: needs a CSV tile layer 'walls'`);
  }
  if (objectLayer?.type !== 'objectgroup') throw new Error(`Room ${id}: needs an object layer 'objects'`);
  if (map.width !== ROOM_COLS || map.height !== ROOM_ROWS || wallLayer.data.length !== ROOM_COLS * ROOM_ROWS) {
    throw new Error(`Room ${id}: expected ${ROOM_COLS}x${ROOM_ROWS}`);
  }
  if (map.tilewidth !== TILE || map.tileheight !== TILE) throw new Error(`Room ${id}: expected ${TILE}px tiles`);

  const walls: GridPos[] = [];
  wallLayer.data.forEach((raw, i) => {
    const gid = raw & GID_MASK;
    const col = i % ROOM_COLS;
    const row = Math.floor(i / ROOM_COLS);
    if (gid === WALL_GID) walls.push({ col, row });
    else if (gid !== 0 && gid !== FLOOR_GID) throw new Error(`Room ${id}: unknown tile ${gid} at col ${col}, row ${row}`);
  });
  const grid = wallGrid(walls);

  const spawns: GridPos[] = [];
  const doors: GridPos[] = [];
  const enemies: RoomData['enemies'] = [];
  const reinforcements: GridPos[] = [];

  for (const obj of objectLayer.objects) {
    const col = Math.floor(obj.x / TILE);
    const row = Math.floor(obj.y / TILE);
    if (col < 0 || col >= ROOM_COLS || row < 0 || row >= ROOM_ROWS) {
      throw new Error(`Room ${id}: object ${obj.id} outside the grid`);
    }
    const at = { col, row };
    const { type } = obj;
    if (grid[row * ROOM_COLS + col]) throw new Error(`Room ${id}: ${type} on a wall at col ${col}, row ${row}`);
    if (type === 'spawn') spawns.push(at);
    else if (type === 'door') doors.push(at);
    else if (type === 'reinforcement') reinforcements.push(at);
    else if (type === 'enemy') {
      const host = obj.properties?.find((p) => p.name === 'host')?.value;
      if (!isEnemyHost(host)) throw new Error(`Room ${id}: unknown host '${host}' at col ${col}, row ${row}`);
      const elite = obj.properties?.find((p) => p.name === 'elite');
      if (elite && (elite.type !== 'bool' || typeof elite.value !== 'boolean')) {
        throw new Error(`Room ${id}: elite must be a bool at col ${col}, row ${row}`);
      }
      enemies.push(elite?.value ? { type: host, at, elite: true } : { type: host, at });
    } else throw new Error(`Room ${id}: unknown object '${type}' at col ${col}, row ${row}`);
  }

  if (spawns.length !== 1) throw new Error(`Room ${id}: expected exactly one spawn`);
  if (doors.length > 1) throw new Error(`Room ${id}: expected at most one door`);
  const door = doors[0] ?? null;
  if (!door && !enemies.some((e) => HOSTS[e.type].boss)) throw new Error(`Room ${id}: needs a door or a boss`);

  // Sorted by cell: reinforcement order picks the host type, so it must not follow Tiled object order.
  enemies.sort((a, b) => byCell(a.at, b.at));
  reinforcements.sort(byCell);
  return { id, walls, spawn: spawns[0], door, enemies, reinforcements };
}
