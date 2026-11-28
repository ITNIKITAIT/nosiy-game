import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/balance';
import { ROOM_LAYOUTS } from '../config/rooms';
import {
  DISPLAY_FONT, HUD_BACKING_PAD, HUD_BAR_HEIGHT, HUD_BAR_Y, HUD_CARD_GAP, HUD_CARD_MARGIN, HUD_HYBRID_Y, HUD_LEAP_BAR_OFFSET,
  HUD_LEAP_Y_HOST, HUD_SKIN_Y, HUD_STROKE_PX, TEXT_FONT,
} from '../config/ui';
import { currentRoom, runBiomass, TUTORIAL_STEPS, type TutorialStep } from '../logic/run';
import type { AttackDef } from '../logic/types';
import { BossBar } from '../ui/BossBar';
import { MutationStrip } from '../ui/MutationStrip';
import type { GameScene } from './GameScene';
import { PauseScene } from './PauseScene';

const PAD = 12;
const BAR_WIDTH = 200;
const BAR_LOW_HP = 0.25;
const BAR_BLINK_MS = 180;
const BAR_BLINK_COLOR = 0xff3b30;
const BOTTOM_Y = GAME_HEIGHT - 24;
const LEAP_Y_NAKED = HUD_BAR_Y - 4;
const LEAP_BAR_WIDTH = 120;
const LEAP_BAR_HEIGHT = 3;
const DASH_X = PAD + 228;
const LEAP_READY_COLOR = '#7cfc00';
const LEAP_COOLING_COLOR = '#a8aeb8';
const TUTORIAL_Y = 64;
const TUTORIAL_WIDTH = 480;
const TUTORIAL_TEXT_Y = 30;
const TUTORIAL_PAD = 10;
const SKIN_GAP = 14;
const SKIN_READY_COLOR = '#7cfc00';
const SKIN_SPENT_COLOR = '#8a909c';
const SKIN_SPENT_ALPHA = 0.5;
const BACKING_ALPHA = 0.45;

const TUTORIAL_TEXT: Record<TutorialStep, string> = {
  move: 'WASD — рух',
  leap: 'Підійдіть до ворога, наведіть на нього мишу й натисніть Space — стрибок у тіло',
  attack: 'ЛКМ — атака тілом, у яке ви вселилися',
  eject: 'E — вийти з тіла: воно отримає урон і знову стане ворогом',
  door: 'Двері праворуч відчинені — увійдіть у них',
};

const ATTACK_NAMES: Record<AttackDef['kind'], string> = {
  none: '', shoot: 'постріл', melee: 'удар', grenade: 'граната', slam: 'удар об землю',
};

// Phaser redraws the whole text on every setColor, even to the same colour.
function recolor(text: Phaser.GameObjects.Text, color: string): Phaser.GameObjects.Text {
  return text.style.color === color ? text : text.setColor(color);
}

const textStyle = (
  fontSize: string, color = '#ffffff', fontFamily = DISPLAY_FONT,
): Phaser.Types.GameObjects.Text.TextStyle => ({
  fontFamily, fontSize, color, stroke: '#000000', strokeThickness: HUD_STROKE_PX,
});

export class HudScene extends Phaser.Scene {
  private gameScene!: GameScene;
  private backing!: Phaser.GameObjects.Graphics;
  private bodyName!: Phaser.GameObjects.Text;
  private hpText!: Phaser.GameObjects.Text;
  private bar!: Phaser.GameObjects.Graphics;
  private leapText!: Phaser.GameObjects.Text;
  private hybridText!: Phaser.GameObjects.Text;
  private dashText!: Phaser.GameObjects.Text;
  private roomText!: Phaser.GameObjects.Text;
  mutationStrip!: MutationStrip;
  private hintText!: Phaser.GameObjects.Text;
  private biomassText!: Phaser.GameObjects.Text;
  private thickSkinText!: Phaser.GameObjects.Text;
  private secondSkinText!: Phaser.GameObjects.Text;
  private tutorialPanel!: Phaser.GameObjects.Container;
  private tutorialBox!: Phaser.GameObjects.Rectangle;
  private tutorialTitle!: Phaser.GameObjects.Text;
  private tutorialText!: Phaser.GameObjects.Text;
  bossBar!: BossBar;

  constructor() {
    super('Hud');
  }

  create(): void {
    this.gameScene = this.scene.get('Game') as GameScene;

    this.backing = this.add.graphics();
    this.bodyName = this.add.text(PAD, 4, '', textStyle('22px'));
    this.bar = this.add.graphics();
    this.hpText = this.add.text(PAD + BAR_WIDTH + 10, HUD_BAR_Y + HUD_BAR_HEIGHT / 2, '', textStyle('22px')).setOrigin(0, 0.5);
    this.leapText = this.add.text(PAD, HUD_LEAP_Y_HOST, '', textStyle('22px'));
    this.hybridText = this.add.text(PAD, HUD_HYBRID_Y, '', textStyle('22px', '#c8ccd4'));
    this.dashText = this.add.text(DASH_X, LEAP_Y_NAKED, 'Shift — ривок', textStyle('22px', '#c8ccd4'));
    this.roomText = this.add.text(GAME_WIDTH - PAD, 4, '', textStyle('22px')).setOrigin(1, 0);
    this.biomassText = this.add.text(GAME_WIDTH - PAD, 32, '', textStyle('22px', '#f5a623')).setOrigin(1, 0);
    this.thickSkinText = this.add.text(0, HUD_SKIN_Y, 'Товста шкіра', textStyle('18px', SKIN_READY_COLOR, TEXT_FONT)).setOrigin(1, 0);
    this.secondSkinText = this.add.text(0, HUD_SKIN_Y, 'Друга шкіра', textStyle('18px', SKIN_READY_COLOR, TEXT_FONT)).setOrigin(1, 0);
    this.mutationStrip = new MutationStrip(this);
    this.hintText = this.add.text(GAME_WIDTH / 2, BOTTOM_Y, '', textStyle('18px', '#f5a623', TEXT_FONT)).setOrigin(0.5);

    const cx = GAME_WIDTH / 2;
    this.tutorialBox = this.add.rectangle(0, 0, TUTORIAL_WIDTH, 0, 0x22262e, 0.9).setOrigin(0.5, 0).setStrokeStyle(2, 0x7cfc00);
    this.tutorialTitle = this.add.text(0, 6, '', textStyle('18px', '#8a909c', TEXT_FONT)).setOrigin(0.5, 0);
    this.tutorialText = this.add
      .text(0, TUTORIAL_TEXT_Y, '', {
        ...textStyle('18px', '#ffffff', TEXT_FONT), align: 'center', lineSpacing: 4,
        wordWrap: { width: TUTORIAL_WIDTH - 2 * TUTORIAL_PAD },
      })
      .setOrigin(0.5, 0);
    this.tutorialPanel = this.add
      .container(cx, TUTORIAL_Y, [this.tutorialBox, this.tutorialTitle, this.tutorialText])
      .setVisible(false);
    this.bossBar = new BossBar(this);

    // Phaser replays queued key events within a frame: one Esc press must toggle the pause once.
    const seen = new WeakSet<KeyboardEvent>();
    this.input.keyboard!.on('keydown-ESC', (event: KeyboardEvent) => {
      if (event.repeat || seen.has(event)) return;
      seen.add(event);
      if (this.scene.isActive('Settings')) return;
      if (this.scene.isActive('Pause')) (this.scene.get('Pause') as PauseScene).close();
      else if (this.scene.isActive('Game') && !this.gameScene.finished) PauseScene.open(this);
    });
  }

  update(): void {
    const { avatar, run, possession, gameTime } = this.gameScene;
    const { def } = avatar;
    const naked = def.id === 'parasite';

    this.bar.clear();
    if (naked) {
      this.bodyName.setText('Паразит — без тіла');
      this.hpText.setText('');
    } else {
      this.bodyName.setText(def.name);
      this.bar.fillStyle(0x000000, 0.7).fillRect(PAD - 2, HUD_BAR_Y - 2, BAR_WIDTH + 4, HUD_BAR_HEIGHT + 4);
      const blink = avatar.hp < def.maxHp * BAR_LOW_HP && Math.floor(this.time.now / BAR_BLINK_MS) % 2 === 0;
      this.bar.fillStyle(blink ? BAR_BLINK_COLOR : def.color).fillRect(PAD, HUD_BAR_Y, BAR_WIDTH * (avatar.hp / def.maxHp), HUD_BAR_HEIGHT);
      this.hpText.setText(`${Math.ceil(avatar.hp)} / ${def.maxHp}`);
    }
    this.dashText.setVisible(naked);
    const leapBarBottom = this.drawLeap(possession.leapReadyIn(gameTime), possession.leapCooldownMs, naked ? LEAP_Y_NAKED : HUD_LEAP_Y_HOST);
    const { hybrid } = avatar;
    const hybridLeft = hybrid ? hybrid.until - gameTime : 0;
    this.hybridText.setText(
      hybrid && hybridLeft > 0 ? `ПКМ — ${ATTACK_NAMES[hybrid.attack.kind]}` : '',
    );

    this.roomText.setText(`Поверх ${run.floor + 1} · Кімната ${run.roomIndex + 1} / ${run.route.length}`);
    this.biomassText.setText(`Біомаса +${runBiomass(run)}`);
    this.drawSkins(
      run.thickSkin ? possession.thickSkinReady : null,
      this.gameScene.stats.secondSkin ? possession.parasite.secondSkinReady : null,
    );

    this.bossBar.update(this.gameScene);
    const step = this.gameScene.tutorialStep;
    this.tutorialPanel.setVisible(step !== null);
    this.hintText.setText(step ? '' : ROOM_LAYOUTS[currentRoom(run)].hint ?? '');
    if (step) {
      const shown = naked && (step === 'attack' || step === 'eject') ? 'leap' : step;
      this.tutorialTitle.setText(`Навчання · ${TUTORIAL_STEPS.indexOf(step) + 1} / ${TUTORIAL_STEPS.length}`);
      this.tutorialText.setText(TUTORIAL_TEXT[shown]);
      this.tutorialBox.setSize(TUTORIAL_WIDTH, TUTORIAL_TEXT_Y + this.tutorialText.height + TUTORIAL_PAD);
    }

    this.backing.clear();
    this.drawBacking([this.bodyName, this.hpText, this.leapText, this.dashText, this.hybridText], leapBarBottom);
    this.drawBacking([this.roomText, this.biomassText, this.thickSkinText, this.secondSkinText]);
    this.drawBacking([this.hintText]);
    const cardsRight = this.hintText.text ? this.hintText.getBounds().left - HUD_BACKING_PAD - HUD_CARD_GAP : GAME_WIDTH - HUD_CARD_MARGIN;
    this.mutationStrip.update(run.mutations, cardsRight, hybridLeft > 0 ? { hybrid: String(Math.ceil(hybridLeft / 1000)) } : {});
  }

  private drawSkins(thick: boolean | null, second: boolean | null): void {
    let right = GAME_WIDTH - PAD;
    for (const [text, ready] of [[this.secondSkinText, second], [this.thickSkinText, thick]] as const) {
      text.setVisible(ready !== null);
      if (ready === null) continue;
      recolor(text.setX(right), ready ? SKIN_READY_COLOR : SKIN_SPENT_COLOR).setAlpha(ready ? 1 : SKIN_SPENT_ALPHA);
      right -= text.width + SKIN_GAP;
    }
  }

  private drawBacking(texts: Phaser.GameObjects.Text[], minBottom = 0): void {
    const shown = texts.filter((t) => t.visible && t.text !== '');
    if (shown.length === 0) return;
    const boxes = shown.map((t) => t.getBounds());
    const left = Math.min(...boxes.map((b) => b.left));
    const top = Math.min(...boxes.map((b) => b.top));
    const right = Math.max(...boxes.map((b) => b.right));
    const bottom = Math.max(minBottom, ...boxes.map((b) => b.bottom));
    this.backing.fillStyle(0x000000, BACKING_ALPHA)
      .fillRect(left - HUD_BACKING_PAD, top - HUD_BACKING_PAD, right - left + 2 * HUD_BACKING_PAD, bottom - top + 2 * HUD_BACKING_PAD);
  }

  private drawLeap(readyIn: number, cooldownMs: number, y: number): number {
    this.leapText.setY(y);
    if (readyIn === 0) {
      recolor(this.leapText.setText('Space — стрибок'), LEAP_READY_COLOR);
      return 0;
    }
    const seconds = (Math.ceil(readyIn / 100) / 10).toFixed(1);
    recolor(this.leapText.setText(`Space — ${seconds} с`), LEAP_COOLING_COLOR);
    const filled = 1 - readyIn / cooldownMs;
    const barY = y + HUD_LEAP_BAR_OFFSET;
    this.bar.fillStyle(0x000000, 0.7).fillRect(PAD - 1, barY - 1, LEAP_BAR_WIDTH + 2, LEAP_BAR_HEIGHT + 2);
    this.bar.fillStyle(0xc8ccd4).fillRect(PAD, barY, LEAP_BAR_WIDTH * filled, LEAP_BAR_HEIGHT);
    return barY + LEAP_BAR_HEIGHT + 1;
  }
}
