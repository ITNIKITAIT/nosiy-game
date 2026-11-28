import Phaser from 'phaser';
import { GAME_WIDTH } from '../config/balance';
import { FLOORS } from '../config/floors';
import { DISPLAY_FONT, TEXT_FONT } from '../config/ui';
import { createRun, runUpgrades } from '../logic/run';
import { getSave, updateSave } from '../storage';
import { audio } from '../systems/Audio';
import { onKeyDown } from './keys';
import { SettingsScene } from './SettingsScene';

const ITEM_X = 120;
const CURSOR_X = 96;
const ITEM_TOP = 200;
const ITEM_GAP = 44;
const SELECTED = '#7cfc00';
const IDLE = '#c8ccd4';
const RESET_CONFIRM_MS = 3000;

const CONTROLS: [string, string][] = [
  ['WASD', 'рух'],
  ['Миша', 'приціл'],
  ['ЛКМ', 'атака'],
  ['Space', 'стрибок у ворога'],
  ['E', 'вийти з тіла'],
  ['Shift', 'ривок / здібність тіла'],
  ['Esc', 'пауза'],
];

type Item = 'run' | 'incubator' | 'settings' | 'credits' | 'tutorial';

const ITEMS: [Item, string][] = [
  ['run', 'Почати забіг'],
  ['incubator', 'Інкубатор'],
  ['settings', 'Налаштування'],
  ['credits', 'Титри'],
  ['tutorial', 'Скинути навчання'],
];

export class MenuScene extends Phaser.Scene {
  private items: Phaser.GameObjects.Text[] = [];
  private cursor!: Phaser.GameObjects.Text;
  private selected = 0;
  private leaving = false;
  private notice!: Phaser.GameObjects.Text;
  private resetArmedUntil = 0;

  constructor() {
    super('Menu');
  }

  create(): void {
    this.selected = 0;
    this.leaving = false;
    this.resetArmedUntil = 0;
    const cx = GAME_WIDTH / 2;
    audio().music('music-menu');

    this.add
      .text(cx, 80, 'НОСІЙ', { fontFamily: DISPLAY_FONT, fontSize: '66px', color: '#7cfc00' })
      .setOrigin(0.5);
    this.add
      .text(cx, 142, 'Вселяйтеся у ворогів. Тіло руйнується — шукайте нове.', {
        fontFamily: TEXT_FONT, fontSize: '18px', color: '#8a909c',
      })
      .setOrigin(0.5);

    this.cursor = this.add.text(CURSOR_X, 0, '>', { fontFamily: TEXT_FONT, fontSize: '27px', color: SELECTED });
    this.items = ITEMS.map(([, label], i) => {
      const text = this.add
        .text(ITEM_X, ITEM_TOP + i * ITEM_GAP, label, { fontFamily: TEXT_FONT, fontSize: '27px', color: IDLE })
        .setInteractive({ useHandCursor: true });
      text.on('pointerover', () => this.select(i));
      text.on('pointerdown', () => this.activate(i));
      return text;
    });
    this.select(0);

    const save = getSave();
    const best = save.bestFloor > 0 ? `${save.bestFloor} · ${FLOORS[save.bestFloor - 1].name}` : '—';
    this.add.text(ITEM_X, ITEM_TOP + ITEMS.length * ITEM_GAP + 20, `Біомаса: ${save.biomass}\nНайкращий поверх: ${best}`, {
      fontFamily: TEXT_FONT, fontSize: '18px', color: '#f5a623', lineSpacing: 10,
    });
    this.notice = this.add.text(ITEM_X, ITEM_TOP + ITEMS.length * ITEM_GAP + 92, '', {
      fontFamily: TEXT_FONT, fontSize: '18px', color: '#7cfc00',
    });

    const style = { fontFamily: TEXT_FONT, fontSize: '18px', lineSpacing: 10 };
    const keysRight = 640;
    this.add.text(keysRight - 80, ITEM_TOP - 34, 'Керування', { fontFamily: TEXT_FONT, fontSize: '18px', color: '#8a909c' });
    this.add.text(keysRight, ITEM_TOP, CONTROLS.map(([key]) => key).join('\n'), { ...style, color: '#f5a623', align: 'right' })
      .setOrigin(1, 0);
    this.add.text(keysRight + 24, ITEM_TOP, CONTROLS.map(([, action]) => action).join('\n'), { ...style, color: IDLE });

    onKeyDown(this, ['UP', 'W'], () => this.select(this.selected - 1));
    onKeyDown(this, ['DOWN', 'S'], () => this.select(this.selected + 1));
    onKeyDown(this, ['ENTER', 'SPACE'], (event) => {
      if (!event.repeat) this.activate(this.selected);
    });
  }

  private select(index: number): void {
    const next = Phaser.Math.Wrap(index, 0, ITEMS.length);
    if (next !== this.selected) {
      audio().play('ui-hover');
      if (this.resetArmedUntil > this.time.now) {
        this.tweens.killTweensOf(this.notice);
        this.notice.setAlpha(0);
      }
      this.resetArmedUntil = 0;
    }
    this.selected = next;
    this.items.forEach((text, i) => text.setColor(i === this.selected ? SELECTED : IDLE));
    this.cursor.setY(this.items[this.selected].y);
  }

  private activate(index: number): void {
    if (this.leaving) return;
    this.select(index);
    audio().play('ui-click');
    switch (ITEMS[index][0]) {
      case 'run':
        this.leaving = true;
        audio().music(null);
        this.scene.start('Game', { run: createRun(Math.random, Date.now(), 0, runUpgrades(getSave(), Math.random)) });
        break;
      case 'incubator':
        this.leaving = true;
        this.scene.start('Incubator');
        break;
      case 'settings':
        SettingsScene.open(this);
        break;
      case 'credits':
        this.leaving = true;
        this.scene.start('Credits');
        break;
      case 'tutorial':
        if (this.time.now >= this.resetArmedUntil) {
          this.resetArmedUntil = this.time.now + RESET_CONFIRM_MS;
          this.showNotice('Натисніть ще раз, щоб скинути навчання', '#f5a623', RESET_CONFIRM_MS);
          break;
        }
        this.resetArmedUntil = 0;
        updateSave((latest) => ({ ...latest, tutorialDone: false }));
        this.showNotice('Навчання скинуто: воно буде на початку наступного забігу', SELECTED, 2500);
        break;
    }
  }

  private showNotice(text: string, color: string, holdMs: number): void {
    this.notice.setText(text).setColor(color).setAlpha(1);
    this.tweens.killTweensOf(this.notice);
    this.tweens.add({ targets: this.notice, alpha: 0, delay: holdMs, duration: 400 });
  }
}
