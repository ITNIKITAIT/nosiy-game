import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/balance';
import { DISPLAY_FONT, TEXT_FONT } from '../config/ui';
import { VOLUME_STEP, type Settings } from '../logic/meta';
import { getSave, updateSave } from '../storage';
import { audio } from '../systems/Audio';
import { onKeyDown } from './keys';

const PANEL_WIDTH = 600;
const PANEL_HEIGHT = 360;
const ROW_TOP = 206;
const ROW_GAP = 56;
const SELECTED = '#7cfc00';
const IDLE = '#c8ccd4';

type Row = 'musicVolume' | 'sfxVolume' | 'screenShake' | 'back';

const ROWS: [Row, string][] = [
  ['musicVolume', 'Музика'],
  ['sfxVolume', 'Ефекти'],
  ['screenShake', 'Тряска екрана'],
  ['back', 'Назад'],
];

export class SettingsScene extends Phaser.Scene {
  private from = '';
  private selected = 0;
  private closing = false;
  private labels: Phaser.GameObjects.Text[] = [];
  private values: Phaser.GameObjects.Text[] = [];

  constructor() {
    super('Settings');
  }

  // game.scene.pause acts at once; scene.pause would leave the caller one more frame of input.
  static open(caller: Phaser.Scene): void {
    caller.game.scene.pause(caller.scene.key);
    caller.scene.launch('Settings', { from: caller.scene.key });
  }

  init(data: { from: string }): void {
    this.from = data.from;
    this.selected = 0;
    this.closing = false;
  }

  create(): void {
    this.scene.bringToTop();
    const cx = GAME_WIDTH / 2;
    const left = cx - PANEL_WIDTH / 2;
    const top = (GAME_HEIGHT - PANEL_HEIGHT) / 2;

    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.7).setOrigin(0, 0).setInteractive();
    this.add.rectangle(left, top, PANEL_WIDTH, PANEL_HEIGHT, 0x22262e).setOrigin(0, 0).setStrokeStyle(2, 0x3c424e);
    this.add
      .text(cx, top + 40, 'Налаштування', { fontFamily: DISPLAY_FONT, fontSize: '44px', color: '#7cfc00' })
      .setOrigin(0.5);

    this.labels = ROWS.map(([row, label], i) => {
      const y = ROW_TOP + i * ROW_GAP;
      const text = this.add
        .text(row === 'back' ? cx : left + 48, y, label, { fontFamily: TEXT_FONT, fontSize: '27px', color: IDLE })
        .setOrigin(row === 'back' ? 0.5 : 0, 0.5)
        .setInteractive({ useHandCursor: true });
      text.on('pointerover', () => this.select(i));
      text.on('pointerdown', () => this.press(i));
      return text;
    });

    const valueX = left + PANEL_WIDTH - 48;
    this.values = ROWS.slice(0, 3).map(([row], i) => {
      const y = ROW_TOP + i * ROW_GAP;
      const value = this.add
        .text(valueX, y, '', { fontFamily: DISPLAY_FONT, fontSize: '22px', color: '#ffffff' })
        .setOrigin(1, 0.5)
        .setInteractive({ useHandCursor: true });
      value.on('pointerover', () => this.select(i));
      value.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        const dir = row === 'screenShake' || pointer.worldX >= value.getCenter().x ? 1 : -1;
        this.change(i, dir);
      });
      return value;
    });

    this.add
      .text(cx, top + PANEL_HEIGHT - 24, '↑↓ — вибір · ←→ — змінити · Esc — назад', {
        fontFamily: TEXT_FONT, fontSize: '18px', color: '#8a909c',
      })
      .setOrigin(0.5);

    this.refresh();

    onKeyDown(this, ['UP', 'W'], () => this.select(this.selected - 1));
    onKeyDown(this, ['DOWN', 'S'], () => this.select(this.selected + 1));
    onKeyDown(this, ['LEFT', 'A'], () => this.change(this.selected, -1));
    onKeyDown(this, ['RIGHT', 'D'], () => this.change(this.selected, 1));
    onKeyDown(this, ['ENTER', 'SPACE'], () => this.press(this.selected));
    onKeyDown(this, ['ESC'], () => this.close());
  }

  private select(index: number): void {
    const next = Phaser.Math.Wrap(index, 0, ROWS.length);
    if (next !== this.selected) audio().play('ui-hover');
    this.selected = next;
    this.refresh();
  }

  private press(index: number): void {
    const row = ROWS[index][0];
    if (row === 'back') this.close();
    else if (row === 'screenShake') this.change(index, 1);
  }

  private change(index: number, dir: 1 | -1): void {
    const row = ROWS[index][0];
    if (row === 'back' || this.closing) return;
    updateSave((save) => {
      const settings: Settings = { ...save.settings };
      if (row === 'screenShake') settings.screenShake = !settings.screenShake;
      else settings[row] = Phaser.Math.Clamp(settings[row] + dir * VOLUME_STEP, 0, 100);
      return { ...save, settings };
    });
    audio().refresh();
    audio().play('ui-click');
    this.select(index);
  }

  private refresh(): void {
    const { settings } = getSave();
    this.labels.forEach((text, i) => text.setColor(i === this.selected ? SELECTED : IDLE));
    this.values.forEach((text, i) => {
      const row = ROWS[i][0];
      if (row === 'screenShake') text.setText(settings.screenShake ? 'увімкнена' : 'вимкнена');
      else if (row !== 'back') text.setText(`◀ ${String(settings[row]).padStart(3)}% ▶`);
    });
  }

  // scene.stop waits for the next frame: keys until then must not reach the closed overlay.
  private close(): void {
    if (this.closing) return;
    this.closing = true;
    audio().play('ui-click');
    this.game.scene.resume(this.from);
    this.scene.stop();
  }
}
