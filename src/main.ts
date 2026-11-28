import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from './config/balance';
import { installDebug } from './debug';
import { BootScene } from './scenes/BootScene';
import { CreditsScene } from './scenes/CreditsScene';
import { GameScene } from './scenes/GameScene';
import { HudScene } from './scenes/HudScene';
import { IncubatorScene } from './scenes/IncubatorScene';
import { MenuScene } from './scenes/MenuScene';
import { MutationScene } from './scenes/MutationScene';
import { PauseScene } from './scenes/PauseScene';
import { ResultScene } from './scenes/ResultScene';
import { SettingsScene } from './scenes/SettingsScene';
import { installAudio } from './systems/Audio';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  backgroundColor: '#14161a',
  disableContextMenu: true,
  pixelArt: true,
  scale: {
    parent: 'game',
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
  },
  physics: {
    default: 'arcade',
    arcade: { gravity: { x: 0, y: 0 } },
  },
  scene: [
    BootScene, MenuScene, IncubatorScene, CreditsScene, GameScene, MutationScene, ResultScene, HudScene, PauseScene,
    SettingsScene,
  ],
});

installAudio(game);
installDebug(game);
