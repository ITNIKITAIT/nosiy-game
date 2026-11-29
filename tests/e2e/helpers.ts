import type { Page } from '@playwright/test';
import type { DebugState } from '../../src/debug';

export function getState(page: Page): Promise<DebugState> {
  return page.evaluate(() => window.__nosiy!.getState());
}

export async function waitForScene(page: Page, key: DebugState['scene']): Promise<void> {
  await page.waitForFunction((k) => window.__nosiy?.getState().scene === k, key, { timeout: 10_000 });
}

export async function waitForPlay(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__nosiy?.getState().floorTitle === null, undefined, { timeout: 10_000 });
}

export function nextFrames(page: Page): Promise<void> {
  return page.evaluate(() => new Promise<void>((done) => {
    let left = 2;
    let last = window.__nosiy!.getState().time;
    const frame = () => {
      const s = window.__nosiy!.getState();
      // Kill-freeze frames run no decisions: count frames where game time moved, or any off Game.
      if (s.time !== last || s.scene !== 'Game') left--;
      last = s.time;
      if (left <= 0) done();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }));
}
