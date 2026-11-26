import { DIRECTOR } from '../config/bosses';
import type { Vec2 } from './types';

export type DirectorPhase = 0 | 1 | 2 | 3;

export function directorPhase(moduleHp: readonly number[]): DirectorPhase {
  return Math.min(3, moduleHp.filter((hp) => hp <= 0).length) as DirectorPhase;
}

export function ringDirections(count: number, startDeg = 0): Vec2[] {
  const dirs: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const rad = ((startDeg + (i * 360) / count) * Math.PI) / 180;
    dirs.push({ x: Math.cos(rad), y: Math.sin(rad) });
  }
  return dirs;
}

export function modulePositions(center: Vec2, timeMs: number, modules = DIRECTOR.modules): Vec2[] {
  const { count, orbit, degPerSec } = modules;
  const turnDeg = (degPerSec * timeMs) / 1000;
  return ringDirections(count, turnDeg).map((d) => ({ x: center.x + d.x * orbit, y: center.y + d.y * orbit }));
}

export function dronesToSpawn(alive: number, drones = DIRECTOR.drones): number {
  return Math.max(0, Math.min(drones.count, drones.max - alive));
}
