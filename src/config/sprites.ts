import Phaser from 'phaser';
import type { HostTypeId, MutationId } from '../logic/types';
import { ALL_MUTATIONS } from './mutations';

export type Dir = 'down' | 'up' | 'left' | 'right';
type ByDir<T> = Record<Dir, T>;

export const PLAYER_COLOR = 0xb6ff5a;
export const ENEMY_SHOT_COLOR = 0xff7a3d;

// Every depth must stay under TITLE_DEPTH (10) in GameScene.
export const DEPTH = {
  gore: 0.02,
  shadow: 0.05,
  ring: 0.06,
  body: 0.1,
  bodyPerPx: 1e-5,
  arc: 0.5,
  effect: 1,
} as const;

export const SHOT_HEIGHT = 18;

// Must match the shadow oval's centre row in its 16 px frame; the feet stand on it.
const SHADOW_ROW = 13.5;
const FEET_ROWS = 16 - SHADOW_ROW;

export const SHADOW = { key: 'shadow', originY: SHADOW_ROW / 16 };
export const BULLET = { key: 'bullet', size: 8, scale: 3 };
export const GRENADE = { key: 'grenade', scale: 3, shadowScale: 2 };
export const EXPLOSION = { key: 'explosion', anim: 'explosion', size: 40 };
export const GORE = { key: 'gore', scale: 3, stains: [0, 1, 2, 3], pieces: [4, 5, 6, 7] };
export const MODULE = { key: 'director-module', anim: 'director-module', scale: 3, originY: 9 / 16 };
export const MUZZLE = { key: 'muzzle', scale: 3 };
export const SPARK = { key: 'spark', size: 3 };
// The sheet has one frame per mutation, in the order of ALL_MUTATIONS.
export const MUTATION_ICONS = { key: 'mutation-icons', size: 16 };
export const mutationIconFrame = (id: MutationId): number => ALL_MUTATIONS.indexOf(id);

export interface BodyArt {
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  scale: number;
  shadowScale: number;
  walk: ByDir<number[]>;
  idle: ByDir<number[]>;
  stun: ByDir<number[]> | null;
  attack: ByDir<number> | null;
  walkFps: number;
  idleFps: number;
  faceRightOnly: boolean;
  lift: number;
  wobble: boolean;
  death: 'gore' | 'explode';
}

const run = (from: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + i);
const same = <T>(value: T): ByDir<T> => ({ down: value, up: value, left: value, right: value });

function human(sheet: string, scale: number): BodyArt {
  return {
    sheet, frameWidth: 16, frameHeight: 16, scale, shadowScale: scale,
    walk: { down: run(0, 4), up: run(4, 4), left: run(8, 4), right: run(12, 4) },
    idle: { down: [0], up: [4], left: [8], right: [12] },
    stun: { down: run(16, 3), up: run(20, 3), left: run(24, 3), right: run(28, 3) },
    attack: null, walkFps: 9, idleFps: 1, faceRightOnly: false, lift: 0, wobble: false, death: 'gore',
  };
}

function robot(sheet: string): BodyArt {
  return {
    sheet, frameWidth: 16, frameHeight: 16, scale: 6, shadowScale: 6,
    walk: same([0, 1]), idle: same([0, 1]), stun: null, attack: null,
    walkFps: 4, idleFps: 3, faceRightOnly: false, lift: 0, wobble: false, death: 'explode',
  };
}

export const BODY_ART: Record<HostTypeId, BodyArt> = {
  parasite: {
    sheet: 'parasite', frameWidth: 16, frameHeight: 16, scale: 3, shadowScale: 3,
    walk: same(run(0, 4)), idle: same(run(0, 4)), stun: null, attack: null,
    walkFps: 8, idleFps: 8, faceRightOnly: true, lift: 0, wobble: true, death: 'gore',
  },
  guard: human('guard', 3),
  runner: human('runner', 3),
  bomber: human('bomber', 3),
  medic: human('medic', 3),
  chief: human('chief', 6),
  shield: {
    sheet: 'shield', frameWidth: 16, frameHeight: 16, scale: 3, shadowScale: 3,
    walk: { down: run(0, 4), up: run(4, 4), left: run(8, 4), right: run(12, 4) },
    idle: { down: [0], up: [4], left: [8], right: [12] },
    stun: null, attack: { down: 16, up: 17, left: 18, right: 19 },
    walkFps: 8, idleFps: 1, faceRightOnly: false, lift: 0, wobble: false, death: 'explode',
  },
  heavy: {
    sheet: 'heavy', frameWidth: 32, frameHeight: 36, scale: 3, shadowScale: 6,
    walk: same(run(4, 4)), idle: same(run(0, 4)), stun: null, attack: null,
    walkFps: 8, idleFps: 6, faceRightOnly: true, lift: 0, wobble: false, death: 'gore',
  },
  drone: {
    sheet: 'drone', frameWidth: 16, frameHeight: 16, scale: 3, shadowScale: 3,
    walk: { down: run(0, 4), up: run(4, 4), left: run(8, 4), right: run(12, 4) },
    idle: { down: run(0, 4), up: run(4, 4), left: run(8, 4), right: run(12, 4) },
    stun: null, attack: null, walkFps: 8, idleFps: 8, faceRightOnly: false, lift: 15, wobble: false, death: 'explode',
  },
  warden: robot('warden'),
  director: robot('director'),
};

export function bodyOriginY(art: BodyArt): number {
  return (art.frameHeight - FEET_ROWS) / art.frameHeight;
}

export interface ArtAnims {
  walk: ByDir<string>;
  idle: ByDir<string>;
  stun: ByDir<string> | null;
}

function keysFor(sheet: string, name: string): ByDir<string> {
  return { down: `${sheet}-${name}-down`, up: `${sheet}-${name}-up`, left: `${sheet}-${name}-left`, right: `${sheet}-${name}-right` };
}

export const ART_ANIMS = Object.fromEntries(
  Object.values(BODY_ART).map((art) => [art.sheet, {
    walk: keysFor(art.sheet, 'walk'),
    idle: keysFor(art.sheet, 'idle'),
    stun: art.stun && keysFor(art.sheet, 'stun'),
  }]),
) as Record<string, ArtAnims>;

const SHEETS: { key: string; frameWidth: number; frameHeight: number }[] = [
  ...Object.values(BODY_ART).map(({ sheet, frameWidth, frameHeight }) => ({ key: sheet, frameWidth, frameHeight })),
  { key: EXPLOSION.key, frameWidth: EXPLOSION.size, frameHeight: EXPLOSION.size },
  { key: GORE.key, frameWidth: 16, frameHeight: 16 },
  { key: MODULE.key, frameWidth: 16, frameHeight: 16 },
  { key: MUTATION_ICONS.key, frameWidth: MUTATION_ICONS.size, frameHeight: MUTATION_ICONS.size },
];
const IMAGES = [SHADOW.key, BULLET.key, GRENADE.key];

export function loadArt(load: Phaser.Loader.LoaderPlugin): void {
  for (const { key, frameWidth, frameHeight } of SHEETS) {
    load.spritesheet(key, `assets/sprites/${key}.png`, { frameWidth, frameHeight });
  }
  for (const key of IMAGES) load.image(key, `assets/sprites/${key}.png`);
}

const DIRS: Dir[] = ['down', 'up', 'left', 'right'];
const STUN_FPS = 6;

// Call only once loadArt has loaded the sheets.
export function createArt(scene: Phaser.Scene): void {
  const { anims } = scene;
  const add = (key: string, sheet: string, frames: number[], frameRate: number, repeat = -1) => {
    anims.create({ key, frames: anims.generateFrameNumbers(sheet, { frames }), frameRate, repeat });
  };
  for (const art of Object.values(BODY_ART)) {
    const keys = ART_ANIMS[art.sheet];
    for (const dir of DIRS) {
      add(keys.walk[dir], art.sheet, art.walk[dir], art.walkFps);
      add(keys.idle[dir], art.sheet, art.idle[dir], art.idleFps);
      if (art.stun && keys.stun) add(keys.stun[dir], art.sheet, art.stun[dir], STUN_FPS);
    }
  }
  add(EXPLOSION.anim, EXPLOSION.key, run(0, 9), 15, 0);
  add(MODULE.anim, MODULE.key, [0, 1], 3);

  const g = scene.make.graphics({}, false);
  g.fillStyle(0xd9a21b).fillRect(2, 0, 1, 5).fillRect(0, 2, 5, 1);
  g.fillStyle(0xffffff).fillRect(1, 1, 3, 3);
  g.generateTexture(MUZZLE.key, 5, 5);
  g.clear().fillStyle(0xffffff).fillRect(0, 0, SPARK.size, SPARK.size);
  g.generateTexture(SPARK.key, SPARK.size, SPARK.size);
  g.destroy();
}
