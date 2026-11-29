import { expect, test, type Page } from '@playwright/test';
import { getState, waitForPlay, waitForScene } from './helpers';

async function startRun(page: Page, menuDelayMs = 0): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.setMeta({ tutorialDone: true }));
  await page.waitForTimeout(menuDelayMs);
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
}

test('Enter починає забіг у стартовій кімнаті', async ({ page }) => {
  await startRun(page);
  const s = await getState(page);
  expect(s.run).toMatchObject({ roomId: 'start', roomIndex: 0 });
  expect(s.avatar?.type).toBe('parasite');
  expect(s.enemies.map((e) => e.type)).toEqual(['runner']);
});

test('W рухає паразита вгору', async ({ page }) => {
  await startRun(page);
  await waitForPlay(page);
  const before = (await getState(page)).avatar!;
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyW');
  const after = (await getState(page)).avatar!;
  expect(before.y - after.y).toBeGreaterThan(30);
});

test('вороги йдуть до гравця після паузи на старті', async ({ page }) => {
  await startRun(page, 1000);
  await waitForPlay(page);
  const before = (await getState(page)).enemies[0];
  await page.waitForTimeout(300);
  expect((await getState(page)).enemies[0].x).toBe(before.x);
  await page.waitForTimeout(1200);
  const after = (await getState(page)).enemies[0];
  expect(after.x).toBeLessThan(before.x);
});
