import type Phaser from 'phaser';

// Phaser replays its key queue on each DOM key event until frame end: act on each event once.
const handled = new WeakSet<KeyboardEvent>();

export function onKeyDown(scene: Phaser.Scene, keys: string[], action: (event: KeyboardEvent) => void): void {
  for (const key of keys) {
    scene.input.keyboard!.on(`keydown-${key}`, (event: KeyboardEvent) => {
      if (handled.has(event)) return;
      handled.add(event);
      action(event);
    });
  }
}
