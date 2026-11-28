import Phaser from 'phaser';
import { GAME_WIDTH } from '../config/balance';
import { UPGRADE_IDS, UPGRADES } from '../config/incubator';
import { DISPLAY_FONT, TEXT_FONT } from '../config/ui';
import { buy, canBuy } from '../logic/meta';
import { getSave, updateSave } from '../storage';
import { audio } from '../systems/Audio';
import { onKeyDown } from './keys';

const COLUMNS = 2;
const CARD_WIDTH = 446;
const CARD_HEIGHT = 96;
const CARD_GAP = 8;
const CARD_TOP = 104;
const PAD = 14;
const FRAME_COLOR = 0x3c424e;
const RARE_FRAME_COLOR = 0x9b59ff;
const SELECTED_COLOR = 0x7cfc00;
const LOCKED_ALPHA = 0.45;
const BADGE_PAD_X = 6;

interface Card {
  frame: Phaser.GameObjects.Rectangle;
  body: Phaser.GameObjects.Container;
  footer: Phaser.GameObjects.Text;
}

export class IncubatorScene extends Phaser.Scene {
  private cards: Card[] = [];
  private selected = 0;
  private biomass!: Phaser.GameObjects.Text;
  private notice!: Phaser.GameObjects.Text;
  private leaving = false;

  constructor() {
    super('Incubator');
  }

  create(): void {
    this.selected = 0;
    this.leaving = false;
    const cx = GAME_WIDTH / 2;
    audio().music('music-menu');

    this.add
      .text(cx, 40, 'Інкубатор', { fontFamily: DISPLAY_FONT, fontSize: '44px', color: '#7cfc00' })
      .setOrigin(0.5);
    this.add
      .text(cx, 80, 'Постійні покращення за біомасу. Кожне купується один раз.', {
        fontFamily: TEXT_FONT, fontSize: '18px', color: '#8a909c',
      })
      .setOrigin(0.5);
    this.biomass = this.add
      .text(GAME_WIDTH - 36, 40, '', { fontFamily: DISPLAY_FONT, fontSize: '22px', color: '#f5a623' })
      .setOrigin(1, 0.5);

    const rowWidth = COLUMNS * CARD_WIDTH + (COLUMNS - 1) * CARD_GAP;
    const left = (GAME_WIDTH - rowWidth) / 2;
    this.cards = UPGRADE_IDS.map((id, i) => {
      const x = left + (i % COLUMNS) * (CARD_WIDTH + CARD_GAP);
      const y = CARD_TOP + Math.floor(i / COLUMNS) * (CARD_HEIGHT + CARD_GAP);
      const { name, description, unlocks } = UPGRADES[id];
      const frame = this.add
        .rectangle(x, y, CARD_WIDTH, CARD_HEIGHT, 0x22262e)
        .setOrigin(0, 0)
        .setInteractive({ useHandCursor: true });
      frame.on('pointerover', () => this.select(i));
      frame.on('pointerdown', () => this.purchase(i));
      const title = this.add.text(x + PAD, y + 10, name, { fontFamily: DISPLAY_FONT, fontSize: '22px', color: '#ffffff' });
      const footer = this.add
        .text(x + CARD_WIDTH - PAD, y + 12, '', { fontFamily: TEXT_FONT, fontSize: '18px', color: '#f5a623' })
        .setOrigin(1, 0);
      const body = this.add.container(0, 0, [
        title,
        this.add.text(x + PAD, y + 42, description, {
          fontFamily: TEXT_FONT, fontSize: '18px', color: '#c8ccd4', lineSpacing: 2,
          wordWrap: { width: CARD_WIDTH - 2 * PAD },
        }),
        footer,
      ]);
      if (unlocks) {
        const label = this.add.text(title.x + title.width + 12 + BADGE_PAD_X, title.y + title.height / 2, 'рідкісна', {
          fontFamily: TEXT_FONT, fontSize: '18px', color: '#c9a8ff',
        }).setOrigin(0, 0.5);
        const badge = this.add
          .rectangle(label.x - BADGE_PAD_X, label.y, label.width + 2 * BADGE_PAD_X, label.height + 2, RARE_FRAME_COLOR, 0.25)
          .setOrigin(0, 0.5)
          .setStrokeStyle(1, RARE_FRAME_COLOR);
        body.add([badge, label]);
      }
      return { frame, body, footer };
    });

    this.notice = this.add
      .text(cx, 530, '', { fontFamily: TEXT_FONT, fontSize: '18px', color: '#c8ccd4' })
      .setOrigin(0.5);
    const back = this.add
      .text(cx, 558, 'Назад (Esc)', { fontFamily: TEXT_FONT, fontSize: '18px', color: '#ffffff' })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    back.on('pointerover', () => back.setColor('#7cfc00'));
    back.on('pointerout', () => back.setColor('#ffffff'));
    back.on('pointerdown', () => this.leave());

    this.refresh();

    onKeyDown(this, ['LEFT', 'A'], () => this.select(this.selected - 1));
    onKeyDown(this, ['RIGHT', 'D'], () => this.select(this.selected + 1));
    onKeyDown(this, ['UP', 'W'], () => this.select(this.selected - COLUMNS));
    onKeyDown(this, ['DOWN', 'S'], () => this.select(this.selected + COLUMNS));
    onKeyDown(this, ['ENTER', 'SPACE'], () => this.purchase(this.selected));
    onKeyDown(this, ['ESC'], () => this.leave());
  }

  private select(index: number): void {
    const next = Phaser.Math.Wrap(index, 0, this.cards.length);
    if (next !== this.selected) audio().play('ui-hover');
    this.selected = next;
    this.refresh();
  }

  private purchase(index: number): void {
    this.select(index);
    audio().play('ui-click');
    const id = UPGRADE_IDS[index];
    const { name, price } = UPGRADES[id];
    let notice = '';
    updateSave((latest) => {
      if (latest.upgrades.includes(id)) notice = `«${name}» уже куплено`;
      else if (!canBuy(latest, id)) notice = `Не вистачає біомаси: потрібно ${price}, є ${latest.biomass}`;
      else notice = `Куплено: «${name}»`;
      return buy(latest, id);
    });
    this.notice.setText(notice);
    this.refresh();
  }

  private refresh(): void {
    const save = getSave();
    this.biomass.setText(`Біомаса: ${save.biomass}`);
    this.cards.forEach(({ frame, body, footer }, i) => {
      const id = UPGRADE_IDS[i];
      const owned = save.upgrades.includes(id);
      const stroke = i === this.selected ? SELECTED_COLOR : UPGRADES[id].unlocks ? RARE_FRAME_COLOR : FRAME_COLOR;
      frame.setStrokeStyle(i === this.selected ? 3 : 2, stroke);
      footer.setText(owned ? 'Куплено' : `Ціна: ${UPGRADES[id].price}`).setColor(owned ? '#7cfc00' : '#f5a623');
      body.setAlpha(owned || canBuy(save, id) ? 1 : LOCKED_ALPHA);
      frame.setFillStyle(owned ? 0x1d2a1f : 0x22262e, owned || canBuy(save, id) ? 1 : LOCKED_ALPHA);
    });
  }

  private leave(): void {
    if (this.leaving) return;
    this.leaving = true;
    audio().play('ui-click');
    this.scene.start('Menu');
  }
}
