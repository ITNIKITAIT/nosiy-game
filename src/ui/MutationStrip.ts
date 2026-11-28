import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/balance';
import { MUTATIONS } from '../config/mutations';
import { MUTATION_ICONS, mutationIconFrame } from '../config/sprites';
import {
  DISPLAY_FONT, HUD_CARD_GAP, HUD_CARD_ICON_SCALE, HUD_CARD_MARGIN, HUD_CARD_SIZE, HUD_STROKE_PX, TEXT_FONT,
} from '../config/ui';
import type { MutationId, Rarity } from '../logic/types';

const CARD_RADIUS = 4;
const CARD_FILL = 0x161a20;
const CARD_ALPHA = 0.85;
const BORDER: Record<Rarity, number> = { common: 0x565b7a, rare: 0x9b59ff };
const HOVER_BORDER = 0x7cfc00;
const TIP_WIDTH = 300;
const TIP_PAD = 10;
const TIP_GAP = 6;
const TIP_FILL = 0x22262e;
const TIP_LINE = 28;
const RARITY_NAMES: Record<Rarity, string> = { common: 'звичайна', rare: 'рідкісна' };
const RARITY_COLORS: Record<Rarity, string> = { common: '#8a909c', rare: '#9b59ff' };

type Box = { left: number; top: number; right: number; bottom: number };
export type MutationCardView = Box & { id: MutationId; badge: string };
export type MutationTipView = Box & { id: MutationId; name: string; rarity: string; description: string };

export class MutationStrip {
  private readonly frames: Phaser.GameObjects.Graphics;
  private cards: { id: MutationId; x: number; y: number; icon: Phaser.GameObjects.Image; badge: Phaser.GameObjects.Text }[] = [];
  private layoutKey = '';
  private hovered = -1;
  private tipKey = '';
  private readonly tip: Phaser.GameObjects.Container;
  private readonly tipBox: Phaser.GameObjects.Graphics;
  private readonly tipName: Phaser.GameObjects.Text;
  private readonly tipRarity: Phaser.GameObjects.Text;
  private readonly tipText: Phaser.GameObjects.Text;

  constructor(private readonly scene: Phaser.Scene) {
    this.frames = scene.add.graphics();
    this.tipBox = scene.add.graphics();
    this.tipName = scene.add.text(TIP_PAD, TIP_PAD, '', { fontFamily: DISPLAY_FONT, fontSize: '22px', color: '#ffffff' });
    this.tipRarity = scene.add.text(TIP_PAD, TIP_PAD + TIP_LINE, '', { fontFamily: TEXT_FONT, fontSize: '18px' });
    this.tipText = scene.add.text(TIP_PAD, TIP_PAD + 2 * TIP_LINE, '', {
      fontFamily: TEXT_FONT, fontSize: '18px', color: '#c8ccd4', lineSpacing: 4, wordWrap: { width: TIP_WIDTH - 2 * TIP_PAD },
    });
    this.tip = scene.add.container(0, 0, [this.tipBox, this.tipName, this.tipRarity, this.tipText]).setDepth(10).setVisible(false);
  }

  update(ids: readonly MutationId[], right: number, badges: Partial<Record<MutationId, string>>): void {
    const perRow = Math.max(1, Math.floor((right - HUD_CARD_MARGIN + HUD_CARD_GAP) / (HUD_CARD_SIZE + HUD_CARD_GAP)));
    const key = `${ids.join()}|${perRow}`;
    if (key !== this.layoutKey) this.layout(ids, perRow, key);

    const pointer = this.scene.input.activePointer;
    this.hovered = this.scene.input.isOver
      ? this.cards.findIndex(({ x, y }) => pointer.x >= x && pointer.x < x + HUD_CARD_SIZE && pointer.y >= y && pointer.y < y + HUD_CARD_SIZE)
      : -1;

    this.frames.clear();
    this.cards.forEach(({ id, x, y, badge }, i) => {
      this.frames.fillStyle(CARD_FILL, CARD_ALPHA).fillRoundedRect(x, y, HUD_CARD_SIZE, HUD_CARD_SIZE, CARD_RADIUS);
      this.frames.lineStyle(2, i === this.hovered ? HOVER_BORDER : BORDER[MUTATIONS[id].rarity])
        .strokeRoundedRect(x, y, HUD_CARD_SIZE, HUD_CARD_SIZE, CARD_RADIUS);
      badge.setText(badges[id] ?? '');
    });
    this.showTip();
  }

  get view(): { cards: MutationCardView[]; tooltip: MutationTipView | null } {
    const cards = this.cards.map(({ id, x, y, badge }) => ({
      id, left: x, top: y, right: x + HUD_CARD_SIZE, bottom: y + HUD_CARD_SIZE, badge: badge.text,
    }));
    const card = this.cards[this.hovered];
    if (!card || !this.tip.visible) return { cards, tooltip: null };
    const { x, y } = this.tip;
    const { width, height } = this.tipSize();
    return {
      cards,
      tooltip: {
        id: card.id, name: this.tipName.text, rarity: this.tipRarity.text, description: this.tipText.text,
        left: x, top: y, right: x + width, bottom: y + height,
      },
    };
  }

  private layout(ids: readonly MutationId[], perRow: number, key: string): void {
    for (const card of this.cards) {
      card.icon.destroy();
      card.badge.destroy();
    }
    const inset = (HUD_CARD_SIZE - MUTATION_ICONS.size * HUD_CARD_ICON_SCALE) / 2;
    this.cards = ids.map((id, i) => {
      const x = HUD_CARD_MARGIN + (i % perRow) * (HUD_CARD_SIZE + HUD_CARD_GAP);
      const y = GAME_HEIGHT - HUD_CARD_MARGIN - HUD_CARD_SIZE - Math.floor(i / perRow) * (HUD_CARD_SIZE + HUD_CARD_GAP);
      const icon = this.scene.add
        .image(x + inset, y + inset, MUTATION_ICONS.key, mutationIconFrame(id))
        .setOrigin(0, 0)
        .setScale(HUD_CARD_ICON_SCALE);
      const badge = this.scene.add
        .text(x + HUD_CARD_SIZE + 2, y + HUD_CARD_SIZE + 4, '', {
          fontFamily: DISPLAY_FONT, fontSize: '22px', color: '#ffffff', stroke: '#000000', strokeThickness: HUD_STROKE_PX,
        })
        .setOrigin(1, 1);
      return { id, x, y, icon, badge };
    });
    this.layoutKey = key;
  }

  private tipSize(): { width: number; height: number } {
    return { width: TIP_WIDTH, height: this.tipText.y + this.tipText.height + TIP_PAD };
  }

  private showTip(): void {
    const card = this.cards[this.hovered];
    this.tip.setVisible(!!card);
    const key = card ? `${this.hovered}|${this.layoutKey}` : '';
    if (!card || key === this.tipKey) return;
    this.tipKey = key;
    const { name, description, rarity } = MUTATIONS[card.id];
    this.tipName.setText(name);
    this.tipRarity.setText(RARITY_NAMES[rarity]).setColor(RARITY_COLORS[rarity]);
    this.tipText.setText(description);
    const { width, height } = this.tipSize();
    this.tipBox.clear()
      .fillStyle(TIP_FILL, 0.95).fillRect(0, 0, width, height)
      .lineStyle(2, BORDER[rarity]).strokeRect(0, 0, width, height);
    const left = Phaser.Math.Clamp(card.x, HUD_CARD_MARGIN, GAME_WIDTH - HUD_CARD_MARGIN - width);
    this.tip.setPosition(left, Math.max(HUD_CARD_MARGIN, card.y - TIP_GAP - height));
  }
}
