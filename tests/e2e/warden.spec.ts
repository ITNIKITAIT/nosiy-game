import { expect, test, type Page } from '@playwright/test';
import type { DebugState } from '../../src/debug';
import type { HostTypeId } from '../../src/logic/types';
import { getState, waitForScene } from './helpers';

const OPEN = { x: 744, y: 288 };

async function startWardenRoom(page: Page): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ floor: 1, route: ['barracks-boss'] }));
  await waitForScene(page, 'Game');
  expect(await getState(page)).toMatchObject({ floor: 1, run: { roomId: 'barracks-boss' }, bossKind: 'warden' });
}

async function aloneWith(page: Page, host: HostTypeId): Promise<number> {
  await page.evaluate((h) => window.__nosiy!.possess(h), host);
  await page.evaluate(() => window.__nosiy!.clearRoom());
  const s = await getState(page);
  expect(s.avatar?.type).toBe(host);
  const id = s.enemies.find((e) => e.type === 'warden')!.id;
  await page.evaluate(([id, x, y]) => window.__nosiy!.teleport(id, x, y), [id, OPEN.x, OPEN.y]);
  return id;
}

async function alongFacing(page: Page, distance: number): Promise<{ x: number; y: number }> {
  const facing = (await getState(page)).bossFacing!;
  return { x: OPEN.x + Math.cos(facing) * distance, y: OPEN.y + Math.sin(facing) * distance };
}

async function placeAvatar(page: Page, at: { x: number; y: number }): Promise<void> {
  const id = (await getState(page)).avatar!.id;
  await page.evaluate(([id, x, y]) => window.__nosiy!.teleport(id, x, y), [id, at.x, at.y]);
}

async function wardenHp(page: Page): Promise<number> {
  return (await getState(page)).enemies.find((e) => e.type === 'warden')!.hp;
}

function waitGameTime(page: Page, ms: number): Promise<unknown> {
  return page.evaluate((ms) => {
    const until = window.__nosiy!.getState().time + ms;
    return new Promise<void>((done) => {
      const check = () => (window.__nosiy!.getState().time >= until ? done() : requestAnimationFrame(check));
      check();
    });
  }, ms);
}

async function shootAt(page: Page, at: { x: number; y: number }): Promise<void> {
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  const before = (await getState(page)).bulletsFired;
  await page.mouse.click(box.x + at.x * scale, box.y + at.y * scale);
  await page.waitForFunction((b) => window.__nosiy!.getState().bulletsFired > b, before);
  await waitGameTime(page, 400);
}

async function waitForWarning(page: Page, value: boolean): Promise<DebugState> {
  const handle = await page.waitForFunction((v) => {
    const s = window.__nosiy!.getState();
    return s.bossSlamWarning === v ? s : null;
  }, value, { polling: 'raf' });
  return (await handle.jsonValue()) as DebugState;
}

test('броня: постріл спереду не ранить, ззаду ранить', async ({ page }) => {
  await startWardenRoom(page);
  await aloneWith(page, 'guard');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const full = await wardenHp(page);

  await placeAvatar(page, await alongFacing(page, 120));
  await shootAt(page, OPEN);
  expect(await wardenHp(page)).toBe(full);

  await placeAvatar(page, await alongFacing(page, -120));
  await shootAt(page, OPEN);
  expect(await wardenHp(page)).toBe(full - 10);
});

test('броня: вибух спереду не ранить, ззаду ранить', async ({ page }) => {
  await startWardenRoom(page);
  await aloneWith(page, 'bomber');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const full = await wardenHp(page);

  await placeAvatar(page, await alongFacing(page, 80));
  await page.evaluate(() => window.__nosiy!.leaveHost());
  expect(await wardenHp(page)).toBe(full);

  await page.evaluate(() => window.__nosiy!.possess('bomber'));
  expect((await getState(page)).avatar?.type).toBe('bomber');
  await placeAvatar(page, await alongFacing(page, -80));
  await page.evaluate(() => window.__nosiy!.leaveHost());
  expect(await wardenHp(page)).toBe(full - 40);
});

test('повертається повільно: за 0.5 с не встигає розвернутися до цілі за спиною', async ({ page }) => {
  await startWardenRoom(page);
  await aloneWith(page, 'guard');
  await page.waitForFunction(() => window.__nosiy!.getState().time >= 1_000);
  const before = (await getState(page)).bossFacing!;
  await placeAvatar(page, await alongFacing(page, -130));
  await waitGameTime(page, 500);
  const after = (await getState(page)).bossFacing!;
  const turned = Math.abs(Math.atan2(Math.sin(after - before), Math.cos(after - before)));
  expect(turned).toBeGreaterThan(Math.PI / 20);
  expect(turned).toBeLessThan(Math.PI / 6);
});

test('удар по землі: спершу кільце-попередження, через 0.5 с удар', async ({ page }) => {
  await startWardenRoom(page);
  await aloneWith(page, 'guard');
  await placeAvatar(page, await alongFacing(page, 90));
  const warned = await waitForWarning(page, true);
  const slammed = await waitForWarning(page, false);
  expect(slammed.time - warned.time).toBeGreaterThanOrEqual(450);
  expect(warned.avatar!.hp - slammed.avatar!.hp).toBeGreaterThanOrEqual(25);
  expect(warned.avatar!.hp - slammed.avatar!.hp).toBeLessThan(35);
});

test('бачить ціль, але не пролазить прямо — обходить колону, а не стоїть', async ({ page }) => {
  const wardenAt = { x: 606, y: 216 };
  const avatarAt = { x: 360, y: 216 };
  await startWardenRoom(page);
  const id = await page.evaluate(({ wardenAt, avatarAt }) => {
    const d = window.__nosiy!;
    d.possess('guard');
    d.clearRoom();
    d.setAvatarHp(1_000_000);
    const s = d.getState();
    const warden = s.enemies.find((e) => e.type === 'warden')!;
    d.teleport(s.avatar!.id, avatarAt.x, avatarAt.y);
    d.teleport(warden.id, wardenAt.x, wardenAt.y);
    return warden.id;
  }, { wardenAt, avatarAt });
  const start = await getState(page);
  expect(start.time).toBeLessThan(800);
  expect(Math.cos(start.bossFacing!)).toBeCloseTo(-1);

  const handle = await page.waitForFunction(({ id, deadline }) => {
    const s = window.__nosiy!.getState();
    const warden = s.enemies.find((e) => e.id === id)!;
    const distance = Math.hypot(warden.x - s.avatar!.x, warden.y - s.avatar!.y);
    if (distance < 150) return { reached: true, distance };
    return s.time >= deadline ? { reached: false, distance } : null;
  }, { id, deadline: start.time + 8_000 }, { polling: 'raf' });
  expect(await handle.jsonValue()).toMatchObject({ reached: true });
});

test('удар Важкого спереду не ранить і не відштовхує, ззаду ранить і відштовхує', async ({ page }) => {
  await startWardenRoom(page);
  await page.evaluate(() => window.__nosiy!.spawnEnemy('heavy', 14, 8));
  const id = await aloneWith(page, 'heavy');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const full = await wardenHp(page);
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;

  const slamFrom = async (distance: number) => {
    await placeAvatar(page, await alongFacing(page, distance));
    await waitGameTime(page, 50);
    await page.mouse.click(box.x + OPEN.x * scale, box.y + OPEN.y * scale);
    await waitGameTime(page, 1_300);
    const warden = (await getState(page)).enemies.find((e) => e.id === id)!;
    const moved = Math.hypot(warden.x - OPEN.x, warden.y - OPEN.y);
    await page.evaluate(([id, x, y]) => window.__nosiy!.teleport(id, x, y), [id, OPEN.x, OPEN.y]);
    return { hp: warden.hp, moved };
  };

  const front = await slamFrom(90);
  expect(front.hp).toBe(full);
  expect(front.moved).toBeLessThan(1);

  const back = await slamFrom(-90);
  expect(back.hp).toBe(full - 30);
  expect(back.moved).toBeGreaterThan(10);
});

test('без охорони Бронегвардієць кличе щитоносця й підривника', async ({ page }) => {
  await startWardenRoom(page);
  await page.evaluate(() => window.__nosiy!.clearRoom());
  await waitGameTime(page, 50);
  await page.evaluate(() => window.__nosiy!.advanceTime(12_100));
  await expect.poll(async () => (await getState(page)).enemies.map((e) => e.type).sort())
    .toEqual(['bomber', 'shield', 'warden']);
});

test('броня тримає й останній удар: без сил Бронегвардієць падає лише від пострілу ззаду', async ({ page }) => {
  await startWardenRoom(page);
  await aloneWith(page, 'guard');
  await page.evaluate(() => {
    window.__nosiy!.freezeEnemies();
    window.__nosiy!.setEnemyHp('warden', 0.01);
  });
  expect(await wardenHp(page)).toBe(5);

  await placeAvatar(page, await alongFacing(page, 120));
  await shootAt(page, OPEN);
  expect(await wardenHp(page)).toBe(5);
  expect((await getState(page)).bossBar).toMatchObject({ collapsed: false, hint: 'Збийте шкалу' });

  await placeAvatar(page, await alongFacing(page, -120));
  await shootAt(page, OPEN);
  expect(await wardenHp(page)).toBe(0);
  expect((await getState(page)).bossBar).toMatchObject({ collapsed: true, ready: true, hint: 'Вселіться: Space' });
});

test('вселення в Бронегвардійця лише без сил веде на поверх 3', async ({ page }) => {
  await startWardenRoom(page);
  await aloneWith(page, 'guard');
  await page.evaluate(() => window.__nosiy!.setEnemyHp('warden', 0.3));
  await page.evaluate(() => window.__nosiy!.possess('warden'));
  expect((await getState(page)).avatar?.type).toBe('guard');

  await page.evaluate(() => window.__nosiy!.setEnemyHp('warden', 0));
  await page.evaluate(() => window.__nosiy!.possess('warden'));
  await waitForScene(page, 'Mutation');
  expect((await getState(page)).offerRarities).toEqual(['rare', 'rare', 'rare']);
  await page.keyboard.press('1');
  await waitForScene(page, 'Game');
  const s = await getState(page);
  expect(s).toMatchObject({ floor: 2, run: { roomId: 'control-start', roomIndex: 0 } });
  expect(s.avatar?.type).toBe('parasite');
});
