import { DASH_MAX_DISTANCE, DASH_MIN_DISTANCE, RANGE_TOLERANCE, SHOOT_RANGE } from '../config/balance';
import type { HostDef, Intent, Vec2 } from './types';

export const IDLE_INTENT: Intent = Object.freeze({
  move: Object.freeze({ x: 0, y: 0 }),
  aim: null,
  attack: false,
  attack2: false,
  ability: false,
  leap: false,
  eject: false,
});

function idle(): Intent {
  return { ...IDLE_INTENT, move: { ...IDLE_INTENT.move } };
}

function canAttack(def: HostDef, distance: number): boolean {
  switch (def.attack.kind) {
    case 'shoot':
      return distance <= SHOOT_RANGE;
    case 'melee':
      return distance <= def.attack.range + def.radius;
    case 'grenade':
      return distance <= def.attack.range;
    case 'slam':
      return distance <= def.attack.radius;
    case 'none':
      return false;
  }
}

function keepsDistance(def: HostDef): boolean {
  return def.attack.kind === 'shoot' || def.attack.kind === 'grenade';
}

export function decideIntent(self: { pos: Vec2; def: HostDef; stunned: boolean }, target: Vec2 | null): Intent {
  if (target === null || self.stunned) return idle();

  const { def } = self;
  const dx = target.x - self.pos.x;
  const dy = target.y - self.pos.y;
  const distance = Math.hypot(dx, dy);
  const dir: Vec2 | null = distance > 0 ? { x: dx / distance, y: dy / distance } : null;

  let move: Vec2 = { x: 0, y: 0 };
  if (dir !== null) {
    if (distance > def.preferredRange + RANGE_TOLERANCE) {
      move = dir;
    } else if (distance < def.preferredRange - RANGE_TOLERANCE && keepsDistance(def)) {
      move = { x: -dir.x, y: -dir.y };
    }
  }

  return {
    move,
    aim: dir === null ? null : { ...dir },
    attack: canAttack(def, distance),
    attack2: false,
    ability: def.ability.kind === 'dash' && distance > DASH_MIN_DISTANCE && distance < DASH_MAX_DISTANCE,
    leap: false,
    eject: false,
  };
}
