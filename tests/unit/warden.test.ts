import { describe, expect, test } from 'vitest';
import { WARDEN } from '../../src/config/bosses';
import { HOSTS } from '../../src/config/hosts';
import { armourBlocks, turnToward, wardenTurnRate } from '../../src/logic/warden';

const ARC = WARDEN.armourArcDeg;
const pos = { x: 100, y: 100 };
const east = { x: 1, y: 0 };

describe('armourBlocks', () => {
  test('спереду блокує, ззаду ні', () => {
    expect(armourBlocks(east, pos, { x: 200, y: 100 }, ARC)).toBe(true);
    expect(armourBlocks(east, pos, { x: 200, y: 160 }, ARC)).toBe(true);
    expect(armourBlocks(east, pos, { x: 0, y: 100 }, ARC)).toBe(false);
    expect(armourBlocks(east, pos, { x: 99, y: 300 }, ARC)).toBe(false);
  });

  test('рівно 90° від напрямку — ще спереду', () => {
    expect(armourBlocks(east, pos, { x: 100, y: 300 }, ARC)).toBe(true);
    expect(armourBlocks(east, pos, { x: 100, y: -50 }, ARC)).toBe(true);
    const diag = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
    expect(armourBlocks(diag, pos, { x: 0, y: 200 }, ARC)).toBe(true);
    expect(armourBlocks(diag, pos, { x: 200, y: 0 }, ARC)).toBe(true);
  });

  test('трохи за 90° — уже ззаду', () => {
    expect(armourBlocks(east, pos, { x: 99.9, y: 300 }, ARC)).toBe(false);
  });

  test('джерело в самому центрі тіла не блокується', () => {
    expect(armourBlocks(east, pos, { ...pos }, ARC)).toBe(false);
  });

  test('напрямок не має бути одиничним', () => {
    expect(armourBlocks({ x: 0, y: -5 }, pos, { x: 100, y: 0 }, ARC)).toBe(true);
    expect(armourBlocks({ x: 0, y: -5 }, pos, { x: 100, y: 200 }, ARC)).toBe(false);
  });
});

describe('turnToward', () => {
  const rate = Math.PI / 2;

  test('повертає не більше за швидкість на крок', () => {
    expect(turnToward(0, Math.PI / 2, rate, 0.5)).toBeCloseTo(Math.PI / 4);
    expect(turnToward(0, -Math.PI / 2, rate, 0.5)).toBeCloseTo(-Math.PI / 4);
  });

  test('ближча ціль досягається точно, без перельоту', () => {
    expect(turnToward(0, 0.1, rate, 1)).toBeCloseTo(0.1);
    expect(turnToward(1, 1, rate, 1)).toBe(1);
  });

  test('крізь ±π повертає коротшим шляхом', () => {
    const from = Math.PI - 0.1;
    const to = -Math.PI + 0.1;
    expect(turnToward(from, to, rate, 0.2)).toBeCloseTo(to);
    expect(turnToward(from, to, rate, 0.1)).toBeCloseTo(from + rate * 0.1 - 2 * Math.PI);
    expect(turnToward(-Math.PI + 0.1, Math.PI - 0.3, 1, 0.2)).toBeCloseTo(Math.PI - 0.1);
    expect(turnToward(-Math.PI + 0.1, Math.PI - 0.3, 1, 0.1)).toBeCloseTo(Math.PI);
  });

  test('результат у межах (-π, π]', () => {
    for (const [c, d] of [[3, -3], [-3, 3], [Math.PI, -Math.PI], [0, 7], [10, -10]]) {
      const r = turnToward(c, d, 0.5, 1);
      expect(r).toBeGreaterThan(-Math.PI);
      expect(r).toBeLessThanOrEqual(Math.PI);
    }
  });

  test('без часу не повертає', () => {
    expect(turnToward(0.3, 2, rate, 0)).toBeCloseTo(0.3);
  });
});

describe('wardenTurnRate', () => {
  test('36°/с, а з половини здоров\'я — 48°/с', () => {
    expect(wardenTurnRate(1)).toBeCloseTo(Math.PI / 5);
    expect(wardenTurnRate(0.51)).toBeCloseTo(Math.PI / 5);
    expect(wardenTurnRate(0.5)).toBeCloseTo((4 * Math.PI) / 15);
    expect(wardenTurnRate(0.1)).toBeCloseTo((4 * Math.PI) / 15);
  });

  test('числа Бронегвардійця з плану', () => {
    expect(HOSTS.warden).toMatchObject({ maxHp: 500, speed: 70, radius: 30, boss: true });
    expect(HOSTS.warden.attack).toEqual({ kind: 'slam', damage: 25, radius: 110, cooldown: 1.6, knockback: 260 });
    expect(WARDEN).toMatchObject({ armourArcDeg: 180, slamTelegraph: 0.5 });
  });
});
