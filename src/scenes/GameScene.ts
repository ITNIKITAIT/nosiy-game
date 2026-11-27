import Phaser from 'phaser';
import {
  BOSS_REINFORCE_INTERVAL, BOSS_REINFORCE_TELEGRAPH, GAME_HEIGHT, GAME_WIDTH, ROOM_COLS, ROOM_ROWS, ROOM_START_GRACE,
  TILE,
} from '../config/balance';
import { FLOOR_TITLE_SEC, FLOORS } from '../config/floors';
import { bossSquad, DIRECTOR, WARDEN } from '../config/bosses';
import { HOSTS } from '../config/hosts';
import { BODY_ART, DEPTH } from '../config/sprites';
import { DISPLAY_FONT } from '../config/ui';
import { Body } from '../entities/Body';
import { DirectorController } from '../entities/DirectorController';
import { drawFrontArc, drawWarden, WardenController } from '../entities/WardenController';
import {
  BossController, EnemyController, PlayerController, type ControlIntent, type Controller, type Navigation,
} from '../entities/controllers';
import { autotile, DOOR_FRAMES, placeProps, roomSeed, SHEET_COLS, SPLICED } from '../logic/autotile';
import { IDLE_INTENT } from '../logic/behavior';
import { chiefAttack, chiefPhase } from '../logic/boss';
import { FlowFields, hasLineOfSight, type Walkable } from '../logic/pathfinding';
import { recordRun } from '../logic/meta';
import {
  addCount, advanceFloor, advanceRoom, currentRoom, isBossRoom, isLastFloor, isTutorialRoom, roomKind, roomsCleared,
  runBiomass, tutorialStep, type TutorialStep,
} from '../logic/run';
import { applyMutations } from '../logic/stats';
import { parseTiledRoom, WALL_GID, wallGrid, type TiledMap } from '../logic/tiled';
import type { Faction, GridPos, HostDef, HostTypeId, RunState, RunStats, Vec2 } from '../logic/types';
import { getSave, updateSave } from '../storage';
import { audio } from '../systems/Audio';
import { CombatSystem } from '../systems/CombatSystem';
import { Feel } from '../systems/Feel';
import { PossessionSystem } from '../systems/PossessionSystem';
import type { Outcome, ResultData } from './ResultScene';

const MARKER_COLOR = 0xff3b30;
const MARKER_WIDTH = 3;
const MARKER_BLINK_MS = 150;
const TELEGRAPH_WIDTH = 4;
const TELEGRAPH_ALPHA = 0.8;
const TITLE_DEPTH = 10;
const TUTORIAL_MOVE_PX = 96;
const HOLD_INTENT: ControlIntent = { ...IDLE_INTENT, aimAt: null };
const ART_TILE = 16;
const ART_SCALE = TILE / ART_TILE;
const DOOR_ART = DOOR_FRAMES.map((_, i) => `door-${i}`);
const DOOR_OPEN_MS = 250;
const HIT_STOP_MS = 50;

function cellCenter(at: GridPos): { x: number; y: number } {
  return { x: at.col * TILE + TILE / 2, y: at.row * TILE + TILE / 2 };
}

export class GameScene extends Phaser.Scene {
  run!: RunState;
  stats!: RunStats;
  gameTime = 0;
  private playFrom = 0;
  private hitStopMs = 0;
  private frozen = false;
  feel!: Feel;
  bodies: Body[] = [];
  possession!: PossessionSystem;
  private bodyGroup!: Phaser.Physics.Arcade.Group;
  private combat!: CombatSystem;
  private player!: PlayerController;
  private door: Phaser.Physics.Arcade.Sprite | null = null;
  private doorZone: Phaser.GameObjects.Zone | null = null;
  private ended = false;
  private reinforcements: GridPos[] = [];
  private reinforceAt: number | null = null;
  private reinforceMarkers: Phaser.GameObjects.Arc[] = [];
  private telegraphs!: Phaser.GameObjects.Graphics;
  private frontArcs!: Phaser.GameObjects.Graphics;
  arcsDrawn = 0;
  private titleText: Phaser.GameObjects.Text | null = null;
  private tutorial: Set<TutorialStep> | null = null;
  private spawnAt: Vec2 = { x: 0, y: 0 };
  private readonly target = () => this.avatar;
  private gridCols = 0;
  private gridRows = 0;
  private blocked: Uint8Array = new Uint8Array(0);
  private flow!: FlowFields;
  private readonly walkable: Walkable = (col, row) =>
    col >= 0 && row >= 0 && col < this.gridCols && row < this.gridRows && !this.blocked[row * this.gridCols + col];
  private readonly navigation: Navigation = {
    toward: (from, radius, to) => this.flow.direction(from, radius, to),
    canSee: (from, to) => hasLineOfSight(this.walkable, TILE, from, to),
    neighbours: (self) => this.bodies
      .filter((b) => b !== self && b.active && b.body.enable)
      .map((b) => ({ pos: { x: b.x, y: b.y }, radius: b.def.radius })),
  };

  constructor() {
    super('Game');
  }

  get avatar(): Body {
    return this.possession.avatar;
  }

  get bulletsFired(): number {
    return this.combat.bulletsFired;
  }

  get doorOpen(): boolean {
    return this.doorZone !== null;
  }

  get floorTitle(): string | null {
    return this.titleText?.text ?? null;
  }

  get finished(): boolean {
    return this.ended;
  }

  get tutorialStep(): TutorialStep | null {
    if (!this.tutorial) return null;
    const step = tutorialStep(this.tutorial);
    const { host, leaping } = this.possession;
    const nothingLeft = !host && !leaping && !this.bodies.some((b) => b.faction === 'enemy');
    return step !== null && step !== 'move' && nothingLeft ? 'door' : step;
  }

  init(data: { run: RunState }): void {
    // Phaser reuses the scene instance: reset room state here, not in field initializers.
    this.run = data.run;
    this.stats = applyMutations(data.run.baseStats, data.run.mutations);
    this.gameTime = 0;
    this.hitStopMs = 0;
    this.frozen = false;
    this.bodies = [];
    this.door = null;
    this.doorZone = null;
    this.ended = false;
    this.reinforceAt = null;
    this.reinforceMarkers = [];
    this.titleText = null;
    this.arcsDrawn = 0;
    this.tutorial = isTutorialRoom(data.run, getSave().tutorialDone) ? new Set() : null;
  }

  create(): void {
    const roomId = currentRoom(this.run);
    const room = parseTiledRoom(roomId, this.cache.tilemap.get(roomId).data as TiledMap);
    this.reinforcements = room.reinforcements;

    const map = this.make.tilemap({ key: roomId });
    const wallLayer = map.createLayer('walls', [])!.setVisible(false);
    wallLayer.setCollision(WALL_GID);
    const floor = FLOORS[this.run.floor];
    this.gridCols = map.width;
    this.gridRows = map.height;
    this.blocked = wallGrid(room.walls);
    const sheet = this.drawRoom(floor.tileset, this.blocked, room.door, roomSeed(roomId));
    const doors = this.physics.add.staticGroup();
    if (room.door) {
      const { x, y } = cellCenter(room.door);
      this.door = (doors.create(x, y, sheet, DOOR_ART[0]) as Phaser.Physics.Arcade.Sprite)
        .setScale(ART_SCALE).refreshBody().setBodySize(TILE, TILE);
      this.blocked[room.door.row * map.width + room.door.col] = 1;
    }
    this.flow = new FlowFields(this.walkable, this.gridCols, this.gridRows, TILE);
    const walls = [wallLayer, doors];

    this.bodyGroup = this.physics.add.group();
    this.physics.add.collider(this.bodyGroup, walls);
    this.physics.add.collider(this.bodyGroup, this.bodyGroup);
    const getTime = () => this.gameTime;
    this.feel = new Feel(this, () => this.avatar);
    this.combat = new CombatSystem(this, () => this.bodies, walls, this.bodyGroup, getTime, this.feel, () => this.stats);

    // Before physics and tweens, so their callbacks see this frame's time.
    this.events.on(Phaser.Scenes.Events.PRE_UPDATE, this.tick, this);
    // After Arcade's post-update, which moves bodies to where this frame's step put them.
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, this.drawFrontArcs, this);
    this.events.on('body-died', this.onBodyDied, this);
    this.events.on('body-hurt', this.onBodyHurt, this);
    // Scene events outlive a restart: every listener added in create() must be removed here.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.PRE_UPDATE, this.tick, this);
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, this.drawFrontArcs, this);
      this.events.off('body-died', this.onBodyDied, this);
      this.events.off('body-hurt', this.onBodyHurt, this);
      this.events.off('possessed', this.onPossessed, this);
      this.scene.stop('Hud');
    });
    // Launch every time: on a Game self-restart, the stop queued on shutdown runs after this.
    this.scene.launch('Hud');
    audio().music(roomKind(roomId) === 'boss' ? 'music-boss' : 'music-floor');

    this.telegraphs = this.add.graphics({
      lineStyle: { width: TELEGRAPH_WIDTH, color: MARKER_COLOR, alpha: TELEGRAPH_ALPHA },
    });
    this.frontArcs = this.add.graphics().setDepth(DEPTH.arc);
    this.player = new PlayerController(this);
    const parasite = this.addBody(HOSTS.parasite, room.spawn, 'player', this.player);
    parasite.secondSkinReady = this.stats.secondSkin;
    parasite.abilityReadyAt = this.gameTime + this.run.dashReadyIn;
    this.spawnAt = { x: parasite.x, y: parasite.y };
    this.possession = new PossessionSystem(
      this,
      parasite,
      this.combat,
      () => this.stats,
      () => this.bodies,
      this.player,
      getTime,
      {
        enemy: () => this.enemyController(this.gameTime),
        puppet: (puppet) => new EnemyController(() => this.nearestEnemy(puppet), this.navigation, this.gameTime),
      },
    );
    this.possession.thickSkinReady = this.run.thickSkinReady;

    this.playFrom = roomKind(roomId) === 'start' ? this.gameTime + FLOOR_TITLE_SEC * 1000 : this.gameTime;
    const activeFrom = this.playFrom + ROOM_START_GRACE * 1000;
    for (const enemy of room.enemies) this.spawnEnemy(enemy.type, enemy.at, enemy.elite ?? false, activeFrom);

    const carried = this.run.carriedHost;
    if (carried) {
      this.possession.resume(this.addBody(HOSTS[carried.type], room.spawn, 'player', this.player), carried, this.gameTime);
    }
    this.possession.delayLeap(this.run.leapReadyIn, this.gameTime);
    if (roomKind(roomId) === 'start') {
      this.titleText = this.add
        .text(GAME_WIDTH / 2, GAME_HEIGHT / 3, `Поверх ${this.run.floor + 1} · ${floor.name}`, {
          fontFamily: DISPLAY_FONT, fontSize: '44px', color: '#ffffff', stroke: '#000000', strokeThickness: 6,
        })
        .setOrigin(0.5)
        .setDepth(TITLE_DEPTH);
    }
    // Registered last: the room must be complete before the first clearance check.
    this.events.on('possessed', this.onPossessed, this);
    this.openDoorIfCleared();
  }

  update(_time: number, delta: number): void {
    if (this.ended || this.frozen) return;
    const time = this.gameTime;
    if (time < this.playFrom) {
      // A key pressed under the title would otherwise fire once it is gone.
      this.player.clearTaps();
      return;
    }
    if (!this.possession.leaping) this.stepAvatar(time);

    const holdEnemies = this.tutorial !== null;
    for (const body of [...this.bodies]) {
      if (this.ended) return;
      if (!body.active || body === this.avatar) continue;
      body.step(time, holdEnemies && body.faction === 'enemy' ? HOLD_INTENT : body.controller.getIntent(body, time));
    }
    if (this.ended) return;
    this.drawTelegraphs();
    this.combat.update(time, delta / 1000);
    if (this.ended) return;
    this.possession.update(time, delta / 1000);
    if (!this.ended) this.updateReinforcements(time);
    if (!this.ended) this.updateTutorial();
  }

  private updateTutorial(): void {
    const done = this.tutorial;
    if (!done) return;
    const { avatar } = this;
    if (Math.hypot(avatar.x - this.spawnAt.x, avatar.y - this.spawnAt.y) >= TUTORIAL_MOVE_PX) done.add('move');
  }

  private updateReinforcements(time: number): void {
    if (this.reinforcements.length === 0) return;
    if (this.bodies.some((b) => b.faction === 'enemy' && !b.def.boss && b.def.id !== 'drone')) {
      this.reinforceAt = null;
      this.hideReinforceMarkers();
      return;
    }
    this.reinforceAt ??= time + BOSS_REINFORCE_INTERVAL * 1000;
    if (time >= this.reinforceAt) {
      this.reinforceAt = null;
      this.hideReinforceMarkers();
      const activeFrom = time + ROOM_START_GRACE * 1000;
      const boss = this.bodies.find((b) => b.def.boss && b.faction === 'enemy');
      if (!boss) throw new Error(`Reinforcements without a boss in ${currentRoom(this.run)}`);
      const squad = boss.controller instanceof DirectorController && boss.controller.phase < 3
        ? DIRECTOR.armouredSquad
        : bossSquad(boss.def.id);
      this.reinforcements.forEach((at, i) => {
        const { type, elite } = squad[i % squad.length];
        this.spawnEnemy(type, at, elite, activeFrom);
      });
    } else if (time >= this.reinforceAt - BOSS_REINFORCE_TELEGRAPH * 1000 && this.reinforceMarkers.length === 0) {
      this.reinforceMarkers = this.reinforcements.map((at) => {
        const { x, y } = cellCenter(at);
        const marker = this.add.circle(x, y, TILE / 2).setStrokeStyle(MARKER_WIDTH, MARKER_COLOR);
        this.tweens.add({ targets: marker, alpha: 0.15, duration: MARKER_BLINK_MS, yoyo: true, repeat: -1 });
        return marker;
      });
    }
  }

  private drawTelegraphs(): void {
    this.telegraphs.clear();
    for (const body of this.bodies) {
      const to = body.controller instanceof BossController ? body.controller.telegraphTo : null;
      if (to) this.telegraphs.lineBetween(body.x, body.y, to.x, to.y);
      if (body.controller instanceof WardenController) drawWarden(this.telegraphs, body, body.controller);
    }
  }

  private drawFrontArcs(): void {
    this.frontArcs.clear();
    this.arcsDrawn = 0;
    for (const body of this.bodies) if (drawFrontArc(this.frontArcs, body)) this.arcsDrawn++;
  }

  private enemyController(activeFrom: number): EnemyController {
    return new EnemyController(this.target, this.navigation, activeFrom);
  }

  private nearestEnemy(from: Body): Body | null {
    let nearest: Body | null = null;
    let best = Infinity;
    for (const body of this.bodies) {
      const distance = Math.hypot(body.x - from.x, body.y - from.y);
      if (body.faction === 'enemy' && distance < best) {
        nearest = body;
        best = distance;
      }
    }
    return nearest;
  }

  private hideReinforceMarkers(): void {
    for (const marker of this.reinforceMarkers) {
      this.tweens.killTweensOf(marker);
      marker.destroy();
    }
    this.reinforceMarkers = [];
  }

  private tick(_time: number, delta: number): void {
    this.frozen = this.hitStopMs > 0;
    this.hitStopMs = Math.max(0, this.hitStopMs - delta);
    // Must run before this frame's physics step, which follows this event.
    if (this.frozen !== this.physics.world.isPaused) {
      if (this.frozen) this.physics.world.pause();
      else this.physics.world.resume();
    }
    if (this.frozen) return;
    this.gameTime += delta;
    // Before physics and controllers, so an expired puppet never acts or is hit as an ally.
    this.possession.expirePuppets(this.gameTime);
    for (const body of this.bodies) body.recover(this.gameTime);
    if (this.titleText && this.gameTime >= FLOOR_TITLE_SEC * 1000) {
      this.titleText.destroy();
      this.titleText = null;
    }
  }

  private stepAvatar(time: number): void {
    const avatar = this.avatar;
    const intent = avatar.controller.getIntent(avatar, time);
    if (intent.leap && this.possession.tryLeap(this.player.cursor(), time)) return;
    if (intent.eject && this.possession.host) {
      this.possession.leave(time, 'tear');
      this.tutorial?.add('eject');
    }
    if (this.avatar !== avatar) return;
    if (avatar === this.possession.parasite) {
      avatar.step(time, intent);
      return;
    }
    intent.speedMul = this.stats.speedMultiplier;
    avatar.step(time, intent);
    if (avatar.attackedAt === time) this.tutorial?.add('attack');
  }

  spawnEnemy(type: HostTypeId, at: GridPos, elite: boolean, activeFrom: number): Body {
    let body: Body;
    if (type === 'chief') {
      body = this.addBody(
        HOSTS.chief, at, 'enemy', new BossController(this.target, this.navigation, activeFrom, this.feel),
      );
      body.attackOverride = (b) => chiefAttack(chiefPhase(b.hp / b.def.maxHp));
    } else if (type === 'warden') {
      body = this.addBody(HOSTS.warden, at, 'enemy', new WardenController(this.target, this.navigation, activeFrom));
      body.armourArcDeg = WARDEN.armourArcDeg;
      body.facing = { x: -1, y: 0 };
    } else if (type === 'director') {
      const brain = new DirectorController(
        this.target, this.navigation, activeFrom, this.combat, () => this.bodies,
        (cell, from) => this.spawnEnemy('drone', cell, false, from),
      );
      body = this.addBody(HOSTS.director, at, 'enemy', brain);
      brain.arm(body);
    } else {
      body = this.addBody(HOSTS[type], at, 'enemy', this.enemyController(activeFrom));
    }
    if (elite) body.makeElite();
    return body;
  }

  addBody(def: HostDef, at: GridPos, faction: Faction, controller: Controller): Body {
    const { x, y } = cellCenter(at);
    const body = new Body(this, x, y, def, faction, controller, this.combat);
    this.bodyGroup.add(body);
    this.bodies.push(body);
    return body;
  }

  exitRoom(): void {
    if (this.ended || !this.doorOpen || this.possession.leaping) return;
    this.ended = true;
    const time = this.gameTime;
    if (this.tutorial && tutorialStep(this.tutorial) === 'door') {
      updateSave((latest) => ({ ...latest, tutorialDone: true }));
    }
    const dashReadyIn = Math.max(0, this.possession.parasite.abilityReadyAt - time);
    const next = {
      ...advanceRoom(this.run, this.possession.carry(time), this.possession.leapReadyIn(time), dashReadyIn),
      thickSkinReady: this.possession.thickSkinReady,
    };
    if (roomKind(currentRoom(this.run)) === 'combat') this.scene.start('Mutation', { run: next });
    else this.scene.start('Game', { run: next });
  }

  private onBodyDied(body: Body): void {
    this.bodies = this.bodies.filter((b) => b !== body);
    if (body !== this.possession.parasite) audio().play(BODY_ART[body.def.id].death === 'explode' ? 'death-robot' : 'death');
    // Body centre, not sprite: a bullet kill lands mid physics step.
    this.feel.puff(body.body.center);
    if (body.faction === 'enemy' && !this.ended) {
      this.run = addCount(this.run, 'kills');
      this.hitStopMs = HIT_STOP_MS;
    }
    if (body === this.possession.parasite) this.endRun('defeat');
    else this.openDoorIfCleared();
  }

  private onBodyHurt(body: Body): void {
    if (body !== this.avatar) return;
    audio().play('hurt');
    this.feel.shake('light');
  }

  private onPossessed(body: Body): void {
    if (this.ended) return;
    this.run = addCount(this.run, 'possessions');
    this.tutorial?.add('leap');
    if (!body.def.boss || !isBossRoom(this.run)) {
      this.openDoorIfCleared();
      return;
    }
    this.run = addCount(this.run, 'bossesBeaten');
    if (isLastFloor(this.run)) this.endRun('victory');
    else {
      audio().play('victory');
      this.nextFloor();
    }
  }

  private nextFloor(): void {
    if (this.ended) return;
    this.ended = true;
    this.scene.start('Mutation', { run: advanceFloor(this.run, Math.random), rare: true });
  }

  private drawRoom(tileset: string, grid: Uint8Array, door: GridPos | null, seed: number): string {
    const key = `${tileset}-room`;
    if (!this.textures.exists(key)) this.buildRoomSheet(tileset, key);
    const tiles = autotile(grid, door, seed);
    const data = Array.from({ length: ROOM_ROWS }, (_, row) => tiles.slice(row * ROOM_COLS, (row + 1) * ROOM_COLS));
    const map = this.make.tilemap({ data, tileWidth: ART_TILE, tileHeight: ART_TILE });
    map.createLayer(0, map.addTilesetImage(key, key, ART_TILE, ART_TILE)!, 0, 0)!.setScale(ART_SCALE);
    for (const { col, row, frame } of placeProps(tiles, seed)) {
      this.add.image((col + 0.5) * TILE, (row + 1) * TILE, 'props', frame).setOrigin(0.5, 1).setScale(ART_SCALE);
    }
    return key;
  }

  private buildRoomSheet(tileset: string, key: string): void {
    const src = this.textures.get(tileset).getSourceImage() as HTMLImageElement;
    const sheet = this.textures.createCanvas(key, src.width, src.height + ART_TILE * 3)!;
    const ctx = sheet.context;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0);
    const at = (tile: number) => [(tile % SHEET_COLS) * ART_TILE, Math.floor(tile / SHEET_COLS) * ART_TILE];
    const half = ART_TILE / 2;
    for (const [tile, [left, right]] of Object.entries(SPLICED)) {
      const [x, y] = at(Number(tile));
      const [lx, ly] = at(left);
      const [rx, ry] = at(right);
      ctx.drawImage(src, lx, ly, half, ART_TILE, x, y, half, ART_TILE);
      ctx.drawImage(src, rx + half, ry, half, ART_TILE, x + half, y, half, ART_TILE);
    }
    // Sheet doors sit in a top wall: each frame turns a quarter clockwise, keeping its room-facing half.
    const doorY = src.height + ART_TILE;
    DOOR_FRAMES.forEach((tile, i) => {
      const [sx, sy] = at(tile);
      ctx.setTransform(0, 1, -1, 0, (i + 1) * ART_TILE, doorY);
      ctx.drawImage(src, sx, sy + ART_TILE, ART_TILE * 2, ART_TILE, 0, 0, ART_TILE * 2, ART_TILE);
      sheet.add(DOOR_ART[i], 0, i * ART_TILE, doorY, ART_TILE, ART_TILE * 2);
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    sheet.refresh();
    this.anims.create({ key: `${key}-open`, frames: DOOR_ART.map((frame) => ({ key, frame })), duration: DOOR_OPEN_MS });
  }

  private openDoorIfCleared(): void {
    const door = this.door;
    if (!door || this.doorOpen || this.bodies.some((b) => b.faction === 'enemy')) return;
    door.play(`${door.texture.key}-open`);
    audio().play('door-open');
    door.disableBody(false, false);
    if (roomKind(currentRoom(this.run)) === 'combat') this.run = addCount(this.run, 'combatRoomsCleared');
    this.blocked[Math.floor(door.y / TILE) * this.gridCols + Math.floor(door.x / TILE)] = 0;
    this.flow.clear();
    this.doorZone = this.add.zone(door.x, door.y, TILE, TILE);
    this.physics.add.existing(this.doorZone, true);
    this.physics.add.overlap(this.bodyGroup, this.doorZone, (a, b) => {
      if (a === this.avatar || b === this.avatar) this.exitRoom();
    });
  }

  quitToMenu(): void {
    if (this.ended) return;
    this.ended = true;
    this.recordRun(false);
    this.scene.stop('Pause');
    this.scene.start('Menu');
  }

  private endRun(outcome: Outcome): void {
    if (this.ended) return;
    this.ended = true;
    const total = this.recordRun(outcome === 'victory');
    const data: ResultData = {
      outcome,
      run: this.run,
      roomsCleared: roomsCleared(this.run, outcome === 'victory'),
      timeSec: (Date.now() - this.run.startedAt) / 1000,
      earned: runBiomass(this.run),
      total,
    };
    this.scene.start('Result', data);
  }

  private recordRun(won: boolean): number {
    return updateSave((latest) => recordRun(latest, { summary: this.run.counters, floor: this.run.floor, won })).biomass;
  }
}
