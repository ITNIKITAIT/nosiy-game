import type Phaser from 'phaser';
import { MUTATIONS } from './config/mutations';
import type { Body } from './entities/Body';
import { BossController } from './entities/controllers';
import { DirectorController } from './entities/DirectorController';
import { frontArc, WardenController, type FrontArc } from './entities/WardenController';
import type { DirectorPhase } from './logic/director';
import { chiefPhase } from './logic/boss';
import type { SaveData } from './logic/meta';
import { createRun, currentRoom, runBiomass, runUpgrades, type TutorialStep } from './logic/run';
import type { AttackDef, BossPhase, HostTypeId, MutationId, Rarity, RoomId, RunState } from './logic/types';
import { getSave, updateSave } from './storage';
import type { GameScene } from './scenes/GameScene';
import type { HudScene } from './scenes/HudScene';
import type { MutationScene } from './scenes/MutationScene';
import type { ResultScene } from './scenes/ResultScene';
import { recentAudio } from './systems/Audio';
import { isPossessable } from './systems/PossessionSystem';
import type { BossBarView } from './ui/BossBar';
import type { MutationCardView, MutationTipView } from './ui/MutationStrip';

export interface DebugState {
  scene: 'Boot' | 'Menu' | 'Incubator' | 'Settings' | 'Credits' | 'Game' | 'Pause' | 'Mutation' | 'Result';
  run: { roomId: RoomId; roomIndex: number; mutations: MutationId[] } | null;
  runStats: { kills: number; possessions: number; biomass: number } | null;
  tutorialStep: TutorialStep | null;
  rerolls: number;
  floor: number | null;
  floorTitle: string | null;
  avatar: (BodyState & { invulnerableFor: number; abilityReadyIn: number; speed: number }) | null;
  enemies: BodyState[];
  puppets: BodyState[];
  leapReadyIn: number;
  leapCooldownMs: number;
  secondSkinReady: boolean;
  thickSkinReady: boolean;
  hybrid: { attack: AttackDef['kind']; leftMs: number } | null;
  time: number;
  bulletsFired: number;
  bossPhase: BossPhase | null;
  bossTelegraphing: boolean; bossCharging: boolean;
  bossKind: HostTypeId | null;
  bossFacing: number | null;
  bossSlamWarning: boolean;
  directorModules: number[] | null;
  directorPhase: DirectorPhase | null;
  bossBar: { visible: boolean } & Partial<BossBarView>;
  doorOpen: boolean; paused: boolean; leaping: boolean;
  outcome: 'victory' | 'defeat' | null;
  offer: MutationId[];
  offerRarities: Rarity[];
  audio: string[];
  shakeCount: number;
  sparkCount: number;
  arcsDrawn: number;
}

type BodyState = {
  id: number; type: HostTypeId; hp: number; x: number; y: number; burning: boolean; elite: boolean;
  flashing: boolean; arc: FrontArc | null;
};

export interface NosiyDebug {
  getState(): DebugState;
  startRun(opts: { floor?: number; route?: RoomId[]; roomIndex?: number; mutations?: MutationId[]; meta?: boolean }): void;
  getMeta(): SaveData;
  setMeta(partial: Partial<SaveData>): void;
  advanceTime(ms: number): void;
  possess(type?: HostTypeId): void;
  leaveHost(): void;
  teleport(id: number, x: number, y: number): void;
  hitBody(id: number, damage: number): void;
  freezeEnemies(): void;
  setAvatarHp(hp: number): void;
  clearRoom(): void;
  enterDoor(): void;
  setEnemyHp(type: HostTypeId, fraction: number): void;
  spawnEnemy(type: HostTypeId, col: number, row: number, opts?: { elite?: boolean }): number | null;
  setRareChance(chance: number | null): void;
  cardStrokes(): (number | null)[];
  breakModule(): void;
  mutationCards(): { cards: MutationCardView[]; tooltip: MutationTipView | null } | null;
}

declare global {
  interface Window {
    __nosiy?: NosiyDebug;
  }
}

function currentScene(game: Phaser.Game): DebugState['scene'] {
  // Paused scenes count too: an overlay may pause the scene under it.
  const top = game.scene
    .getScenes(false)
    .filter((s) => (s.sys.isActive() || s.sys.isPaused()) && s.sys.settings.key !== 'Hud')
    .pop();
  return (top?.sys.settings.key ?? 'Boot') as DebugState['scene'];
}

function running<T extends Phaser.Scene>(game: Phaser.Game, key: string): T | null {
  const scene = game.scene.getScene(key) as T | null;
  return scene && (scene.sys.isActive() || scene.sys.isPaused()) ? scene : null;
}

function directorBrain(scene: GameScene | null): DirectorController | null {
  const director = scene?.bodies.find((b) => b.controller instanceof DirectorController);
  return (director?.controller as DirectorController | undefined) ?? null;
}

function bodyState(body: Body): BodyState {
  return {
    id: body.uid, type: body.def.id, hp: body.hp, x: body.x, y: body.y, burning: body.burning, elite: body.elite,
    flashing: body.flashing, arc: frontArc(body),
  };
}

export function installDebug(game: Phaser.Game): void {
  if (!import.meta.env.DEV) return;
  window.__nosiy = {
    getState: () => {
      const gameScene = running<GameScene>(game, 'Game');
      const run = gameScene?.run;
      const boss = gameScene?.bodies.find((b) => b.controller instanceof BossController);
      const brain = boss?.controller as BossController | undefined;
      const enemyBoss = gameScene?.bodies.find((b) => b.def.boss && b.faction === 'enemy');
      const avatar = gameScene?.avatar;
      const now = gameScene?.gameTime ?? 0;
      const hybrid = avatar?.hybrid && avatar.hybrid.until > now ? avatar.hybrid : null;
      const offer = running<MutationScene>(game, 'Mutation');
      return {
        scene: currentScene(game),
        run: run ? { roomId: currentRoom(run), roomIndex: run.roomIndex, mutations: [...run.mutations] } : null,
        runStats: run ? {
          kills: run.counters.kills, possessions: run.counters.possessions, biomass: runBiomass(run),
        } : null,
        tutorialStep: gameScene?.tutorialStep ?? null,
        rerolls: offer?.rerolls ?? run?.rerolls ?? 0,
        floor: run?.floor ?? null,
        floorTitle: gameScene?.floorTitle ?? null,
        avatar: gameScene && avatar ? {
          ...bodyState(avatar),
          invulnerableFor: Math.max(0, avatar.invulnerableUntil - gameScene.gameTime),
          abilityReadyIn: Math.max(0, avatar.abilityReadyAt - gameScene.gameTime),
          // The parasite is destroyed a frame before the defeat screen replaces the scene.
          speed: avatar.body ? Math.hypot(avatar.body.velocity.x, avatar.body.velocity.y) : 0,
        } : null,
        enemies: gameScene ? gameScene.bodies.filter((b) => b.faction === 'enemy').map(bodyState) : [],
        puppets: gameScene ? gameScene.bodies.filter((b) => b.faction === 'player' && b !== avatar).map(bodyState) : [],
        leapReadyIn: gameScene?.possession.leapReadyIn(gameScene.gameTime) ?? 0,
        leapCooldownMs: gameScene?.possession.leapCooldownMs ?? 0,
        secondSkinReady: gameScene?.possession.parasite.secondSkinReady ?? false,
        thickSkinReady: gameScene?.possession.thickSkinReady ?? false,
        hybrid: hybrid && { attack: hybrid.attack.kind, leftMs: hybrid.until - now },
        time: gameScene?.gameTime ?? 0,
        bulletsFired: gameScene?.bulletsFired ?? 0,
        bossPhase: boss ? chiefPhase(boss.hp / boss.def.maxHp) : null,
        bossTelegraphing: !!brain?.telegraphTo,
        bossCharging: brain?.charging ?? false,
        bossKind: enemyBoss?.def.id ?? null,
        bossFacing: enemyBoss ? Math.atan2(enemyBoss.facing.y, enemyBoss.facing.x) : null,
        bossSlamWarning: enemyBoss?.controller instanceof WardenController && enemyBoss.controller.warning,
        directorModules: directorBrain(gameScene)?.moduleHp ?? null,
        directorPhase: directorBrain(gameScene)?.phase ?? null,
        bossBar: { visible: false, ...running<HudScene>(game, 'Hud')?.bossBar.state },
        doorOpen: gameScene?.doorOpen ?? false,
        paused: gameScene?.sys.isPaused() ?? false,
        leaping: gameScene?.possession.leaping ?? false,
        outcome: running<ResultScene>(game, 'Result')?.outcome ?? null,
        offer: [...(offer?.offer ?? [])],
        offerRarities: (offer?.offer ?? []).map((id) => MUTATIONS[id].rarity),
        audio: recentAudio(),
        shakeCount: gameScene?.feel.shakes ?? 0,
        sparkCount: gameScene?.feel.sparkCount ?? 0,
        arcsDrawn: gameScene?.arcsDrawn ?? 0,
      };
    },
    startRun: ({ floor = 0, route, roomIndex = 0, mutations, meta = false }) => {
      const fresh = createRun(Math.random, Date.now(), floor, meta ? runUpgrades(getSave(), Math.random) : undefined);
      const run: RunState = {
        ...fresh, route: route ?? fresh.route, roomIndex, mutations: mutations ? [...mutations] : fresh.mutations,
      };
      // Stop the Hud too, so the restarted Game brings up a fresh one.
      for (const scene of game.scene.getScenes(false)) {
        if (scene.sys.isActive() || scene.sys.isPaused()) game.scene.stop(scene.sys.settings.key);
      }
      game.scene.start('Game', { run });
    },
    getMeta: () => structuredClone(getSave()),
    setMeta: (partial) => updateSave((s) => ({ ...s, ...partial })),
    advanceTime: (ms) => {
      const scene = running<GameScene>(game, 'Game');
      if (scene) scene.gameTime += ms;
    },
    possess: (type) => {
      const scene = running<GameScene>(game, 'Game');
      if (!scene) return;
      const { avatar, possession } = scene;
      if (possession.leaping) return;
      const distance = (b: Body) => Math.hypot(b.x - avatar.x, b.y - avatar.y);
      const target = scene.bodies
        .filter((b) => b.faction === 'enemy' && (!type || b.def.id === type))
        .sort((a, b) => distance(a) - distance(b))[0];
      if (!target || !isPossessable(target, !possession.host)) return;
      possession.possess(target, scene.gameTime, possession.leave(scene.gameTime, 'leap', target));
    },
    leaveHost: () => {
      const scene = running<GameScene>(game, 'Game');
      scene?.possession.leave(scene.gameTime, 'leap');
    },
    teleport: (id, x, y) => {
      running<GameScene>(game, 'Game')?.bodies.find((b) => b.uid === id)?.body.reset(x, y);
    },
    hitBody: (id, damage) => {
      const scene = running<GameScene>(game, 'Game');
      scene?.bodies.find((b) => b.uid === id)?.takeDamage(damage, scene.gameTime);
    },
    freezeEnemies: () => {
      const scene = running<GameScene>(game, 'Game');
      if (!scene) return;
      for (const body of scene.bodies) if (body.faction === 'enemy') body.stun(Infinity, scene.gameTime);
    },
    setAvatarHp: (hp) => {
      const scene = running<GameScene>(game, 'Game');
      if (scene) scene.avatar.hp = hp;
    },
    clearRoom: () => {
      const scene = running<GameScene>(game, 'Game');
      for (const body of scene?.bodies.filter((b) => b.faction === 'enemy' && !b.def.boss) ?? []) body.die();
    },
    enterDoor: () => running<GameScene>(game, 'Game')?.exitRoom(),
    cardStrokes: () => {
      const scene = running<MutationScene>(game, 'Mutation');
      const cards = (scene?.children.list ?? [])
        .filter((o): o is Phaser.GameObjects.Rectangle => o.type === 'Rectangle');
      return cards.sort((a, b) => a.x - b.x).map((card) => (card.isStroked && card.lineWidth > 0 && card.strokeAlpha > 0 ? card.strokeColor : null));
    },
    breakModule: () => directorBrain(running<GameScene>(game, 'Game'))?.breakNext(),
    mutationCards: () => running<HudScene>(game, 'Hud')?.mutationStrip.view ?? null,
    setRareChance: (chance) => {
      (game.scene.getScene('Mutation') as MutationScene).rareChanceOverride = chance;
    },
    setEnemyHp: (type, fraction) => {
      const scene = running<GameScene>(game, 'Game');
      if (!scene) return;
      for (const body of scene.bodies) {
        if (body.faction !== 'enemy' || body.def.id !== type) continue;
        if (body.def.boss && fraction === 0) body.takeDamage(body.hp, scene.gameTime);
        else body.hp = body.def.maxHp * fraction;
      }
    },
    spawnEnemy: (type, col, row, { elite = false } = {}) => {
      const scene = running<GameScene>(game, 'Game');
      return scene?.spawnEnemy(type, { col, row }, elite, scene.gameTime).uid ?? null;
    },
  };
}
