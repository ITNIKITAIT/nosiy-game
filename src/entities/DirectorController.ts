import Phaser from 'phaser';
import { ROOM_START_GRACE, TILE } from '../config/balance';
import { DIRECTOR } from '../config/bosses';
import { DEPTH, MODULE } from '../config/sprites';
import { directorPhase, dronesToSpawn, modulePositions, ringDirections, type DirectorPhase } from '../logic/director';
import type { AttackDef, Faction, GridPos, Vec2 } from '../logic/types';
import { audio } from '../systems/Audio';
import type { CombatSystem, Part } from '../systems/CombatSystem';
import type { Body } from './Body';
import { EnemyController, type ControlIntent, type Controller, type Navigation } from './controllers';

const HIT_FLASH_MS = 80;
const BREAK_BLAST_RADIUS = 32;
const SHIELD_COLOR = 0x8fe0ff;
const SHIELD_GAP = 4;
const SHIELD_WIDTH = 3;
const SHIELD_FLASH_MS = 180;
const DRONE_CELLS: GridPos[] = [
  { col: -2, row: 0 }, { col: 2, row: 0 }, { col: 0, row: -2 }, { col: 0, row: 2 },
  { col: -2, row: -2 }, { col: 2, row: 2 }, { col: -2, row: 2 }, { col: 2, row: -2 },
  { col: -1, row: 0 }, { col: 1, row: 0 }, { col: 0, row: -1 }, { col: 0, row: 1 },
];

const RING_SHOT: Extract<AttackDef, { kind: 'shoot' }> = {
  kind: 'shoot', damage: DIRECTOR.ring.damage, cooldown: DIRECTOR.ring.interval,
  projectileSpeed: DIRECTOR.ring.projectileSpeed, count: 1, spreadDeg: 0,
};

class ArmourModule extends Phaser.GameObjects.Zone implements Part {
  hp: number = DIRECTOR.modules.hp;
  readonly radius = DIRECTOR.modules.radius;
  private readonly art: Phaser.GameObjects.Sprite;
  private flashTimer: Phaser.Time.TimerEvent | null = null;

  constructor(scene: Phaser.Scene, private readonly core: Body, private readonly combat: CombatSystem) {
    super(scene, core.x, core.y, DIRECTOR.modules.radius * 2, DIRECTOR.modules.radius * 2);
    scene.add.existing(this);
    combat.addPart(this);
    this.art = scene.add.sprite(core.x, core.y, MODULE.key)
      .setOrigin(0.5, MODULE.originY).setScale(MODULE.scale).play(MODULE.anim);
    this.once(Phaser.GameObjects.Events.DESTROY, () => this.art.destroy());
  }

  place(x: number, y: number): void {
    this.setPosition(x, y);
    // Sorted no lower than the core, or its ×6 art hides the modules behind it.
    this.art.setPosition(x, y).setDepth(DEPTH.body + (Math.max(y, this.core.y) + 1) * DEPTH.bodyPerPx);
  }

  get faction(): Faction {
    return this.core.faction;
  }

  takeDamage(amount: number): void {
    if (this.hp <= 0) return;
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp > 0) {
      this.art.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
      this.flashTimer?.remove();
      this.flashTimer = this.scene.time.delayedCall(HIT_FLASH_MS, () => {
        if (this.active) this.art.clearTint();
      });
      return;
    }
    this.combat.explosionFx(this, BREAK_BLAST_RADIUS);
    audio().play('boss-phase');
    this.destroy();
  }
}

export class DirectorController implements Controller {
  private readonly base: EnemyController;
  private modules: ArmourModule[] = [];
  private shield: Phaser.GameObjects.Arc | null = null;
  private nextRingAt: number | null = null;
  private nextDronesAt: number | null = null;
  private rings = 0;

  constructor(
    getTarget: () => Vec2 | null,
    private readonly nav: Navigation,
    private readonly activeFrom: number,
    private readonly combat: CombatSystem,
    private readonly getBodies: () => Body[],
    private readonly spawnDrone: (at: GridPos, activeFrom: number) => void,
  ) {
    this.base = new EnemyController(getTarget, nav, activeFrom);
  }

  arm(core: Body): void {
    const { scene } = core;
    this.modules = Array.from({ length: DIRECTOR.modules.count }, () => new ArmourModule(scene, core, this.combat));
    this.shield = scene.add.circle(core.x, core.y, core.def.radius + SHIELD_GAP)
      .setStrokeStyle(SHIELD_WIDTH, SHIELD_COLOR).setAlpha(0);
    core.blockHit = () => this.blocks();
    core.once(Phaser.GameObjects.Events.DESTROY, () => {
      for (const module of this.modules) module.destroy();
      this.shield?.destroy();
    });
    this.place(core, 0);
  }

  get moduleHp(): number[] {
    return this.modules.map((m) => m.hp);
  }

  get phase(): DirectorPhase {
    return directorPhase(this.moduleHp);
  }

  breakNext(): void {
    this.modules.find((m) => m.hp > 0)?.takeDamage(Infinity);
  }

  getIntent(body: Body, time: number): ControlIntent {
    this.place(body, time);
    const intent = this.base.getIntent(body, time);
    if (body.collapsed) this.nextRingAt = this.nextDronesAt = null;
    if (time < this.activeFrom || body.stunnedAt(time)) return intent;
    const { phase } = this;
    if (phase >= 1) {
      this.nextRingAt ??= time + DIRECTOR.ring.interval * 1000;
      if (time >= this.nextRingAt) {
        this.nextRingAt = time + DIRECTOR.ring.interval * 1000;
        const startDeg = (this.rings++ % 2) * (180 / DIRECTOR.ring.count);
        for (const dir of ringDirections(DIRECTOR.ring.count, startDeg)) this.combat.shoot(body, RING_SHOT, dir);
      }
    }
    if (phase >= 2) {
      this.nextDronesAt ??= time + DIRECTOR.drones.interval * 1000;
      if (time >= this.nextDronesAt) {
        this.nextDronesAt = time + DIRECTOR.drones.interval * 1000;
        this.launchDrones(body, time);
      }
    }
    return intent;
  }

  private launchDrones(core: Body, time: number): void {
    // Possessed drones count too, or each one the player takes makes room for another.
    const alive = this.getBodies().filter((b) => b.def.id === 'drone').length;
    const from = { x: core.x, y: core.y };
    const col = Math.floor(core.x / TILE);
    const row = Math.floor(core.y / TILE);
    const cells = DRONE_CELLS
      .map((d) => ({ col: col + d.col, row: row + d.row }))
      .filter((c) => this.nav.canSee(from, { x: (c.col + 0.5) * TILE, y: (c.row + 0.5) * TILE }))
      .slice(0, dronesToSpawn(alive));
    for (const cell of cells) this.spawnDrone(cell, time + ROOM_START_GRACE * 1000);
  }

  private place(core: Body, time: number): void {
    const at = modulePositions({ x: core.x, y: core.y }, time);
    this.modules.forEach((module, i) => {
      if (module.active) module.place(at[i].x, at[i].y);
    });
    this.shield?.setPosition(core.x, core.y);
  }

  private blocks(): boolean {
    if (!this.modules.some((m) => m.hp > 0)) return false;
    const shield = this.shield;
    if (shield) {
      shield.scene.tweens.killTweensOf(shield);
      shield.setAlpha(1);
      shield.scene.tweens.add({ targets: shield, alpha: 0, duration: SHIELD_FLASH_MS });
    }
    return true;
  }
}
