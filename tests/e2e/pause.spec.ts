import { expect, test, type Page } from '@playwright/test';
import { getState, waitForPlay, waitForScene } from './helpers';

test('Esc ставить на паузу і знімає її', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  await waitForPlay(page);

  await page.keyboard.press('Escape');
  await waitForScene(page, 'Pause');
  expect((await getState(page)).paused).toBe(true);

  const before = (await getState(page)).avatar!;
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyW');
  expect((await getState(page)).avatar!.y).toBe(before.y);

  await page.keyboard.press('Escape');
  await expect.poll(async () => (await getState(page)).paused).toBe(false);

  await page.keyboard.down('KeyW');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyW');
  expect(before.y - (await getState(page)).avatar!.y).toBeGreaterThan(30);
});

test('пауза не з’їдає невразливість після викиду', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  await page.waitForTimeout(100);

  await page.evaluate(() => {
    window.__nosiy!.possess('runner');
    window.__nosiy!.setAvatarHp(0.01);
  });
  await page.waitForFunction(() => window.__nosiy!.getState().avatar?.type === 'parasite', null, { polling: 'raf' });
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await getState(page)).paused).toBe(true);
  const left = (await getState(page)).avatar!.invulnerableFor;
  expect(left).toBeGreaterThan(500);

  await page.waitForTimeout(1500);
  expect((await getState(page)).avatar!.invulnerableFor).toBe(left);

  await page.keyboard.press('Escape');
  await expect.poll(async () => (await getState(page)).paused).toBe(false);
  expect((await getState(page)).avatar!.invulnerableFor).toBeGreaterThan(left - 300);
});

async function openPause(page: Page): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await waitForScene(page, 'Pause');
}

test('меню паузи: «Продовжити» знімає паузу, Esc у налаштуваннях закриває тільки їх', async ({ page }) => {
  await openPause(page);
  const time = (await getState(page)).time;
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Settings');
  await page.waitForTimeout(300);
  expect((await getState(page)).time).toBe(time);

  await page.keyboard.press('Escape');
  await waitForScene(page, 'Pause');
  expect((await getState(page)).paused).toBe(true);

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  expect((await getState(page)).paused).toBe(false);
  await expect.poll(async () => (await getState(page)).time).toBeGreaterThan(time);
});

test('пауза → «У меню»: забіг рахується, біомаса записується один раз', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['start', 'lab-a'], roomIndex: 1 }));
  await waitForScene(page, 'Game');
  await page.evaluate(() => window.__nosiy!.clearRoom());
  const { runStats } = await getState(page);
  expect(runStats!.kills).toBeGreaterThan(0);
  expect(runStats!.biomass).toBe(runStats!.kills + 3);
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await waitForScene(page, 'Pause');

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Menu');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__nosiy!.getMeta())).toMatchObject({
    biomass: runStats!.biomass, runs: 1, wins: 0, bestFloor: 1,
  });
});
