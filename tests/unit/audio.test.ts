import { beforeEach, describe, expect, it } from 'vitest';
import { defaultSave } from '../../src/logic/meta';
import { updateSave } from '../../src/storage';
import { Audio, type AudioHost } from '../../src/systems/Audio';

class FakeSound {
  volume = 0;
  isPlaying = false;
  destroyed = false;
  constructor(readonly key: string, private readonly onPlay: (sound: FakeSound) => boolean) {}
  play(config?: { volume: number }): boolean {
    if (config) this.volume = config.volume;
    this.isPlaying = this.onPlay(this);
    return this.isPlaying;
  }
  setVolume(volume: number): void {
    this.volume = volume;
  }
  destroy(): void {
    this.destroyed = true;
  }
}

function fakeGame(locked = false) {
  const steps: ((time: number, delta: number) => void)[] = [];
  const unlocks: (() => void)[] = [];
  const played: { key: string; volume: number }[] = [];
  const effects: FakeSound[] = [];
  const music: FakeSound[] = [];
  const failing = { next: false };
  const game = {
    sound: {
      locked,
      add: (key: string, config?: { loop: boolean; volume: number }) => {
        const sound = new FakeSound(key, (s) => {
          if (failing.next) {
            failing.next = false;
            return false;
          }
          if (!config?.loop) played.push({ key: s.key, volume: s.volume });
          return true;
        });
        (config?.loop ? music : effects).push(sound);
        return sound;
      },
      on: (_event: 'unlocked', fn: () => void) => unlocks.push(fn),
    },
    cache: { audio: { exists: () => true } },
    loop: { frame: 0 },
    events: { on: (_event: 'step', fn: (time: number, delta: number) => void) => steps.push(fn) },
  } satisfies AudioHost;
  const step = (ms: number) => {
    game.loop.frame++;
    for (const fn of steps) fn(0, ms);
  };
  const unlock = () => {
    game.sound.locked = false;
    for (const fn of unlocks) fn();
  };
  return { game, played, effects, music, failing, step, unlock };
}

describe('Audio', () => {
  beforeEach(() => {
    updateSave(() => ({ ...defaultSave(), settings: { musicVolume: 50, sfxVolume: 80, screenShake: true } }));
  });

  it('грає ефект із гучністю ефектів і раз за кадр на один ключ', () => {
    const { game, played, step } = fakeGame();
    const audio = new Audio(game);
    audio.play('shot');
    audio.play('shot');
    audio.play('hurt');
    expect(played).toEqual([{ key: 'shot', volume: 0.8 }, { key: 'hurt', volume: 0.8 }]);
    step(16);
    audio.play('shot');
    expect(played).toHaveLength(3);
  });

  it('до розблокування мовчить, а музика стартує після нього', () => {
    const { game, played, music, unlock, step } = fakeGame(true);
    const audio = new Audio(game);
    audio.play('ui-hover');
    audio.music('music-menu');
    expect(played).toEqual([]);
    expect(music).toEqual([]);
    unlock();
    expect(music.map((s) => [s.key, s.isPlaying])).toEqual([['music-menu', true]]);
    step(400);
    expect(music[0].volume).toBeCloseTo(0.5 * 0.55);
  });

  it('перехід між треками затухає за 400 мс', () => {
    const { game, music, step } = fakeGame();
    const audio = new Audio(game);
    audio.music('music-menu');
    step(400);
    audio.music('music-floor');
    step(200);
    const [menu, floor] = music;
    expect(menu.volume).toBeCloseTo(0.5 * 0.55 * 0.5);
    expect(floor.volume).toBeCloseTo(0.5 * 0.55 * 0.5);
    step(200);
    expect(menu.destroyed).toBe(true);
    expect(floor.volume).toBeCloseTo(0.5 * 0.55);
    audio.music(null);
    step(400);
    expect(floor.destroyed).toBe(true);
  });

  it('refresh одразу бере нову гучність зі збереження', () => {
    const { game, played, music, step } = fakeGame();
    const audio = new Audio(game);
    audio.music('music-menu');
    step(400);
    updateSave(() => ({ ...defaultSave(), settings: { musicVolume: 100, sfxVolume: 0, screenShake: true } }));
    audio.refresh();
    expect(music[0].volume).toBeCloseTo(0.55);
    audio.play('shot');
    expect(played).toEqual([]);
  });

  it('ефект, що перекриває сам себе, бере не більше трьох звуків і перезапускає найстаріший', () => {
    const { game, played, effects, step } = fakeGame();
    const audio = new Audio(game);
    for (let i = 0; i < 100; i++) {
      audio.play('shot');
      step(16);
    }
    expect(played).toHaveLength(100);
    expect(effects).toHaveLength(3);
    expect(effects.every((s) => !s.destroyed)).toBe(true);
  });

  it('стихлий звук грає знову, а той, що не стартував, знищено', () => {
    const { game, effects, failing, step } = fakeGame();
    const audio = new Audio(game);
    audio.play('shot');
    effects[0].isPlaying = false;
    step(16);
    audio.play('shot');
    expect(effects).toHaveLength(1);

    failing.next = true;
    step(16);
    audio.play('shot');
    expect(effects).toHaveLength(2);
    expect(effects[1].destroyed).toBe(true);
    step(16);
    audio.play('shot');
    expect(effects.filter((s) => !s.destroyed)).toHaveLength(2);
  });

  it('пам’ятає останні ключі, навіть коли звук не грає', () => {
    const { game, step } = fakeGame(true);
    const audio = new Audio(game);
    audio.music('music-menu');
    for (let i = 0; i < 25; i++) {
      audio.play('shot');
      step(16);
    }
    const keys = audio.recentKeys();
    expect(keys).toHaveLength(20);
    expect(keys.every((key) => key === 'shot')).toBe(true);
  });
});
