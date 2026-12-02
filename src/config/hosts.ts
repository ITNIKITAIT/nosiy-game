import type { HostDef, HostTypeId } from '../logic/types';
import { CHIEF_ATTACKS } from './bosses';

export const HOSTS: Record<HostTypeId, HostDef> = {
  parasite: {
    id: 'parasite', name: 'Паразит', maxHp: 1, speed: 260, radius: 10, color: 0x7cfc00,
    decayPerSec: 0, boss: false, attack: { kind: 'none' },
    ability: { kind: 'dash', speedMul: 3, duration: 0.15, cooldown: 1.2 }, preferredRange: 0,
  },
  guard: {
    id: 'guard', name: 'Охоронець', maxHp: 60, speed: 140, radius: 16, color: 0x4a90e2,
    decayPerSec: 6, boss: false,
    attack: { kind: 'shoot', damage: 10, cooldown: 0.4, projectileSpeed: 420, count: 1, spreadDeg: 0 },
    ability: { kind: 'none' }, preferredRange: 220,
  },
  shield: {
    id: 'shield', name: 'Щитоносець', maxHp: 100, speed: 110, radius: 18, color: 0x9b9b9b,
    decayPerSec: 8, boss: false,
    attack: { kind: 'melee', damage: 25, cooldown: 0.8, range: 50 },
    ability: { kind: 'shield', arcDeg: 120, turnDegPerSec: 90 }, preferredRange: 40,
  },
  runner: {
    id: 'runner', name: 'Бігун', maxHp: 40, speed: 220, radius: 14, color: 0xf5a623,
    decayPerSec: 5, boss: false,
    attack: { kind: 'melee', damage: 12, cooldown: 0.35, range: 40 },
    ability: { kind: 'dash', speedMul: 3, duration: 0.15, cooldown: 1.5 }, preferredRange: 30,
  },
  chief: {
    id: 'chief', name: 'Начальник охорони', maxHp: 300, speed: 120, radius: 28, color: 0xd0021b,
    decayPerSec: 10, boss: true,
    attack: CHIEF_ATTACKS[1],
    ability: { kind: 'none' }, preferredRange: 260,
  },
  bomber: {
    id: 'bomber', name: 'Підривник', maxHp: 45, speed: 120, radius: 16, color: 0x8b5a2b,
    decayPerSec: 7, boss: false,
    attack: { kind: 'grenade', damage: 30, radius: 70, cooldown: 1.8, range: 300, fuse: 0.8 },
    ability: { kind: 'none' }, preferredRange: 250,
    exitBlast: { damage: 40, radius: 90 },
  },
  heavy: {
    id: 'heavy', name: 'Важкий', maxHp: 160, speed: 80, radius: 22, color: 0x6b4e9b,
    decayPerSec: 6, boss: false,
    attack: { kind: 'slam', damage: 30, radius: 70, cooldown: 1.2, knockback: 200 },
    ability: { kind: 'none' }, preferredRange: 50,
  },
  medic: {
    id: 'medic', name: 'Медик', maxHp: 50, speed: 130, radius: 15, color: 0x50e3c2,
    decayPerSec: 5, boss: false,
    attack: { kind: 'shoot', damage: 6, cooldown: 0.6, projectileSpeed: 400, count: 1, spreadDeg: 0 },
    ability: { kind: 'heal', selfFraction: 0.3, cooldown: 8, auraRate: 8, auraRadius: 120 }, preferredRange: 260,
  },
  warden: {
    id: 'warden', name: 'Бронегвардієць', maxHp: 500, speed: 70, radius: 30, color: 0x8a7a3a,
    decayPerSec: 12, boss: true,
    attack: { kind: 'slam', damage: 25, radius: 110, cooldown: 1.6, knockback: 260 },
    ability: { kind: 'none' }, preferredRange: 60,
  },
  director: {
    id: 'director', name: 'Директор лабораторії', maxHp: 700, speed: 90, radius: 32, color: 0x3a6ad0,
    decayPerSec: 14, boss: true,
    attack: { kind: 'shoot', damage: 10, cooldown: 1.0, projectileSpeed: 380, count: 3, spreadDeg: 30 },
    ability: { kind: 'none' }, preferredRange: 280,
  },
  drone: {
    id: 'drone', name: 'Дрон', maxHp: 20, speed: 170, radius: 10, color: 0x9aa4b0,
    decayPerSec: 8, boss: false,
    attack: { kind: 'melee', damage: 8, cooldown: 0.6, range: 24 },
    ability: { kind: 'none' }, preferredRange: 10,
  },
};
