import { expect, test, type Page } from '@playwright/test';
import type { HostTypeId } from '../../src/logic/types';
import { getState, waitForPlay, waitForScene } from './helpers';

const RUNNER_CLOSE = 150;

async function startRun(page: Page): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.setMeta({ tutorialDone: true }));
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  await waitForPlay(page);
}

function possess(page: Page, type?: HostTypeId): Promise<void> {
  return page.evaluate((t) => window.__nosiy!.possess(t), type);
}

async function avatarType(page: Page): Promise<HostTypeId | undefined> {
  return (await getState(page)).avatar?.type;
}

async function aimAtRunnerPath(page: Page): Promise<number> {
  const avatar = (await getState(page)).avatar!;
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  await page.mouse.move(box.x + (avatar.x + RUNNER_CLOSE) * scale, box.y + avatar.y * scale);
  return avatar.x;
}

async function waitForRunnerClose(page: Page, slow = false): Promise<void> {
  await page.waitForFunction(({ close, slow }) => {
    const s = window.__nosiy!.getState();
    const runner = s.enemies.find((e) => e.type === 'runner');
    const near = !!s.avatar && !!runner && Math.hypot(runner.x - s.avatar.x, runner.y - s.avatar.y) < close;
    // Phaser steps a 250 ms frame as a normal one, so with slow set a leap spans seconds of wall time.
    if (near && slow) {
      const w = window as unknown as { slowFrames: boolean };
      w.slowFrames = true;
      const burn = () => {
        if (!w.slowFrames) return;
        const start = performance.now();
        while (performance.now() - start < 250);
        requestAnimationFrame(burn);
      };
      requestAnimationFrame(burn);
    }
    return near;
  }, { close: RUNNER_CLOSE, slow }, { timeout: 5_000, polling: 'raf' });
}

function stopSlowFrames(page: Page): Promise<void> {
  return page.evaluate(() => {
    (window as unknown as { slowFrames: boolean }).slowFrames = false;
  });
}

test('стрибок мишею і Space вселяє в бігуна', async ({ page }) => {
  await startRun(page);
  await aimAtRunnerPath(page);
  await waitForRunnerClose(page);
  await page.keyboard.press('Space');
  await expect.poll(() => avatarType(page)).toBe('runner');
});

test('E під час стрибка не викидає з нового тіла', async ({ page }) => {
  await startRun(page);
  await aimAtRunnerPath(page);
  await page.evaluate(() => {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyE') (window as unknown as { leapingAtE: boolean }).leapingAtE = window.__nosiy!.getState().leaping;
    }, true);
  });
  await waitForRunnerClose(page, true);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__nosiy!.getState().leaping);
  await page.keyboard.press('KeyE');
  expect(await page.evaluate(() => (window as unknown as { leapingAtE: boolean }).leapingAtE)).toBe(true);

  await stopSlowFrames(page);
  await expect.poll(() => avatarType(page)).toBe('runner');
  await page.waitForTimeout(300);
  expect(await avatarType(page)).toBe('runner');
});

test('пауза заморожує стрибок', async ({ page }) => {
  await startRun(page);
  await aimAtRunnerPath(page);
  await waitForRunnerClose(page, true);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__nosiy!.getState().leaping);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__nosiy!.getState().paused);

  const frozen = await getState(page);
  expect(frozen.leaping).toBe(true);
  await page.waitForTimeout(1000);
  const later = await getState(page);
  expect(later.leaping).toBe(true);
  expect(later.avatar).toEqual(frozen.avatar);

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__nosiy!.getState().paused);
  expect((await getState(page)).leaping).toBe(true);

  await stopSlowFrames(page);
  await expect.poll(() => avatarType(page)).toBe('runner');
  expect((await getState(page)).leaping).toBe(false);
});

test('Space без цілі нічого не робить', async ({ page }) => {
  await startRun(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  expect(await avatarType(page)).toBe('parasite');
});

test('тіло руйнується з часом', async ({ page }) => {
  await startRun(page);
  await possess(page, 'runner');
  const before = (await getState(page)).avatar!;
  expect(before.type).toBe('runner');
  await page.waitForTimeout(2000);
  const after = (await getState(page)).avatar!;
  expect(after.type).toBe('runner');
  expect(before.hp - after.hp).toBeGreaterThan(2);
});

test('E виходить з тіла', async ({ page }) => {
  await startRun(page);
  await possess(page, 'runner');
  expect(await avatarType(page)).toBe('runner');
  await page.keyboard.press('KeyE');
  await expect.poll(() => avatarType(page)).toBe('parasite');
});

test('E без тіла нічого не ламає', async ({ page }) => {
  await startRun(page);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(200);
  const s = await getState(page);
  expect(s.scene).toBe('Game');
  expect(s.avatar?.type).toBe('parasite');
});

test('тіло зруйнувалося — паразита викидає', async ({ page }) => {
  await startRun(page);
  await possess(page, 'runner');
  expect(await avatarType(page)).toBe('runner');
  await page.evaluate(() => window.__nosiy!.setAvatarHp(0.01));
  await expect.poll(() => avatarType(page), { timeout: 2000, intervals: [50] }).toBe('parasite');
  expect((await getState(page)).scene).toBe('Game');
});
