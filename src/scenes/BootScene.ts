import Phaser from 'phaser';
import { FLOORS } from '../config/floors';
import { ROOM_IDS } from '../config/rooms';
import { createArt, loadArt } from '../config/sprites';
import { FONT_FACES } from '../config/ui';
import { loadAudio } from '../systems/Audio';

const PROP_FRAME = 32;
const FONT_TIMEOUT_MS = 3000;

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  private fonts!: Promise<unknown>;

  preload(): void {
    this.fonts = Promise.race([
      Promise.allSettled(FONT_FACES.map((face) => document.fonts.load(face))),
      new Promise((resolve) => setTimeout(resolve, FONT_TIMEOUT_MS)),
    ]);
    loadAudio(this.load);
    for (const floor of FLOORS) this.load.image(floor.tileset, `assets/tiles/${floor.tileset}.png`);
    this.load.spritesheet('props', 'assets/sprites/props.png', { frameWidth: PROP_FRAME, frameHeight: PROP_FRAME });
    loadArt(this.load);
    this.load.setPath('maps/');
    for (const id of ROOM_IDS) this.load.tilemapTiledJSON(id, `${id}.tmj`);
  }

  create(): void {
    createArt(this);
    void this.fonts.then(() => this.scene.start('Menu'));
  }
}
