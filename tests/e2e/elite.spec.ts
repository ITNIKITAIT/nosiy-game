import { expect, test, type Page } from '@playwright/test';
import { getState, waitForScene } from './helpers';

const ELITE_CELL = { col: 5, row: 5 };
const HOST_CELL = { col: 3, row: 5 };
const LANDED = 40;

async function eliteGuardNearSpawn(page: Page, hpFraction: number): Promise<number> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['lab-boss'] }));
  await waitForScene(page, 'Game');
  return page.evaluate(({ cell, hpFraction }) => {
    const d = window.__nosiy!;
    d.clearRoom();
    const id = d.spawnEnemy('guard', cell.col, cell.row, { elite: true })!;
    d.freezeEnemies();
    d.setEnemyHp('guard', hpFraction);
    return id;
  }, { cell: ELITE_CELL, hpFraction });
}

async function leapAt(page: Page, id: number): Promise<void> {
  const target = (await getState(page)).enemies.find((e) => e.id === id)!;
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  await page.mouse.move(box.x + target.x * scale, box.y + target.y * scale);
  await page.keyboard.press('Space');
  await page.waitForFunction(({ to, landed }) => {
    const s = window.__nosiy!.getState();
    return !s.leaping && !!s.avatar && Math.hypot(s.avatar.x - to.x, s.avatar.y - to.y) < landed;
  }, { to: { x: target.x, y: target.y }, landed: LANDED }, { polling: 'raf' });
}

test('еліта зʼявляється з полуторним здоровʼям', async ({ page }) => {
  const id = await eliteGuardNearSpawn(page, 1);
  const elite = (await getState(page)).enemies.find((e) => e.id === id)!;
  expect(elite).toMatchObject({ type: 'guard', elite: true, hp: 90 });
});

test('з тіла в еліту з HP понад 50% вселитися не можна, а перезарядка стрибка повертається', async ({ page }) => {
  const id = await eliteGuardNearSpawn(page, 0.8);
  const host = await page.evaluate((cell) => {
    const d = window.__nosiy!;
    const runner = d.spawnEnemy('runner', cell.col, cell.row)!;
    d.freezeEnemies();
    d.possess('runner');
    return runner;
  }, HOST_CELL);
  expect((await getState(page)).avatar?.id).toBe(host);
  await leapAt(page, id);
  const s = await getState(page);
  expect(s.avatar?.type).toBe('parasite');
  expect(s.leapReadyIn).toBe(0);
  expect(s.enemies.find((e) => e.id === id)).toMatchObject({ elite: true, hp: 72 });
});

test('паразит без тіла вселяється в еліту з будь-яким HP', async ({ page }) => {
  const id = await eliteGuardNearSpawn(page, 0.8);
  await leapAt(page, id);
  const s = await getState(page);
  expect(s.avatar).toMatchObject({ id, type: 'guard', elite: true });
  expect(s.avatar!.hp).toBeGreaterThan(70);
  expect(s.avatar!.hp).toBeLessThanOrEqual(72);
});

test('в еліту з HP 40% вселитися можна, і тіло лишається елітним', async ({ page }) => {
  const id = await eliteGuardNearSpawn(page, 0.4);
  await leapAt(page, id);
  const s = await getState(page);
  expect(s.avatar).toMatchObject({ id, type: 'guard', elite: true });
  expect(s.avatar!.hp).toBeGreaterThan(34);
  expect(s.avatar!.hp).toBeLessThanOrEqual(36);
  expect(s.leapReadyIn).toBeGreaterThan(0);
});

test('в елітного боса вселитися можна тільки без сил, навіть паразитом без тіла', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['lab-boss'] }));
  await waitForScene(page, 'Game');
  const id = await page.evaluate((cell) => {
    const d = window.__nosiy!;
    d.clearRoom();
    const elite = d.spawnEnemy('chief', cell.col, cell.row, { elite: true })!;
    d.freezeEnemies();
    d.setEnemyHp('chief', 0.4);
    return elite;
  }, ELITE_CELL);
  const target = (await getState(page)).enemies.find((e) => e.id === id)!;
  expect(target).toMatchObject({ type: 'chief', elite: true, hp: 180 });

  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  await page.mouse.move(box.x + target.x * scale, box.y + target.y * scale);
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  expect(await getState(page)).toMatchObject({ scene: 'Game', leaping: false, avatar: { type: 'parasite' } });

  await page.evaluate(() => window.__nosiy!.setEnemyHp('chief', 0));
  await page.keyboard.press('Space');
  await waitForScene(page, 'Mutation');
});
