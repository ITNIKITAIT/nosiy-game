import Phaser from 'phaser';
import { GAME_WIDTH, RARE_CHANCE } from '../config/balance';
import { MUTATIONS } from '../config/mutations';
import { MUTATION_ICONS, mutationIconFrame } from '../config/sprites';
import { DISPLAY_FONT, TEXT_FONT } from '../config/ui';
import { offerMutations, rerollOffer, spendReroll, takeMutation } from '../logic/run';
import type { MutationId, Rarity, RunState } from '../logic/types';
import { audio } from '../systems/Audio';
import { onKeyDown } from './keys';

const CARD_WIDTH = 260;
const CARD_HEIGHT = 270;
const CARD_GAP = 30;
const CARD_TOP = 170;
const ICON_SCALE = 4;
const ICON_TOP = 52;
const NAME_TOP = ICON_TOP + MUTATION_ICONS.size * ICON_SCALE + 12;
const DESCRIPTION_TOP = NAME_TOP + 40;
const CARD_KEYS = ['ONE', 'TWO', 'THREE'];
const FRAME_COLOR = 0x3c424e;
const RARE_FRAME_COLOR = 0x9b59ff;
const HOVER_COLOR = 0x7cfc00;
const GLYPH_SIZE = 8;
const RARITY_GLYPH_COLORS: Record<Rarity, number> = { common: 0x8a909c, rare: RARE_FRAME_COLOR };
const REROLL_Y = CARD_TOP + CARD_HEIGHT + 60;

const rarityOf = (id: MutationId): Rarity => MUTATIONS[id].rarity;

export class MutationScene extends Phaser.Scene {
  offer: MutationId[] = [];
  rareChanceOverride: number | null = null;
  private run!: RunState;
  private rare = false;
  private chosen = false;

  constructor() {
    super('Mutation');
  }

  get rerolls(): number {
    return this.run.rerolls;
  }

  get rareChance(): number {
    return this.rare ? 1 : this.rareChanceOverride ?? RARE_CHANCE;
  }

  init(data: { run: RunState; rare?: boolean; offer?: MutationId[] }): void {
    this.run = data.run;
    this.rare = data.rare ?? false;
    this.offer = data.offer ?? offerMutations(data.run.pool, data.run.mutations, Math.random, 3, rarityOf, this.rareChance);
    this.chosen = false;
  }

  create(): void {
    if (this.offer.length === 0) {
      this.scene.start('Game', { run: this.run });
      return;
    }

    this.add
      .text(GAME_WIDTH / 2, 100, 'Оберіть мутацію', { fontFamily: DISPLAY_FONT, fontSize: '44px', color: '#7cfc00' })
      .setOrigin(0.5);

    const rowWidth = this.offer.length * CARD_WIDTH + (this.offer.length - 1) * CARD_GAP;
    const left = (GAME_WIDTH - rowWidth) / 2;
    this.offer.forEach((id, i) => {
      const x = left + i * (CARD_WIDTH + CARD_GAP);
      const { name, description, rarity } = MUTATIONS[id];
      const frame = rarity === 'rare' ? RARE_FRAME_COLOR : FRAME_COLOR;
      const card = this.add
        .rectangle(x, CARD_TOP, CARD_WIDTH, CARD_HEIGHT, 0x22262e)
        .setOrigin(0, 0)
        .setStrokeStyle(2, frame)
        .setInteractive({ useHandCursor: true });
      card.on('pointerover', () => {
        card.setStrokeStyle(2, HOVER_COLOR);
        audio().play('ui-hover');
      });
      card.on('pointerout', () => card.setStrokeStyle(2, frame));
      card.on('pointerdown', () => this.choose(i));
      if (rarity === 'rare') {
        this.add
          .text(x + CARD_WIDTH - 16, CARD_TOP + 22, 'рідкісна', { fontFamily: TEXT_FONT, fontSize: '18px', color: '#9b59ff' })
          .setOrigin(1, 0);
      }

      const textWidth = CARD_WIDTH - 32;
      const cx = x + CARD_WIDTH / 2;
      this.add.text(x + 16, CARD_TOP + 14, String(i + 1), { fontFamily: DISPLAY_FONT, fontSize: '33px', color: '#f5a623' });
      const glyph = this.add.graphics({ x: x + 50, y: CARD_TOP + 33, fillStyle: { color: RARITY_GLYPH_COLORS[rarity] } });
      if (rarity === 'rare') {
        glyph.fillTriangle(-GLYPH_SIZE, 0, 0, -GLYPH_SIZE, GLYPH_SIZE, 0).fillTriangle(-GLYPH_SIZE, 0, 0, GLYPH_SIZE, GLYPH_SIZE, 0);
      } else {
        glyph.fillCircle(0, 0, GLYPH_SIZE * 0.7);
      }
      this.add.image(cx, CARD_TOP + ICON_TOP, MUTATION_ICONS.key, mutationIconFrame(id)).setOrigin(0.5, 0).setScale(ICON_SCALE);
      this.add
        .text(cx, CARD_TOP + NAME_TOP, name, {
          fontFamily: DISPLAY_FONT, fontSize: '22px', color: '#ffffff', align: 'center', wordWrap: { width: textWidth },
        })
        .setOrigin(0.5, 0);
      this.add
        .text(cx, CARD_TOP + DESCRIPTION_TOP, description, {
          fontFamily: TEXT_FONT, fontSize: '18px', color: '#c8ccd4', align: 'center', lineSpacing: 4, wordWrap: { width: textWidth },
        })
        .setOrigin(0.5, 0);
    });

    const keyboard = this.input.keyboard!;
    CARD_KEYS.forEach((key, i) => keyboard.on(`keydown-${key}`, () => this.choose(i)));

    if (this.run.rerolls > 0) {
      const reroll = this.add
        .text(GAME_WIDTH / 2, REROLL_Y, `Перекинути (R) · ${this.run.rerolls}`, {
          fontFamily: TEXT_FONT, fontSize: '18px', color: '#f5a623',
        })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      reroll.on('pointerover', () => {
        reroll.setColor('#ffffff');
        audio().play('ui-hover');
      });
      reroll.on('pointerout', () => reroll.setColor('#f5a623'));
      reroll.on('pointerdown', () => this.reroll());
      onKeyDown(this, ['R'], () => this.reroll());
    }
  }

  private reroll(): void {
    if (this.chosen || this.run.rerolls <= 0) return;
    this.chosen = true;
    audio().play('ui-click');
    const offer = rerollOffer(this.run.pool, this.run.mutations, this.offer, Math.random, rarityOf, this.rareChance);
    this.scene.restart({ run: spendReroll(this.run), rare: this.rare, offer });
  }

  private choose(index: number): void {
    if (this.chosen || index >= this.offer.length) return;
    this.chosen = true;
    audio().play('mutation-pick');
    this.scene.start('Game', { run: takeMutation(this.run, this.offer[index]) });
  }
}
