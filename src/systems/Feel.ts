import type Phaser from 'phaser';
import { DEPTH, SPARK } from '../config/sprites';
import type { Vec2 } from '../logic/types';
import { getSave } from '../storage';

const SHAKES = {
  light: { ms: 80, intensity: 0.004 },
  strong: { ms: 150, intensity: 0.01 },
} as const;
const NEAR_PX = 120;

export class Feel {
  shakes = 0;
  sparkCount = 0;
  private readonly sparks: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly puffs: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(private readonly scene: Phaser.Scene, private readonly getAvatar: () => Vec2) {
    this.sparks = scene.add.particles(0, 0, SPARK.key, {
      emitting: false, speed: { min: 80, max: 220 }, lifespan: { min: 120, max: 220 },
      alpha: { start: 1, end: 0 }, tint: [0xfff2a8, 0xffb13d],
    }).setDepth(DEPTH.effect);
    this.puffs = scene.add.particles(0, 0, SPARK.key, {
      emitting: false, speed: { min: 20, max: 70 }, lifespan: { min: 300, max: 450 },
      scale: { start: 3, end: 1 }, alpha: { start: 0.7, end: 0 }, tint: [0xc8ccd4, 0x8a909c],
    }).setDepth(DEPTH.effect);
  }

  shake(strength: keyof typeof SHAKES): void {
    if (!getSave().settings.screenShake) return;
    const { ms, intensity } = SHAKES[strength];
    this.scene.cameras.main.shake(ms, intensity, strength === 'strong');
    this.shakes++;
  }

  impact(at: Vec2, radius: number): void {
    const avatar = this.getAvatar();
    if (Math.hypot(avatar.x - at.x, avatar.y - at.y) <= radius + NEAR_PX) this.shake('strong');
  }

  spark(at: Vec2): void {
    this.sparks.explode(6, at.x, at.y);
    this.sparkCount++;
  }

  puff(at: Vec2): void {
    this.puffs.explode(10, at.x, at.y);
  }
}
