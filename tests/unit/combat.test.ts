import { describe, expect, it } from 'vitest';
import { HOSTS } from '../../src/config/hosts';
import {
  applyDamage,
  attackDamage,
  eliteHost,
  explosionTargets,
  inMeleeArc,
  isBlockedByShield,
  spreadDirections,
} from '../../src/logic/combat';

describe('explosionTargets', () => {
  it('hits targets whose distance is within radius + target radius', () => {
    expect(
      explosionTargets({ x: 0, y: 0 }, 100, [
        { id: 1, pos: { x: 90, y: 0 }, radius: 16 },
        { id: 2, pos: { x: 115, y: 0 }, radius: 16 },
        { id: 3, pos: { x: 130, y: 0 }, radius: 16 },
      ]),
    ).toEqual([1, 2]);
  });

  it('keeps input order', () => {
    expect(
      explosionTargets({ x: 0, y: 0 }, 100, [
        { id: 7, pos: { x: 50, y: 0 }, radius: 10 },
        { id: 3, pos: { x: 0, y: 10 }, radius: 10 },
      ]),
    ).toEqual([7, 3]);
  });
});

describe('isBlockedByShield', () => {
  it('blocks inside the front arc and not outside it', () => {
    expect(isBlockedByShield({ x: 1, y: 0 }, { x: -1, y: 0 }, 120)).toBe(true);
    expect(isBlockedByShield({ x: 1, y: 0 }, { x: 1, y: 0 }, 120)).toBe(false);
    expect(isBlockedByShield({ x: 1, y: 0 }, { x: -1, y: -1 }, 120)).toBe(true);
    expect(isBlockedByShield({ x: 1, y: 0 }, { x: 0, y: -1 }, 120)).toBe(false);
  });

  it('includes the arc edge', () => {
    expect(isBlockedByShield({ x: 1, y: 0 }, { x: -1, y: -1 }, 90)).toBe(true);
  });

  it('never blocks with a zero-length facing or velocity', () => {
    expect(isBlockedByShield({ x: 0, y: 0 }, { x: -1, y: 0 }, 120)).toBe(false);
    expect(isBlockedByShield({ x: 1, y: 0 }, { x: 0, y: 0 }, 120)).toBe(false);
  });
});

describe('spreadDirections', () => {
  it('returns the normalized aim for a single bullet', () => {
    expect(spreadDirections({ x: 2, y: 0 }, 1, 0)).toEqual([{ x: 1, y: 0 }]);
  });

  it('fans 3 bullets over 30 degrees symmetrically around the aim', () => {
    const dirs = spreadDirections({ x: 1, y: 0 }, 3, 30);
    expect(dirs).toHaveLength(3);
    expect(dirs[0].y).toBeCloseTo(-0.2588, 3);
    expect(dirs[1].y).toBeCloseTo(0, 3);
    expect(dirs[2].y).toBeCloseTo(0.2588, 3);
    expect(dirs[0].x).toBeCloseTo(0.9659, 3);
    expect(dirs[1].x).toBeCloseTo(1, 3);
    expect(dirs[2].x).toBeCloseTo(0.9659, 3);
  });

  it('returns no directions for a zero-length aim', () => {
    expect(spreadDirections({ x: 0, y: 0 }, 3, 30)).toEqual([]);
  });
});

describe('inMeleeArc', () => {
  const from = { x: 0, y: 0 };
  const aim = { x: 1, y: 0 };

  it('hits within range + target radius and inside the arc', () => {
    expect(inMeleeArc(from, aim, { x: 50, y: 0 }, 16, 40, 120)).toBe(true);
    expect(inMeleeArc(from, aim, { x: 0, y: 50 }, 16, 40, 120)).toBe(false);
    expect(inMeleeArc(from, aim, { x: 70, y: 0 }, 16, 40, 120)).toBe(false);
  });

  it('includes the arc edge', () => {
    expect(inMeleeArc(from, aim, { x: 30, y: 30 }, 16, 40, 90)).toBe(true);
  });

  it('never hits with a zero-length aim', () => {
    expect(inMeleeArc(from, { x: 0, y: 0 }, { x: 20, y: 0 }, 16, 40, 120)).toBe(false);
  });
});

describe('applyDamage', () => {
  it('subtracts damage and never goes below 0', () => {
    expect(applyDamage(60, 10)).toBe(50);
    expect(applyDamage(5, 10)).toBe(0);
  });

  it('lets lethal damage kill an elite', () => {
    expect(applyDamage(eliteHost(HOSTS.guard).maxHp, 1000)).toBe(0);
  });
});

describe('eliteHost', () => {
  it('raises max HP by half, rounded, and leaves the rest', () => {
    expect(eliteHost(HOSTS.guard)).toEqual({ ...HOSTS.guard, maxHp: 90 });
    expect(eliteHost(HOSTS.heavy).maxHp).toBe(240);
    expect(eliteHost(HOSTS.bomber).maxHp).toBe(68);
  });

  it('does not change the shared definition', () => {
    eliteHost(HOSTS.guard);
    expect(HOSTS.guard.maxHp).toBe(60);
  });
});

describe('attackDamage', () => {
  it('adds a fifth for an elite attacker only', () => {
    expect(attackDamage(10, false)).toBe(10);
    expect(attackDamage(10, true)).toBeCloseTo(12);
    expect(attackDamage(25, true)).toBeCloseTo(30);
  });
});
