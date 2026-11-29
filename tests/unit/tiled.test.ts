import { describe, expect, test } from 'vitest';
import { ROOM_IDS } from '../../src/config/rooms';
import { parseTiledRoom, wallGrid, type TiledMap, type TiledObject } from '../../src/logic/tiled';

const files = import.meta.glob<string>('../../public/maps/*.tmj', { query: '?raw', import: 'default', eager: true });
const loadMap = (id: string) => JSON.parse(files[`../../public/maps/${id}.tmj`]) as TiledMap;

const TILE = 48;
const point = (type: string, col: number, row: number, host?: string): TiledObject => ({
  id: 100 + col * 20 + row,
  type,
  x: col * TILE + TILE / 2,
  y: row * TILE + TILE / 2,
  ...(host && { properties: [{ name: 'host', type: 'string', value: host }] }),
});

function objectsOf(map: TiledMap): TiledObject[] {
  const layer = map.layers.find((l) => l.name === 'objects');
  if (layer?.type !== 'objectgroup') throw new Error('no objects layer');
  return layer.objects;
}

function wallData(map: TiledMap): number[] {
  const layer = map.layers.find((l) => l.name === 'walls');
  if (layer?.type !== 'tilelayer' || typeof layer.data === 'string') throw new Error('no walls layer');
  return layer.data;
}

function startWith(edit: (map: TiledMap) => void): TiledMap {
  const map = loadMap('start');
  edit(map);
  return map;
}

describe('parseTiledRoom', () => {
  test('стартова кімната розбирається правильно', () => {
    const room = parseTiledRoom('start', loadMap('start'));
    expect(room.spawn).toEqual({ col: 3, row: 5 });
    expect(room.door).toEqual({ col: 19, row: 5 });
    expect(room.enemies).toEqual([{ type: 'runner', at: { col: 15, row: 5 } }]);
    expect(room.reinforcements).toEqual([]);
    expect(room.walls).toHaveLength(59);
    expect(room.walls).toContainEqual({ col: 0, row: 0 });
    expect(room.walls).not.toContainEqual({ col: 19, row: 5 });
  });

  test('неправильний розмір — помилка', () => {
    expect(() => parseTiledRoom('start', startWith((m) => { m.width = 10; }))).toThrow(/^Room start: expected 20x12$/);
    expect(() => parseTiledRoom('start', startWith((m) => { wallData(m).pop(); }))).toThrow(/^Room start: expected 20x12$/);
    expect(() => parseTiledRoom('start', startWith((m) => { m.tilewidth = 32; }))).toThrow(/^Room start: expected 48px tiles$/);
  });

  test('без шару стін або з не-CSV даними — помилка', () => {
    const noWalls = startWith((m) => { m.layers = m.layers.filter((l) => l.name !== 'walls'); });
    expect(() => parseTiledRoom('start', noWalls)).toThrow(/^Room start: needs a CSV tile layer 'walls'$/);
    const base64 = startWith((m) => { m.layers = m.layers.map((l) => (l.name === 'walls' ? { ...l, data: 'AAAA' } : l)); });
    expect(() => parseTiledRoom('start', base64)).toThrow(/^Room start: needs a CSV tile layer 'walls'$/);
    const noObjects = startWith((m) => { m.layers = m.layers.filter((l) => l.name !== 'objects'); });
    expect(() => parseTiledRoom('start', noObjects)).toThrow(/^Room start: needs an object layer 'objects'$/);
  });

  test('два старти — помилка', () => {
    const map = startWith((m) => { objectsOf(m).push(point('spawn', 5, 2)); });
    expect(() => parseTiledRoom('start', map)).toThrow(/^Room start: expected exactly one spawn$/);
  });

  test('двоє дверей — помилка', () => {
    const map = startWith((m) => { objectsOf(m).push(point('door', 19, 6)); wallData(m)[6 * 20 + 19] = 0; });
    expect(() => parseTiledRoom('start', map)).toThrow(/^Room start: expected at most one door$/);
  });

  test('немає ні дверей, ні боса — помилка', () => {
    const map = startWith((m) => {
      const objects = objectsOf(m);
      objects.splice(objects.findIndex((o) => o.type === 'door'), 1);
    });
    expect(() => parseTiledRoom('start', map)).toThrow(/^Room start: needs a door or a boss$/);
  });

  test('невідомий тип об\'єкта, невідоме тіло і невідома плитка — помилка з координатами', () => {
    const unknownType = startWith((m) => { objectsOf(m).push(point('chest', 5, 2)); });
    expect(() => parseTiledRoom('start', unknownType)).toThrow(/^Room start: unknown object 'chest' at col 5, row 2$/);
    const unknownHost = startWith((m) => { objectsOf(m).push(point('enemy', 5, 2, 'dragon')); });
    expect(() => parseTiledRoom('start', unknownHost)).toThrow(/^Room start: unknown host 'dragon' at col 5, row 2$/);
    const parasite = startWith((m) => { objectsOf(m).push(point('enemy', 5, 2, 'parasite')); });
    expect(() => parseTiledRoom('start', parasite)).toThrow(/^Room start: unknown host 'parasite' at col 5, row 2$/);
    const inherited = startWith((m) => { objectsOf(m).push(point('enemy', 5, 2, 'constructor')); });
    expect(() => parseTiledRoom('start', inherited)).toThrow(/^Room start: unknown host 'constructor' at col 5, row 2$/);
    const noHost = startWith((m) => { objectsOf(m).push(point('enemy', 5, 2)); });
    expect(() => parseTiledRoom('start', noHost)).toThrow(/^Room start: unknown host 'undefined' at col 5, row 2$/);
    const unknownTile = startWith((m) => { wallData(m)[2 * 20 + 5] = 3; });
    expect(() => parseTiledRoom('start', unknownTile)).toThrow(/^Room start: unknown tile 3 at col 5, row 2$/);
  });

  test('об\'єкт поза сіткою — помилка', () => {
    for (const [x, y] of [[-1, 100], [960, 100], [100, 576], [100, -5]]) {
      const map = startWith((m) => { objectsOf(m).push({ id: 77, type: 'enemy', x, y }); });
      expect(() => parseTiledRoom('start', map), `${x},${y}`).toThrow(/^Room start: object 77 outside the grid$/);
    }
  });

  test('точка підкріплення не стіна і потрапляє в reinforcements', () => {
    const room = parseTiledRoom('start', startWith((m) => { objectsOf(m).push(point('reinforcement', 5, 2)); }));
    expect(room.reinforcements).toEqual([{ col: 5, row: 2 }]);
    expect(room.walls).not.toContainEqual({ col: 5, row: 2 });
  });

  test('вороги й підкріплення йдуть по рядках, незалежно від порядку об\'єктів', () => {
    const room = parseTiledRoom('start', startWith((m) => {
      objectsOf(m).unshift(
        point('enemy', 12, 2, 'medic'), point('enemy', 11, 2, 'bomber'), point('enemy', 10, 2, 'heavy'),
        point('reinforcement', 4, 9), point('reinforcement', 4, 1),
      );
    }));
    expect(room.enemies).toEqual([
      { type: 'heavy', at: { col: 10, row: 2 } },
      { type: 'bomber', at: { col: 11, row: 2 } },
      { type: 'medic', at: { col: 12, row: 2 } },
      { type: 'runner', at: { col: 15, row: 5 } },
    ]);
    expect(room.reinforcements).toEqual([{ col: 4, row: 1 }, { col: 4, row: 9 }]);
  });

  test('необов\'язкова властивість elite у ворога', () => {
    const withElite = (value: unknown, type = 'bool') => startWith((m) => {
      const enemy = point('enemy', 5, 2, 'guard');
      enemy.properties!.push({ name: 'elite', type, value });
      objectsOf(m).push(enemy);
    });
    expect(parseTiledRoom('start', withElite(true)).enemies[0]).toEqual({ type: 'guard', at: { col: 5, row: 2 }, elite: true });
    expect(parseTiledRoom('start', withElite(false)).enemies[0]).toEqual({ type: 'guard', at: { col: 5, row: 2 } });
    expect(parseTiledRoom('start', loadMap('start')).enemies[0]).not.toHaveProperty('elite');
    expect(() => parseTiledRoom('start', withElite('true', 'string')))
      .toThrow(/^Room start: elite must be a bool at col 5, row 2$/);
    expect(() => parseTiledRoom('start', withElite(1))).toThrow(/^Room start: elite must be a bool at col 5, row 2$/);
  });

  test('без дверей можна тільки з босом', () => {
    const room = parseTiledRoom('lab-boss', loadMap('lab-boss'));
    expect(room.door).toBeNull();
    expect(room.enemies.map((e) => e.type)).toContain('chief');
  });

  test('стіна з прапорцем відображення', () => {
    const room = parseTiledRoom('start', startWith((m) => { wallData(m)[3 * 20 + 6] = 2 | 0x80000000; }));
    expect(room.walls).toContainEqual({ col: 6, row: 3 });
  });

  test('точка на стіні — помилка з координатами', () => {
    const onBorder = startWith((m) => {
      const spawn = objectsOf(m).find((o) => o.type === 'spawn')!;
      spawn.x = TILE / 2;
    });
    expect(() => parseTiledRoom('start', onBorder)).toThrow(/^Room start: spawn on a wall at col 0, row 5$/);
    for (const type of ['enemy', 'door', 'reinforcement']) {
      const map = startWith((m) => { objectsOf(m).push(point(type, 6, 3, 'guard')); wallData(m)[3 * 20 + 6] = 2; });
      expect(() => parseTiledRoom('start', map), type).toThrow(new RegExp(`^Room start: ${type} on a wall at col 6, row 3$`));
    }
  });

  test('сітка навігації: стіна заблокована, намальована підлога (gid 1) і порожня клітинка прохідні', () => {
    const room = parseTiledRoom('start', startWith((m) => { wallData(m)[2 * 20 + 5] = 1; }));
    const grid = wallGrid(room.walls);
    expect(grid[2 * 20 + 5]).toBe(0);
    expect(grid[2 * 20 + 6]).toBe(0);
    expect(grid[0]).toBe(1);
    expect(grid[5 * 20 + 19]).toBe(0);
  });
});

describe('файли карт', () => {
  test('у кожної кімнати є карта, зайвих карт немає', () => {
    const ids = Object.keys(files).map((path) => path.replace('../../public/maps/', '').replace('.tmj', ''));
    expect(ids.sort()).toEqual([...ROOM_IDS].sort());
  });

  test('формат Tiled: 20×12, плитка 48, вбудований тайлсет tiles.png, унікальні id об\'єктів', () => {
    for (const id of ROOM_IDS) {
      const map = loadMap(id) as TiledMap & Record<string, unknown>;
      expect(map, id).toMatchObject({
        type: 'map', orientation: 'orthogonal', renderorder: 'right-down', infinite: false,
        width: 20, height: 12, tilewidth: TILE, tileheight: TILE,
      });
      expect(typeof map.version, id).toBe('string');
      expect(typeof map.tiledversion, id).toBe('string');
      expect(map.tilesets, id).toEqual([expect.objectContaining({
        firstgid: 1, name: 'tiles', image: 'tiles.png', imagewidth: 96, imageheight: 48,
        tilewidth: TILE, tileheight: TILE, tilecount: 2, columns: 2,
      })]);
      const ids = objectsOf(map).map((o) => o.id);
      expect(new Set(ids).size, id).toBe(ids.length);
      expect(map.nextobjectid as number, id).toBeGreaterThan(Math.max(...ids));
      expect(map.nextlayerid as number, id).toBeGreaterThan(map.layers.length);
    }
  });
});
