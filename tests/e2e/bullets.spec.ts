import { expect, test, type Page } from '@playwright/test';
import { getState, waitForPlay, waitForScene } from './helpers';

async function guardInEmptyRoom(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => {
    window.__nosiy!.setMeta({ tutorialDone: true });
    window.__nosiy!.startRun({ floor: 0, route: ['lab-a'], roomIndex: 0 });
  });
  await waitForScene(page, 'Game');
  await waitForPlay(page);
  await page.evaluate(() => window.__nosiy!.possess('guard'));
  await page.evaluate(() => window.__nosiy!.clearRoom());
}

async function fireAt(page: Page, x: number, y: number, ms: number): Promise<void> {
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + (x * box.width) / 960, box.y + (y * box.height) / 576);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test('кулі в кут стін не зупиняють гру', async ({ page }) => {
  const errors: string[] = [];
  await guardInEmptyRoom(page, errors);
  const avatar = (await getState(page)).avatar!;
  await page.evaluate(({ id }) => window.__nosiy!.teleport(id, 48 * 3, 48 * 3), avatar);
  await fireAt(page, 48, 48, 1500);
  const before = (await getState(page)).time;
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
  expect((await getState(page)).time).toBeGreaterThan(before);
});
