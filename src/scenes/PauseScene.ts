import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/balance';
import { DISPLAY_FONT, TEXT_FONT } from '../config/ui';
import { audio } from '../systems/Audio';
import type { GameScene } from './GameScene';
import { onKeyDown } from './keys';
import { SettingsScene } from './SettingsScene';

const ITEM_TOP = 250;
const ITEM_GAP = 56;
const SELECTED = '#7cfc00';
const IDLE = '#c8ccd4';

type Item = 'resume' | 'settings' | 'menu';

const ITEMS: [Item, string][] = [
  ['resume', 'Продовжити'],
  ['settings', 'Налаштування'],
  ['menu', 'У меню'],
];

export class PauseScene extends Phaser.Scene {
  private selected = 0;
  private closing = false;
  private items: Phaser.GameObjects.Text[] = [];

  constructor() {
    super('Pause');
  }

  // game.scene.pause acts at once; scene.pause would let one more frame of gameplay run.
  static open(caller: Phaser.Scene): void {
    caller.game.scene.pause('Game');
    caller.scene.launch('Pause');
  }

  create(): void {
    this.selected = 0;
    this.closing = false;
    this.scene.bringToTop();
    const cx = GAME_WIDTH / 2;

    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.6).setOrigin(0, 0).setInteractive();
    this.add
      .text(cx, 150, 'Пауза', {
        fontFamily: DISPLAY_FONT, fontSize: '66px', color: '#ffffff', stroke: '#000000', strokeThickness: 4,
      })
      .setOrigin(0.5);

    this.items = ITEMS.map(([, label], i) => {
      const text = this.add
        .text(cx, ITEM_TOP + i * ITEM_GAP, label, { fontFamily: TEXT_FONT, fontSize: '27px', color: IDLE })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      text.on('pointerover', () => this.select(i));
      text.on('pointerdown', () => this.activate(i));
      return text;
    });
    this.select(0);

    this.add
      .text(cx, ITEM_TOP + ITEMS.length * ITEM_GAP + 40, '↑↓ — вибір · Enter — обрати · Esc — продовжити', {
        fontFamily: TEXT_FONT, fontSize: '18px', color: '#8a909c',
      })
      .setOrigin(0.5);

    onKeyDown(this, ['UP', 'W'], () => this.select(this.selected - 1));
    onKeyDown(this, ['DOWN', 'S'], () => this.select(this.selected + 1));
    onKeyDown(this, ['ENTER'], () => this.activate(this.selected));
  }

  // scene.stop waits for the next frame: keys until then must not reach the closed menu.
  close(): void {
    if (this.closing) return;
    this.closing = true;
    this.game.scene.resume('Game');
    this.scene.stop();
  }

  private select(index: number): void {
    const next = Phaser.Math.Wrap(index, 0, ITEMS.length);
    if (next !== this.selected) audio().play('ui-hover');
    this.selected = next;
    this.items.forEach((text, i) => text.setColor(i === this.selected ? SELECTED : IDLE));
  }

  private activate(index: number): void {
    if (this.closing) return;
    this.select(index);
    audio().play('ui-click');
    switch (ITEMS[index][0]) {
      case 'resume':
        this.close();
        break;
      case 'settings':
        SettingsScene.open(this);
        break;
      case 'menu':
        this.closing = true;
        (this.scene.get('Game') as GameScene).quitToMenu();
        break;
    }
  }
}
