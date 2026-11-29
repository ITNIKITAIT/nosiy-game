import { expect, test, type Page } from '@playwright/test';
import { getState, waitForScene } from './helpers';

async function loseRun(page: Page): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.setMeta({ tutorialDone: true }));
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  await waitForScene(page, 'Result');
}

test('бігун наздоганяє паразита — поразка', async ({ page }) => {
  await loseRun(page);
  expect((await getState(page)).outcome).toBe('defeat');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  const s = await getState(page);
  expect(s.run?.roomIndex).toBe(0);
  expect(s.avatar?.type).toBe('parasite');
});

test('M на екрані результату веде в меню', async ({ page }) => {
  await loseRun(page);
  await page.keyboard.press('KeyM');
  await waitForScene(page, 'Menu');
});
