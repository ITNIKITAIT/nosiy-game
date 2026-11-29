import { describe, expect, it, test } from 'vitest';
import { MELEE_ARC_DEG, RANGE_TOLERANCE } from '../../src/config/balance';
import { HOSTS } from '../../src/config/hosts';
import { decideIntent, IDLE_INTENT } from '../../src/logic/behavior';
import { inMeleeArc } from '../../src/logic/combat';
import type { HostDef, Intent, Vec2 } from '../../src/logic/types';

const origin: Vec2 = { x: 0, y: 0 };

function decide(def: HostDef, target: Vec2 | null, stunned = false): Intent {
  const intent = decideIntent({ pos: origin, def, stunned }, target);
  expect(intent.leap).toBe(false);
  expect(intent.eject).toBe(false);
  return intent;
}

describe('decideIntent: guard', () => {
  it('stays idle without a target', () => {
    const intent = decide(HOSTS.guard, null);
    expect(intent).toEqual(IDLE_INTENT);
    expect(intent.attack).toBe(false);
  });

  it('stays idle when stunned', () => {
    const intent = decide(HOSTS.guard, { x: 300, y: 0 }, true);
    expect(intent).toEqual(IDLE_INTENT);
    expect(intent.attack).toBe(false);
  });

  it('returns a fresh object, not the shared idle intent', () => {
    const intent = decide(HOSTS.guard, null);
    expect(intent).not.toBe(IDLE_INTENT);
    expect(intent.move).not.toBe(IDLE_INTENT.move);
  });

  it('approaches a target out of shooting range without attacking', () => {
    const intent = decide(HOSTS.guard, { x: 500, y: 0 });
    expect(intent.move.x).toBeCloseTo(1);
    expect(intent.move.y).toBeCloseTo(0);
    expect(intent.attack).toBe(false);
  });

  it('approaches and shoots a target within shooting range', () => {
    const intent = decide(HOSTS.guard, { x: 300, y: 0 });
    expect(intent.move.x).toBeCloseTo(1);
    expect(intent.attack).toBe(true);
  });

  it('backs away from a target that is too close', () => {
    const intent = decide(HOSTS.guard, { x: 150, y: 0 });
    expect(intent.move.x).toBeCloseTo(-1);
    expect(intent.move.y).toBeCloseTo(0);
    expect(intent.attack).toBe(true);
  });

  it('holds position at the preferred range and aims at the target', () => {
    const intent = decide(HOSTS.guard, { x: 220, y: 0 });
    expect(intent.move).toEqual({ x: 0, y: 0 });
    expect(intent.attack).toBe(true);
    expect(intent.aim?.x).toBeCloseTo(1);
    expect(intent.aim?.y).toBeCloseTo(0);
  });

  it('has no direction for a target at its own position but still attacks', () => {
    const intent = decide(HOSTS.guard, { x: 0, y: 0 });
    expect(intent.move).toEqual({ x: 0, y: 0 });
    expect(Number.isNaN(intent.move.x)).toBe(false);
    expect(intent.aim).toBeNull();
    expect(intent.attack).toBe(true);
  });
});

describe('decideIntent: runner', () => {
  it('strikes a target within melee reach', () => {
    const intent = decide(HOSTS.runner, { x: 40, y: 0 });
    expect(intent.attack).toBe(true);
  });

  it('dashes towards a target at mid range', () => {
    const intent = decide(HOSTS.runner, { x: 150, y: 0 });
    expect(intent.ability).toBe(true);
    expect(intent.move.x).toBeCloseTo(1);
  });

  it('does not dash at a far target', () => {
    const intent = decide(HOSTS.runner, { x: 300, y: 0 });
    expect(intent.ability).toBe(false);
  });
});

describe('decideIntent: drone', () => {
  it('closes on a still parasite until it can strike it', () => {
    const drone = HOSTS.drone;
    const parasite = { x: 100, y: 0 };
    let pos = { x: 0, y: 0 };
    let intent = decideIntent({ pos, def: drone, stunned: false }, parasite);
    for (let frame = 0; frame < 120 && (intent.move.x !== 0 || intent.move.y !== 0); frame++) {
      pos = { x: pos.x + (intent.move.x * drone.speed) / 60, y: pos.y + (intent.move.y * drone.speed) / 60 };
      intent = decideIntent({ pos, def: drone, stunned: false }, parasite);
    }
    expect(intent.move).toEqual({ x: 0, y: 0 });
    expect(intent.attack).toBe(true);
    if (drone.attack.kind !== 'melee') throw new Error('the drone strikes in melee');
    expect(inMeleeArc(pos, intent.aim!, parasite, HOSTS.parasite.radius, drone.attack.range, MELEE_ARC_DEG)).toBe(true);
  });

  it('every melee host stops where its strike still reaches the parasite', () => {
    for (const def of Object.values(HOSTS)) {
      if (def.attack.kind !== 'melee') continue;
      expect(def.preferredRange + RANGE_TOLERANCE, def.id).toBeLessThanOrEqual(def.attack.range + HOSTS.parasite.radius);
    }
  });
});

describe('нові тіла: числа з плану', () => {
  test('Підривник', () => {
    expect(HOSTS.bomber).toMatchObject({
      id: 'bomber', name: 'Підривник', maxHp: 45, speed: 120, radius: 16, color: 0x8b5a2b,
      decayPerSec: 7, boss: false, preferredRange: 250, ability: { kind: 'none' },
      attack: { kind: 'grenade', damage: 30, radius: 70, cooldown: 1.8, range: 300, fuse: 0.8 },
      exitBlast: { damage: 40, radius: 90 },
    });
  });

  test('Важкий', () => {
    expect(HOSTS.heavy).toMatchObject({
      id: 'heavy', name: 'Важкий', maxHp: 160, speed: 80, radius: 22, color: 0x6b4e9b,
      decayPerSec: 6, boss: false, preferredRange: 50, ability: { kind: 'none' },
      attack: { kind: 'slam', damage: 30, radius: 70, cooldown: 1.2, knockback: 200 },
    });
    expect(HOSTS.heavy.exitBlast).toBeUndefined();
  });

  test('Медик', () => {
    expect(HOSTS.medic).toMatchObject({
      id: 'medic', name: 'Медик', maxHp: 50, speed: 130, radius: 15, color: 0x50e3c2,
      decayPerSec: 5, boss: false, preferredRange: 260,
      attack: { kind: 'shoot', damage: 6, cooldown: 0.6, projectileSpeed: 400, count: 1, spreadDeg: 0 },
      ability: { kind: 'heal', selfFraction: 0.3, cooldown: 8, auraRate: 8, auraRadius: 120 },
    });
  });
});

describe('decideIntent: bomber', () => {
  it('approaches a target beyond grenade range without attacking', () => {
    const intent = decide(HOSTS.bomber, { x: 350, y: 0 });
    expect(intent.move.x).toBeCloseTo(1);
    expect(intent.attack).toBe(false);
  });

  it('throws at a target within grenade range', () => {
    const intent = decide(HOSTS.bomber, { x: 300, y: 0 });
    expect(intent.attack).toBe(true);
    expect(intent.aim?.x).toBeCloseTo(1);
  });

  it('holds position at the preferred range', () => {
    const intent = decide(HOSTS.bomber, { x: 250, y: 0 });
    expect(intent.move).toEqual({ x: 0, y: 0 });
    expect(intent.attack).toBe(true);
  });

  it('backs away from a target that is too close, like a shooter', () => {
    const intent = decide(HOSTS.bomber, { x: 100, y: 0 });
    expect(intent.move.x).toBeCloseTo(-1);
    expect(intent.attack).toBe(true);
  });
});

describe('decideIntent: heavy', () => {
  it('approaches a target outside slam radius without attacking', () => {
    const intent = decide(HOSTS.heavy, { x: 120, y: 0 });
    expect(intent.move.x).toBeCloseTo(1);
    expect(intent.attack).toBe(false);
  });

  it('slams a target within slam radius', () => {
    expect(decide(HOSTS.heavy, { x: 70, y: 0 }).attack).toBe(true);
    expect(decide(HOSTS.heavy, { x: 71, y: 0 }).attack).toBe(false);
  });

  it('does not back away from a close target', () => {
    const intent = decide(HOSTS.heavy, { x: 10, y: 0 });
    expect(intent.move).toEqual({ x: 0, y: 0 });
    expect(intent.attack).toBe(true);
  });
});

describe('decideIntent: medic', () => {
  it('shoots like a guard and never uses its heal as an enemy', () => {
    const near = decide(HOSTS.medic, { x: 100, y: 0 });
    expect(near.move.x).toBeCloseTo(-1);
    expect(near.attack).toBe(true);
    expect(near.ability).toBe(false);
    expect(decide(HOSTS.medic, { x: 150, y: 0 }).ability).toBe(false);
  });
});
