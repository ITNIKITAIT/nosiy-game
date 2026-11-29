import { expect, test, type Page } from '@playwright/test';
import type { RoomId } from '../../src/logic/types';
import { getState, nextFrames, waitForScene } from './helpers';

async function startIn(page: Page, floor: number, room: RoomId): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(([f, r]) => window.__nosiy!.startRun({ floor: f, route: [r] }), [floor, room] as const);
  await waitForScene(page, 'Game');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  await nextFrames(page);
}

test('the chief bar shows his whole HP, then the collapse countdown that calls for the leap', async ({ page }) => {
  await startIn(page, 0, 'lab-boss');
  const full = (await getState(page)).bossBar;
  expect(full).toMatchObject({
    visible: true, name: 'Начальник охорони', hp: 300, maxHp: 300, ready: false, collapsed: false, collapseLeftMs: 0,
    modules: null,
  });
  expect(full).not.toHaveProperty('threshold');
  expect(full.hint).toBe('Збийте шкалу');

  await page.evaluate(() => window.__nosiy!.setEnemyHp('chief', 0.05));
  await nextFrames(page);
  expect((await getState(page)).bossBar).toMatchObject({ hp: 15, ready: false, collapsed: false, hint: 'Збийте шкалу' });

  await page.evaluate(() => window.__nosiy!.setEnemyHp('chief', 0));
  await nextFrames(page);
  const down = (await getState(page)).bossBar;
  expect(down).toMatchObject({ visible: true, hp: 0, ready: true, collapsed: true, hint: 'Вселіться: Space' });
  expect(down.collapseLeftMs).toBeGreaterThan(3_000);
  expect(down.collapseLeftMs).toBeLessThanOrEqual(4_000);

  await page.evaluate(() => window.__nosiy!.advanceTime(1_000));
  await nextFrames(page);
  const later = (await getState(page)).bossBar;
  expect(later.collapseLeftMs).toBeLessThanOrEqual(down.collapseLeftMs! - 1_000);

  const taken = await page.evaluate(() => {
    window.__nosiy!.possess('chief');
    return window.__nosiy!.getState().avatar?.type;
  });
  expect(taken).toBe('chief');
});

test('the director bar counts his modules, and his core cannot be knocked down while one stands', async ({ page }) => {
  await startIn(page, 2, 'control-boss');
  await page.evaluate(() => window.__nosiy!.setEnemyHp('director', 0));
  await nextFrames(page);
  let bar = (await getState(page)).bossBar;
  expect(bar).toMatchObject({
    visible: true, name: 'Директор лабораторії', hp: 700, maxHp: 700, ready: false, collapsed: false, modules: 3,
  });
  expect(bar.hint).toBe('Зламайте модулі');

  await page.evaluate(() => {
    window.__nosiy!.breakModule();
    window.__nosiy!.breakModule();
    window.__nosiy!.setEnemyHp('director', 0);
  });
  await nextFrames(page);
  bar = (await getState(page)).bossBar;
  expect(bar).toMatchObject({ hp: 700, ready: false, collapsed: false, modules: 1, hint: 'Зламайте модулі' });

  await page.evaluate(() => window.__nosiy!.breakModule());
  await nextFrames(page);
  bar = (await getState(page)).bossBar;
  expect(bar).toMatchObject({ hp: 700, ready: false, collapsed: false, modules: 0, hint: 'Збийте шкалу' });

  await page.evaluate(() => window.__nosiy!.setEnemyHp('director', 0));
  await nextFrames(page);
  bar = (await getState(page)).bossBar;
  expect(bar).toMatchObject({ hp: 0, ready: true, collapsed: true, modules: 0, hint: 'Вселіться: Space' });
});

test('the bar stays hidden in a combat room', async ({ page }) => {
  await startIn(page, 0, 'lab-a');
  expect((await getState(page)).bossBar.visible).toBe(false);
});
