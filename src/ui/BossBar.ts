import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/balance';
import { BOSS_COLLAPSE, DIRECTOR } from '../config/bosses';
import { PLAYER_COLOR } from '../config/sprites';
import { HUD_BACKING_PAD, HUD_BOSS_BAR_WIDTH, HUD_CARD_MARGIN, HUD_STROKE_PX, TEXT_FONT } from '../config/ui';
import type { Body } from '../entities/Body';
import { DirectorController } from '../entities/DirectorController';
import type { GameScene } from '../scenes/GameScene';
import { isPossessable } from '../systems/PossessionSystem';

const WIDTH = HUD_BOSS_BAR_WIDTH;
const BAR_Y = 26;
const BAR_HEIGHT = 12;
const BAR_WIDTH = WIDTH - 98;
const HINT_Y = BAR_Y + BAR_HEIGHT + 6;
const HEIGHT = HINT_Y + 22;
const PIP_SIZE = 10;
const PIP_GAP = 6;
const BACKING_ALPHA = 0.45;
const TRACK_COLOR = 0x000000;
const READY_COLOR = PLAYER_COLOR;
const READY_DIM_COLOR = 0x4f8a1c;
const READY_TEXT = `#${PLAYER_COLOR.toString(16)}`;
const MODULE_COLOR = 0x8fe0ff;
const MODULE_TEXT = '#8fe0ff';
const BROKEN_COLOR = 0x8a909c;
const HINT_COLOR = '#c8ccd4';
const PULSE_MS = 500;

const HINT_KNOCK = 'Збийте шкалу';
const HINT_READY = 'Вселіться: Space';
const HINT_MODULES = 'Зламайте модулі';

export type BossBarView = {
  name: string; hp: number; maxHp: number; ready: boolean; collapsed: boolean; collapseLeftMs: number;
  modules: number | null; hint: string;
};

const style = (fontSize: string, fontFamily: string, color = '#ffffff'): Phaser.Types.GameObjects.Text.TextStyle => ({
  fontFamily, fontSize, color, stroke: '#000000', strokeThickness: HUD_STROKE_PX,
});

export class BossBar {
  private view: BossBarView | null = null;
  private readonly root: Phaser.GameObjects.Container;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly name: Phaser.GameObjects.Text;
  private readonly hp: Phaser.GameObjects.Text;
  private readonly hint: Phaser.GameObjects.Text;

  constructor(private readonly scene: Phaser.Scene) {
    this.gfx = scene.add.graphics();
    this.name = scene.add.text(0, 0, '', style('18px', TEXT_FONT));
    this.hp = scene.add.text(WIDTH, BAR_Y + BAR_HEIGHT / 2, '', style('18px', TEXT_FONT)).setOrigin(1, 0.5);
    this.hint = scene.add.text(0, HINT_Y, '', style('18px', TEXT_FONT));
    const x = GAME_WIDTH - HUD_CARD_MARGIN - WIDTH;
    const y = GAME_HEIGHT - HUD_CARD_MARGIN - HEIGHT;
    this.root = scene.add.container(x, y, [this.gfx, this.name, this.hint, this.hp]).setVisible(false);
  }

  get state(): (BossBarView & { visible: boolean }) | undefined {
    return this.view ? { visible: this.root.visible, ...this.view } : undefined;
  }

  update(game: GameScene): void {
    const boss = game.bodies.find((b) => b.def.boss && b.faction === 'enemy') ?? null;
    this.root.setVisible(boss !== null);
    this.view = boss && this.read(boss, !game.possession.host, game.gameTime);
    if (boss && this.view) this.draw(this.view, boss.def.color);
  }

  private read(boss: Body, bare: boolean, time: number): BossBarView {
    const brain = boss.controller instanceof DirectorController ? boss.controller : null;
    const modules = brain && brain.moduleHp.filter((hp) => hp > 0).length;
    const ready = isPossessable(boss, bare);
    return {
      name: boss.def.name, hp: boss.hp, maxHp: boss.def.maxHp, ready, collapsed: boss.collapsed,
      collapseLeftMs: boss.collapsedUntil === null ? 0 : Math.max(0, boss.collapsedUntil - time),
      modules, hint: modules ? HINT_MODULES : ready ? HINT_READY : HINT_KNOCK,
    };
  }

  private draw({ name, hp, maxHp, ready, collapsed, collapseLeftMs, modules, hint }: BossBarView, color: number): void {
    const pulse = ready ? 0.5 + 0.5 * Math.sin((this.scene.time.now / PULSE_MS) * Math.PI * 2) : 0;
    this.name.setText(name);
    this.hp.setText(collapsed ? `${(collapseLeftMs / 1000).toFixed(1)} с` : `${Math.ceil(hp)}/${maxHp}`);
    this.hint.setText(hint);
    const hintColor = ready ? READY_TEXT : modules ? MODULE_TEXT : HINT_COLOR;
    if (this.hint.style.color !== hintColor) this.hint.setColor(hintColor);
    this.hint.setAlpha(ready ? 0.7 + 0.3 * pulse : 1);

    const g = this.gfx.clear();
    g.fillStyle(0x000000, BACKING_ALPHA)
      .fillRect(-HUD_BACKING_PAD, -HUD_BACKING_PAD, WIDTH + 2 * HUD_BACKING_PAD, HEIGHT + 2 * HUD_BACKING_PAD);

    const filled = collapsed
      ? BAR_WIDTH * Math.min(1, collapseLeftMs / (BOSS_COLLAPSE.collapseSec * 1000))
      : BAR_WIDTH * Math.min(1, hp / maxHp);
    const fill = !collapsed ? color : pulse > 0.5 ? READY_COLOR : READY_DIM_COLOR;
    g.fillStyle(TRACK_COLOR, 0.7).fillRect(-2, BAR_Y - 2, BAR_WIDTH + 4, BAR_HEIGHT + 4);
    g.fillStyle(fill).fillRect(0, BAR_Y, filled, BAR_HEIGHT);
    if (ready) g.lineStyle(2, READY_COLOR, pulse).strokeRect(-4, BAR_Y - 4, BAR_WIDTH + 8, BAR_HEIGHT + 8);

    if (modules === null) return;
    const pipY = HINT_Y + this.hint.height / 2 - PIP_SIZE / 2;
    for (let i = 0; i < DIRECTOR.modules.count; i++) {
      const x = this.hint.width + PIP_GAP * 2 + i * (PIP_SIZE + PIP_GAP);
      g.fillStyle(0x000000).fillRect(x - 2, pipY - 2, PIP_SIZE + 4, PIP_SIZE + 4);
      if (i < modules) g.fillStyle(MODULE_COLOR).fillRect(x, pipY, PIP_SIZE, PIP_SIZE);
      else g.lineStyle(2, BROKEN_COLOR).strokeRect(x + 1, pipY + 1, PIP_SIZE - 2, PIP_SIZE - 2);
    }
  }
}
