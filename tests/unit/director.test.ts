import { describe, expect, test } from 'vitest';
import { DIRECTOR } from '../../src/config/bosses';
import { directorPhase, dronesToSpawn, modulePositions, ringDirections } from '../../src/logic/director';

describe('directorPhase', () => {
  test('фаза = кількість зламаних модулів', () => {
    expect(directorPhase([150, 150, 150])).toBe(0);
    expect(directorPhase([150, 0, 150])).toBe(1);
    expect(directorPhase([0, 20, 0])).toBe(2);
    expect(directorPhase([0, 0, 0])).toBe(3);
  });

  test('модуль із часткою здоров\'я ще цілий', () => {
    expect(directorPhase([0.5, 1, 149])).toBe(0);
  });
});

describe('ringDirections', () => {
  test('12 одиничних напрямків через 30°, що в сумі гасять одне одного', () => {
    const dirs = ringDirections(12);
    expect(dirs).toHaveLength(12);
    for (const d of dirs) expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
    for (let i = 0; i < 12; i++) {
      const a = dirs[i];
      const b = dirs[(i + 1) % 12];
      expect((Math.acos(a.x * b.x + a.y * b.y) * 180) / Math.PI).toBeCloseTo(30);
    }
    expect(dirs.reduce((s, d) => s + d.x, 0)).toBeCloseTo(0);
    expect(dirs.reduce((s, d) => s + d.y, 0)).toBeCloseTo(0);
  });

  test('перший напрямок — під startDeg', () => {
    expect(ringDirections(12)[0].x).toBeCloseTo(1);
    expect(ringDirections(12)[0].y).toBeCloseTo(0);
    const turned = ringDirections(12, 90)[0];
    expect(turned.x).toBeCloseTo(0);
    expect(turned.y).toBeCloseTo(1);
  });
});

describe('modulePositions', () => {
  const center = { x: 500, y: 300 };
  const { count, orbit } = DIRECTOR.modules;

  test('3 модулі на відстані 64 px, рівно через 120°', () => {
    const at = modulePositions(center, 0);
    expect(at).toHaveLength(count);
    for (const p of at) expect(Math.hypot(p.x - center.x, p.y - center.y)).toBeCloseTo(orbit);
    expect(orbit).toBe(64);
    const angle = (p: { x: number; y: number }) => (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
    expect(angle(at[0])).toBeCloseTo(0);
    expect(angle(at[1])).toBeCloseTo(120);
    expect(angle(at[2])).toBeCloseTo(-120);
  });

  test('за секунду орбіта повертається на 60°', () => {
    const [first] = modulePositions(center, 1000);
    expect(first.x).toBeCloseTo(center.x + orbit * Math.cos(Math.PI / 3));
    expect(first.y).toBeCloseTo(center.y + orbit * Math.sin(Math.PI / 3));
    const [full] = modulePositions(center, 6000);
    expect(full.x).toBeCloseTo(center.x + orbit);
    expect(full.y).toBeCloseTo(center.y);
  });
});

describe('dronesToSpawn', () => {
  test('по 2 за хвилю, не більше 4 живих', () => {
    expect([0, 1, 2, 3, 4, 5].map((alive) => dronesToSpawn(alive))).toEqual([2, 2, 2, 1, 0, 0]);
  });
});
