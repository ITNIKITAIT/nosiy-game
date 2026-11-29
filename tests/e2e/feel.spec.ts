import { expect, test, type Page } from '@playwright/test';
import type { RoomId } from '../../src/logic/types';
import { getState, waitForScene } from './helpers';

const SPAWN = { x: 120, y: 264 };

async function startRoom(page: Page, route: RoomId[], screenShake = true): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(({ route, screenShake }) => {
    const nosiy = window.__nosiy!;
    nosiy.setMeta({ settings: { ...nosiy.getMeta().settings, screenShake } });
    nosiy.startRun({ route });
  }, { route, screenShake });
  await waitForScene(page, 'Game');
}

async function lastMusic(page: Page): Promise<string | undefined> {
  return (await getState(page)).audio.filter((key) => key.startsWith('music-')).pop();
}

test('захоплення тіла грає possess', async ({ page }) => {
  await startRoom(page, ['lab-a', 'lab-boss']);
  await page.evaluate(() => window.__nosiy!.possess('guard'));
  expect((await getState(page)).audio).toContain('possess');
});

test('постріл грає shot', async ({ page }) => {
  await startRoom(page, ['lab-a', 'lab-boss']);
  await page.evaluate(() => {
    window.__nosiy!.possess('guard');
    window.__nosiy!.freezeEnemies();
  });
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => (await getState(page)).bulletsFired).toBeGreaterThan(0);
  expect((await getState(page)).audio).toContain('shot');
});

test('бойова кімната грає music-floor, кімната боса — music-boss', async ({ page }) => {
  await startRoom(page, ['lab-a', 'lab-boss']);
  expect(await lastMusic(page)).toBe('music-floor');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['lab-boss'] }));
  await expect.poll(() => lastMusic(page)).toBe('music-boss');
});

for (const screenShake of [true, false]) {
  test(`удар по гравцю ${screenShake ? 'трясе' : 'не трясе'} екран, як у налаштуваннях`, async ({ page }) => {
    await startRoom(page, ['lab-a', 'lab-boss'], screenShake);
    await page.evaluate((at) => {
      const nosiy = window.__nosiy!;
      nosiy.possess('guard');
      nosiy.freezeEnemies();
      const s = nosiy.getState();
      nosiy.teleport(s.avatar!.id, at.x, at.y);
      nosiy.spawnEnemy('runner', 4, 5);
    }, SPAWN);
    await expect.poll(async () => (await getState(page)).audio, { timeout: 10_000 }).toContain('hurt');
    const { shakeCount } = await getState(page);
    if (screenShake) expect(shakeCount).toBeGreaterThan(0);
    else expect(shakeCount).toBe(0);
  });
}

test('E, натиснута в завмиранні після вбивства, виходить з тіла тільки після нього', async ({ page }) => {
  await startRoom(page, ['lab-a', 'lab-boss']);
  const { start, frames } = await page.evaluate(() => new Promise<{
    start: number; frames: { time: number; type: string }[];
  }>((done) => {
    const d = window.__nosiy!;
    d.possess('guard');
    d.clearRoom();
    const start = d.getState().time;
    for (const type of ['keydown', 'keyup']) {
      window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE', key: 'e', keyCode: 69 }));
    }
    const frames: { time: number; type: string }[] = [];
    const frame = () => {
      const s = d.getState();
      frames.push({ time: s.time, type: s.avatar!.type });
      if (s.avatar!.type === 'parasite' || frames.length > 120) done({ start, frames });
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }));
  expect(frames[0]).toEqual({ time: start, type: 'guard' });
  expect(frames.at(-1)!.type).toBe('parasite');
  for (const f of frames) if (f.type === 'parasite') expect(f.time).toBeGreaterThan(start);
});

test('перемога над босом поверху грає victory один раз', async ({ page }) => {
  await startRoom(page, ['lab-boss']);
  await page.evaluate(() => {
    window.__nosiy!.setEnemyHp('chief', 0);
    window.__nosiy!.possess('chief');
  });
  await waitForScene(page, 'Mutation');
  expect((await getState(page)).audio.filter((key) => key === 'victory')).toHaveLength(1);
});

test('перемога над Директором грає victory один раз', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ floor: 2, route: ['control-boss'] }));
  await waitForScene(page, 'Game');
  await page.evaluate(() => {
    const d = window.__nosiy!;
    for (let i = 0; i < 3; i++) d.breakModule();
    d.setEnemyHp('director', 0);
    d.possess('director');
  });
  await waitForScene(page, 'Result');
  expect((await getState(page)).audio.filter((key) => key === 'victory')).toHaveLength(1);
});
