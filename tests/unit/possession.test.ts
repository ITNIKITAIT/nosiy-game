import { describe, expect, it } from 'vitest';
import { ELITE_POSSESS_AT } from '../../src/config/balance';
import {
  canPossess, decayHp, hpAfterExit, hpOnPossess, pickLeapTarget, possessThreshold,
} from '../../src/logic/possession';

describe('possessThreshold', () => {
  it('takes a regular body at any HP', () => {
    expect(possessThreshold(false, false)).toBe(1);
    expect(possessThreshold(false, true)).toBe(1);
  });

  it('takes an elite at the elite threshold on a leap out of a body', () => {
    expect(ELITE_POSSESS_AT).toBe(0.5);
    expect(possessThreshold(true, false)).toBe(0.5);
  });

  it('lets the bare parasite take an elite at any HP', () => {
    expect(possessThreshold(true, true)).toBe(1);
  });
});

describe('canPossess', () => {
  it('allows any regular enemy and no player body', () => {
    expect(canPossess({ faction: 'enemy', hp: 60, maxHp: 60 }, possessThreshold(false, false))).toBe(true);
    expect(canPossess({ faction: 'player', hp: 60, maxHp: 60 }, possessThreshold(false, false))).toBe(false);
  });

  it('allows an elite from a body only at or below half its HP', () => {
    const threshold = possessThreshold(true, false);
    expect(canPossess({ faction: 'enemy', hp: 46, maxHp: 90 }, threshold)).toBe(false);
    expect(canPossess({ faction: 'enemy', hp: 45, maxHp: 90 }, threshold)).toBe(true);
    expect(canPossess({ faction: 'enemy', hp: 36, maxHp: 90 }, threshold)).toBe(true);
  });
});

describe('pickLeapTarget', () => {
  const from = { x: 0, y: 0 };
  const a = { id: 1, pos: { x: 100, y: 0 }, possessable: true };
  const b = { id: 2, pos: { x: 0, y: 150 }, possessable: true };
  const c = { id: 3, pos: { x: 50, y: 50 }, possessable: false };
  const d = { id: 4, pos: { x: 300, y: 0 }, possessable: true };

  it('picks the possessable candidate in range closest to the cursor', () => {
    expect(pickLeapTarget(from, { x: 0, y: 200 }, [a, b, c, d], 160)).toBe(2);
    expect(pickLeapTarget(from, { x: 200, y: 0 }, [a, b, c, d], 160)).toBe(1);
  });

  it('skips a non-possessable candidate even when it is closest to the cursor', () => {
    expect(pickLeapTarget(from, { x: 50, y: 50 }, [c, a], 160)).toBe(1);
  });

  it('returns null when nothing is in range', () => {
    expect(pickLeapTarget(from, { x: 300, y: 0 }, [d], 160)).toBeNull();
  });
});

describe('decayHp', () => {
  it('drains hp by rate, multiplier and time, never below 0', () => {
    expect(decayHp(60, 6, 1, 0.5)).toBe(57);
    expect(decayHp(60, 6, 0.75, 1)).toBe(55.5);
    expect(decayHp(1, 6, 1, 1)).toBe(0);
  });
});

describe('hpOnPossess', () => {
  it('heals by a fraction of max hp, capped at max hp', () => {
    expect(hpOnPossess(30, 60, 0)).toBe(30);
    expect(hpOnPossess(30, 60, 0.3)).toBe(48);
    expect(hpOnPossess(55, 60, 0.3)).toBe(60);
  });
});

describe('hpAfterExit', () => {
  it('takes a fraction of max hp, never below 0', () => {
    expect(hpAfterExit(40, 40, 0.35)).toBe(26);
    expect(hpAfterExit(60, 60, 0.35)).toBe(39);
    expect(hpAfterExit(10, 40, 0.35)).toBe(0);
  });

  it('has no floor for a boss', () => {
    expect(hpAfterExit(100, 300, 0.35)).toBe(0);
  });
});
