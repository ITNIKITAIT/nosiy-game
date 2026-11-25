import { ELITE_DAMAGE_MUL, ELITE_HP_MUL } from '../config/balance';
import type { HostDef, Vec2 } from './types';

const ANGLE_EPS_DEG = 1e-9;

function length(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

function angleBetweenDeg(a: Vec2, b: Vec2): number {
  const cos = (a.x * b.x + a.y * b.y) / (length(a) * length(b));
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

export function explosionTargets(
  center: Vec2,
  radius: number,
  targets: { id: number; pos: Vec2; radius: number }[],
): number[] {
  return targets
    .filter((t) => Math.hypot(t.pos.x - center.x, t.pos.y - center.y) <= radius + t.radius)
    .map((t) => t.id);
}

export function isBlockedByShield(facing: Vec2, projectileVelocity: Vec2, arcDeg: number): boolean {
  if (length(facing) === 0 || length(projectileVelocity) === 0) return false;
  const incoming = { x: -projectileVelocity.x, y: -projectileVelocity.y };
  return angleBetweenDeg(facing, incoming) <= arcDeg / 2 + ANGLE_EPS_DEG;
}

export function spreadDirections(aim: Vec2, count: number, spreadDeg: number): Vec2[] {
  const len = length(aim);
  if (len === 0) return [];
  const ux = aim.x / len;
  const uy = aim.y / len;
  const dirs: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const offsetDeg = count === 1 ? 0 : -spreadDeg / 2 + (i * spreadDeg) / (count - 1);
    const rad = (offsetDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    dirs.push({ x: ux * cos - uy * sin, y: ux * sin + uy * cos });
  }
  return dirs;
}

export function inMeleeArc(
  from: Vec2,
  aim: Vec2,
  target: Vec2,
  targetRadius: number,
  range: number,
  arcDeg: number,
): boolean {
  if (length(aim) === 0) return false;
  const toTarget = { x: target.x - from.x, y: target.y - from.y };
  const dist = length(toTarget);
  if (dist > range + targetRadius) return false;
  if (dist === 0) return true;
  return angleBetweenDeg(aim, toTarget) <= arcDeg / 2 + ANGLE_EPS_DEG;
}

export function applyDamage(hp: number, amount: number): number {
  return Math.max(0, hp - amount);
}

export function eliteHost(def: HostDef): HostDef {
  return { ...def, maxHp: Math.round(def.maxHp * ELITE_HP_MUL) };
}

export function attackDamage(damage: number, elite: boolean): number {
  return elite ? damage * ELITE_DAMAGE_MUL : damage;
}
