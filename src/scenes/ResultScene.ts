import Phaser from 'phaser';
import { GAME_WIDTH } from '../config/balance';
import { FLOORS } from '../config/floors';
import { MUTATIONS } from '../config/mutations';
import { DISPLAY_FONT, TEXT_FONT } from '../config/ui';
import { createRun, runUpgrades } from '../logic/run';
import type { RunState } from '../logic/types';
import { getSave } from '../storage';
import { audio } from '../systems/Audio';
import { onKeyDown } from './keys';

export type Outcome = 'victory' | 'defeat';

export interface ResultData {
  outcome: Outcome;
  run: RunState;
  roomsCleared: number;
  timeSec: number;
  earned: number;
  total: number;
}

const ACTION_Y = 500;
const ACTION_GAP = 260;
const SELECTED = '#7cfc00';
const IDLE = '#c8ccd4';

function formatTime(sec: number): string {
  const total = Math.floor(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export class ResultScene extends Phaser.Scene {
  outcome: Outcome = 'defeat';
  private result!: ResultData;
  private leaving = false;

  constructor() {
    super('Result');
  }

  init(data: ResultData): void {
    this.result = data;
    this.outcome = data.outcome;
    this.leaving = false;
  }

  create(): void {
    const cx = GAME_WIDTH / 2;
    const { run, roomsCleared, timeSec, earned, total } = this.result;
    const victory = this.outcome === 'victory';
    audio().music(null);
    audio().play(victory ? 'victory' : 'defeat');

    this.add
      .text(cx, 90, victory ? 'Перемога' : 'Поразка', {
        fontFamily: DISPLAY_FONT, fontSize: '66px', color: victory ? '#7cfc00' : '#d0021b',
      })
      .setOrigin(0.5);

    const { kills, possessions } = run.counters;
    const stats = [
      `Поверх ${run.floor + 1} · ${FLOORS[run.floor].name}`,
      `Пройдено кімнат: ${roomsCleared}`,
      `Вбивства: ${kills} · Захоплені тіла: ${possessions}`,
      `Час: ${formatTime(timeSec)}`,
    ].join('\n');
    this.add
      .text(cx, 160, stats, { fontFamily: TEXT_FONT, fontSize: '18px', color: '#c8ccd4', align: 'center', lineSpacing: 12 })
      .setOrigin(0.5, 0);

    const mutations = run.mutations.map((id) => MUTATIONS[id].name).join(' · ') || 'немає';
    this.add
      .text(cx, 320, `Мутації: ${mutations}`, {
        fontFamily: TEXT_FONT, fontSize: '18px', color: '#7cfc00', align: 'center', lineSpacing: 4,
        wordWrap: { width: GAME_WIDTH - 120 },
      })
      .setOrigin(0.5, 0);

    this.add
      .text(cx, 420, `Біомаса: +${earned} · усього ${total}`, {
        fontFamily: DISPLAY_FONT, fontSize: '22px', color: '#f5a623',
      })
      .setOrigin(0.5);

    if (victory) {
      this.action(cx, 'Далі (Enter)', ['ENTER'], () => this.leave('Credits'));
    } else {
      this.action(cx - ACTION_GAP / 2, 'Новий забіг (Enter)', ['ENTER'], () => this.leave('Game', {
        run: createRun(Math.random, Date.now(), 0, runUpgrades(getSave(), Math.random)),
      }));
      this.action(cx + ACTION_GAP / 2, 'Меню (M)', ['M'], () => this.leave('Menu'));
    }
  }

  private action(x: number, label: string, keys: string[], run: () => void): void {
    const text = this.add
      .text(x, ACTION_Y, label, { fontFamily: TEXT_FONT, fontSize: '18px', color: IDLE })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    text.on('pointerover', () => {
      text.setColor(SELECTED);
      audio().play('ui-hover');
    });
    text.on('pointerout', () => text.setColor(IDLE));
    text.on('pointerdown', run);
    onKeyDown(this, keys, run);
  }

  private leave(key: 'Game' | 'Menu' | 'Credits', data?: object): void {
    if (this.leaving) return;
    this.leaving = true;
    audio().play('ui-click');
    this.scene.start(key, data);
  }
}
