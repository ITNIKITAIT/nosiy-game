import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/balance';
import { DISPLAY_FONT, TEXT_FONT } from '../config/ui';
import { audio } from '../systems/Audio';
import { onKeyDown } from './keys';

const FOOTER_HEIGHT = 48;
const AUTO_SPEED = 30;
const KEY_SPEED = 320;
const AUTO_DELAY_MS = 1500;

const SECTIONS: { heading: string; entries: [string, string][] }[] = [
  {
    heading: 'Команда',
    entries: [
      ['vegetable5', 'геймдизайнер + розробник'],
      ['ITNIKITAIT', 'розробник основи'],
      ['KostianDev', 'розробник інтерфейсу + тестувальник'],
    ],
  },
  {
    heading: 'Графіка (CC0)',
    entries: [
      ['Warped Top-Down Tech Lab', 'Luis Zuno (ansimuz)'],
      ['Warped Top-Down Tech Lab 2', 'Luis Zuno (ansimuz)'],
      ['Sci-Fi Facility Asset Pack', 'MurphysDad'],
      ['Ninja Adventure Asset Pack', 'Pixel-Boy & AAA'],
      ['16x16 DungeonTileset II', '0x72'],
      ['SciFi DungeonTileset', 'Thetra00'],
    ],
  },
  {
    heading: 'Звук (CC0)',
    entries: [
      ['The Essential Retro Video Game Sound Effects Collection', 'Juhani Junkala (SubspaceAudio)'],
      ['5 Chiptunes (Action)', 'Juhani Junkala (SubspaceAudio)'],
      ['Ninja Adventure Asset Pack', 'Pixel-Boy & AAA'],
    ],
  },
  {
    heading: 'Шрифти (SIL Open Font License 1.1)',
    entries: [
      ['Departure Mono', 'Helena Zhang'],
      ['Pixeloid Sans', 'GGBotNet'],
    ],
  },
  {
    heading: 'Курс',
    entries: [['Основи розроблення комп\'ютерних ігор 2026', '']],
  },
];

export class CreditsScene extends Phaser.Scene {
  private content!: Phaser.GameObjects.Container;
  private offset = 0;
  private maxOffset = 0;
  private auto = true;
  private startedAt = 0;
  private leaving = false;
  private keys!: Record<'up' | 'down' | 'w' | 's', Phaser.Input.Keyboard.Key>;

  constructor() {
    super('Credits');
  }

  create(): void {
    this.offset = 0;
    this.auto = true;
    this.leaving = false;
    this.startedAt = this.time.now;
    const cx = GAME_WIDTH / 2;
    audio().music('music-menu');

    const items: Phaser.GameObjects.Text[] = [];
    let y = 56;
    const add = (text: string, font: string, size: number, color: string, gapAfter: number) => {
      const line = this.add
        .text(cx, y, text, {
          fontFamily: font, fontSize: `${size}px`, color,
          align: 'center', wordWrap: { width: GAME_WIDTH - 80 },
        })
        .setOrigin(0.5, 0);
      items.push(line);
      y += line.height + gapAfter;
    };

    add('НОСІЙ', DISPLAY_FONT, 66, '#7cfc00', 8);
    add('Рогалік про паразита, який утік з лабораторії', TEXT_FONT, 18, '#8a909c', 48);
    for (const { heading, entries } of SECTIONS) {
      add(heading, DISPLAY_FONT, 22, '#f5a623', 16);
      for (const [title, detail] of entries) {
        add(title, TEXT_FONT, 18, '#ffffff', detail ? 4 : 14);
        if (detail) add(detail, TEXT_FONT, 18, '#8a909c', 14);
      }
      y += 32;
    }
    add('Дякуємо за гру!', DISPLAY_FONT, 33, '#7cfc00', 80);
    this.content = this.add.container(0, 0, items);
    this.maxOffset = Math.max(0, y - (GAME_HEIGHT - FOOTER_HEIGHT));

    this.add.rectangle(0, GAME_HEIGHT - FOOTER_HEIGHT, GAME_WIDTH, FOOTER_HEIGHT, 0x14161a).setOrigin(0, 0);
    const back = this.add
      .text(cx, GAME_HEIGHT - FOOTER_HEIGHT / 2, '↑↓ — гортати · Esc — назад', {
        fontFamily: TEXT_FONT, fontSize: '18px', color: '#8a909c',
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    back.on('pointerdown', () => this.leave());

    const keyboard = this.input.keyboard!;
    this.keys = keyboard.addKeys({ up: 'UP', down: 'DOWN', w: 'W', s: 'S' }) as typeof this.keys;
    onKeyDown(this, ['ESC'], () => this.leave());
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => this.scrollBy(dy * 0.5));
  }

  update(_time: number, delta: number): void {
    const dt = delta / 1000;
    const dir = (this.keys.down.isDown || this.keys.s.isDown ? 1 : 0) - (this.keys.up.isDown || this.keys.w.isDown ? 1 : 0);
    if (dir !== 0) this.scrollBy(dir * KEY_SPEED * dt);
    else if (this.auto && this.time.now - this.startedAt > AUTO_DELAY_MS) this.setOffset(this.offset + AUTO_SPEED * dt);
  }

  private scrollBy(dy: number): void {
    this.auto = false;
    this.setOffset(this.offset + dy);
  }

  private setOffset(offset: number): void {
    this.offset = Phaser.Math.Clamp(offset, 0, this.maxOffset);
    this.content.setY(-this.offset);
  }

  private leave(): void {
    if (this.leaving) return;
    this.leaving = true;
    audio().play('ui-click');
    this.scene.start('Menu');
  }
}
