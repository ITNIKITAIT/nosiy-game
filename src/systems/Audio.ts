import type Phaser from 'phaser';
import { getSave } from '../storage';

export const SFX_KEYS = [
  'shot', 'melee-hit', 'slam', 'explosion', 'grenade-throw', 'leap', 'possess', 'eject', 'tear', 'hurt', 'death',
  'death-robot', 'door-open', 'ui-click', 'ui-hover', 'mutation-pick', 'boss-phase', 'victory', 'defeat',
] as const;
export type SfxKey = (typeof SFX_KEYS)[number];

export const MUSIC_KEYS = ['music-menu', 'music-floor', 'music-boss'] as const;
export type MusicKey = (typeof MUSIC_KEYS)[number];

const MUSIC_GAIN = 0.55;
const FADE_MS = 400;
const RECENT_LIMIT = 20;
const VOICES_PER_EFFECT = 3;

// Full paths: call before the scene loader sets a path of its own, or it prefixes them.
export function loadAudio(load: Phaser.Loader.LoaderPlugin): void {
  for (const key of SFX_KEYS) load.audio(key, `assets/audio/sfx/${key}.mp3`);
  for (const key of MUSIC_KEYS) {
    const file = `assets/audio/music/${key.replace('music-', '')}`;
    load.audio(key, [`${file}.opus`, `${file}.mp3`]);
  }
}

interface SoundLike {
  readonly isPlaying: boolean;
  play(config?: { volume: number }): boolean;
  setVolume(volume: number): unknown;
  destroy(): void;
}

export interface AudioHost {
  sound: {
    locked: boolean;
    add(key: string, config?: { loop: boolean; volume: number }): SoundLike;
    on(event: 'unlocked', fn: () => void): unknown;
  };
  cache: { audio: { exists(key: string): boolean } };
  loop: { frame: number };
  events: { on(event: 'step', fn: (time: number, delta: number) => void): unknown };
}

interface Track {
  key: MusicKey;
  sound: SoundLike;
  level: number;
  target: 0 | 1;
}

export class Audio {
  private sfxVolume = 0;
  private musicVolume = 0;
  private wanted: MusicKey | null = null;
  private tracks: Track[] = [];
  private frame = -1;
  private readonly playedThisFrame = new Set<SfxKey>();
  private readonly voices = new Map<SfxKey, SoundLike[]>();
  private readonly recent: string[] = [];

  constructor(private readonly game: AudioHost) {
    this.refresh();
    game.events.on('step', (_time, delta) => this.fade(delta));
    game.sound.on('unlocked', () => this.startWanted());
  }

  play(key: SfxKey): void {
    if (this.game.loop.frame !== this.frame) {
      this.frame = this.game.loop.frame;
      this.playedThisFrame.clear();
    }
    if (this.playedThisFrame.has(key)) return;
    this.playedThisFrame.add(key);
    this.remember(key);
    // Effects asked for while locked would all sound at once on the unlock.
    if (this.game.sound.locked || this.sfxVolume === 0 || !this.game.cache.audio.exists(key)) return;
    // sound.play() adds a sound per call; on HTML5 an interrupted one never completes or frees.
    const voices = this.voices.get(key) ?? [];
    this.voices.set(key, voices);
    const free = voices.findIndex((voice) => !voice.isPlaying);
    const voice = free >= 0 ? voices.splice(free, 1)[0]
      : voices.length < VOICES_PER_EFFECT ? this.game.sound.add(key) : voices.shift()!;
    if (voice.play({ volume: this.sfxVolume })) voices.push(voice);
    else voice.destroy();
  }

  music(key: MusicKey | null): void {
    if (key === this.wanted) return;
    this.wanted = key;
    if (key) this.remember(key);
    for (const track of this.tracks) track.target = 0;
    this.startWanted();
  }

  refresh(): void {
    const { settings } = getSave();
    this.sfxVolume = settings.sfxVolume / 100;
    this.musicVolume = (settings.musicVolume / 100) * MUSIC_GAIN;
    for (const track of this.tracks) track.sound.setVolume(track.level * this.musicVolume);
  }

  recentKeys(): string[] {
    return [...this.recent];
  }

  private startWanted(): void {
    const key = this.wanted;
    if (!key || this.game.sound.locked || !this.game.cache.audio.exists(key)) return;
    const existing = this.tracks.find((track) => track.key === key);
    if (existing) {
      existing.target = 1;
      return;
    }
    const sound = this.game.sound.add(key, { loop: true, volume: 0 });
    sound.play();
    this.tracks.push({ key, sound, level: 0, target: 1 });
  }

  private fade(delta: number): void {
    const step = delta / FADE_MS;
    this.tracks = this.tracks.filter((track) => {
      track.level = Math.min(1, Math.max(0, track.level + (track.target ? step : -step)));
      if (track.level === 0 && track.target === 0) {
        track.sound.destroy();
        return false;
      }
      track.sound.setVolume(track.level * this.musicVolume);
      return true;
    });
  }

  private remember(key: string): void {
    this.recent.push(key);
    if (this.recent.length > RECENT_LIMIT) this.recent.shift();
  }
}

let current: Audio | null = null;

export function installAudio(game: AudioHost): void {
  current = new Audio(game);
}

export function audio(): Audio {
  return current!;
}

export function recentAudio(): string[] {
  return audio().recentKeys();
}
