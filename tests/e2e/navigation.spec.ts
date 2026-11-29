import { expect, test, type Page } from '@playwright/test';
import type { DebugState } from '../../src/debug';
import type { HostTypeId, RoomId } from '../../src/logic/types';
import { getState, waitForScene } from './helpers';

type Point = { x: number; y: number };

const RETURN_STUN_MS = 1000;
const TOUGH_HP = 1e6;
const CORNERS: Point[] = [{ x: 72, y: 72 }, { x: 888, y: 72 }, { x: 72, y: 504 }, { x: 888, y: 504 }];

async function startRoom(page: Page, room: RoomId): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate((route) => window.__nosiy!.startRun({ route }), [room, 'lab-boss'] as RoomId[]);
  await waitForScene(page, 'Game');
}

async function isolate(page: Page, type: HostTypeId, avatarAt: Point, enemyAt: Point): Promise<number> {
  return page.evaluate(({ type, avatarAt, enemyAt, corners, hp, stun }) => {
    const d = window.__nosiy!;
    d.possess(type);
    d.freezeEnemies();
    const id = d.getState().avatar!.id;
    d.leaveHost();
    const s = d.getState();
    d.teleport(s.avatar!.id, avatarAt.x, avatarAt.y);
    d.setAvatarHp(hp);
    d.teleport(id, enemyAt.x, enemyAt.y);
    s.enemies.filter((e) => e.id !== id).forEach((e, i) => d.teleport(e.id, corners[i]!.x, corners[i]!.y));
    d.advanceTime(stun);
    return id;
  }, { type, avatarAt, enemyAt, corners: CORNERS, hp: TOUGH_HP, stun: RETURN_STUN_MS });
}

function waitGameTime(page: Page, until: number): Promise<unknown> {
  return page.waitForFunction((t) => window.__nosiy!.getState().time >= t, until, { polling: 'raf' });
}

function enemy(s: DebugState, id: number): DebugState['enemies'][number] {
  return s.enemies.find((e) => e.id === id)!;
}

test('бігун за колоною обходить її до гравця', async ({ page }) => {
  const avatarAt = { x: 384, y: 330 };
  const behind = { x: 624, y: 330 };
  const reach = 80;
  await startRoom(page, 'lab-d');
  const id = await isolate(page, 'runner', avatarAt, behind);
  const deadline = (await getState(page)).time + 3000;

  const handle = await page.waitForFunction(({ id, reach, deadline }) => {
    const s = window.__nosiy!.getState();
    const runner = s.enemies.find((e) => e.id === id)!;
    const distance = Math.hypot(runner.x - s.avatar!.x, runner.y - s.avatar!.y);
    if (distance < reach) return { reached: true, distance };
    return s.time >= deadline ? { reached: false, distance } : null;
  }, { id, reach, deadline }, { polling: 'raf' });
  expect(await handle.jsonValue()).toMatchObject({ reached: true });
});

test('охоронець без прямої видимості не стріляє, а з нею стріляє', async ({ page }) => {
  const avatarAt = { x: 360, y: 276 };
  const hidden = { x: 648, y: 276 };
  await startRoom(page, 'lab-a');
  const id = await isolate(page, 'guard', avatarAt, hidden);
  const before = await getState(page);

  await page.evaluate(({ id, at }) => {
    const w = window as unknown as { pinned: boolean };
    w.pinned = true;
    const hold = () => {
      if (!w.pinned) return;
      window.__nosiy!.teleport(id, at.x, at.y);
      requestAnimationFrame(hold);
    };
    hold();
  }, { id, at: hidden });
  await waitGameTime(page, before.time + 2000);
  const pinned = await getState(page);
  expect(pinned.bulletsFired).toBe(before.bulletsFired);
  expect(Math.abs(enemy(pinned, id).x - hidden.x)).toBeLessThan(10);

  await page.evaluate(() => {
    (window as unknown as { pinned: boolean }).pinned = false;
  });
  await expect.poll(async () => (await getState(page)).bulletsFired, { timeout: 5000 })
    .toBeGreaterThan(before.bulletsFired);
});

test('двоє ворогів в одній точці розходяться', async ({ page }) => {
  const avatarAt = { x: 120, y: 264 };
  const spot = { x: 120, y: 484 };
  const apart = 2 * 16 * 1.1;
  await startRoom(page, 'lab-a');
  await page.evaluate((hp) => window.__nosiy!.setAvatarHp(hp), TOUGH_HP);
  await waitGameTime(page, 1000);

  const { first, second, deadline } = await page.evaluate(({ avatarAt, spot, far }) => {
    const d = window.__nosiy!;
    const s = d.getState();
    const [first, second, third] = s.enemies;
    d.teleport(s.avatar!.id, avatarAt.x, avatarAt.y);
    d.teleport(first!.id, spot.x, spot.y);
    d.teleport(second!.id, spot.x, spot.y);
    d.teleport(third!.id, far.x, far.y);
    return { first: first!.id, second: second!.id, deadline: s.time + 1000 };
  }, { avatarAt, spot, far: CORNERS[1]! });

  const handle = await page.waitForFunction(({ first, second, apart, deadline }) => {
    const s = window.__nosiy!.getState();
    const a = s.enemies.find((e) => e.id === first)!;
    const b = s.enemies.find((e) => e.id === second)!;
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (distance >= apart) return { apart: true, distance };
    return s.time >= deadline ? { apart: false, distance } : null;
  }, { first, second, apart, deadline }, { polling: 'raf' });
  expect(await handle.jsonValue()).toMatchObject({ apart: true });
});

test('Начальник обходить колони, а не застрягає між колоною і стіною', async ({ page }) => {
  const avatarAt = { x: 72, y: 72 };
  const chiefAt = { x: 840, y: 80 };
  const reach = 300;
  await startRoom(page, 'lab-boss');
  await waitGameTime(page, 1000);
  const deadline = await page.evaluate(({ avatarAt, chiefAt, hp }) => {
    const d = window.__nosiy!;
    d.clearRoom();
    d.setAvatarHp(hp);
    const s = d.getState();
    d.teleport(s.avatar!.id, avatarAt.x, avatarAt.y);
    d.teleport(s.enemies.find((e) => e.type === 'chief')!.id, chiefAt.x, chiefAt.y);
    return s.time + 9000;
  }, { avatarAt, chiefAt, hp: TOUGH_HP });

  const handle = await page.waitForFunction(({ reach, deadline }) => {
    const s = window.__nosiy!.getState();
    const chief = s.enemies.find((e) => e.type === 'chief')!;
    const distance = Math.hypot(chief.x - s.avatar!.x, chief.y - s.avatar!.y);
    if (distance < reach) return { reached: true, distance };
    return s.time >= deadline ? { reached: false, distance, x: chief.x, y: chief.y } : null;
  }, { reach, deadline }, { polling: 'raf' });
  expect(await handle.jsonValue()).toMatchObject({ reached: true });
});

test('маріонетка обходить колону до свого ворога, а не йде до гравця', async ({ page }) => {
  const reach = 60;
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['lab-boss'], mutations: ['puppet'] }));
  await waitForScene(page, 'Game');
  const { puppet, target, deadline } = await page.evaluate(({ corner }) => {
    const d = window.__nosiy!;
    d.clearRoom();
    const puppet = d.spawnEnemy('runner', 5, 3)!;
    const target = d.spawnEnemy('guard', 8, 3)!;
    d.possess('runner');
    d.freezeEnemies();
    d.leaveHost();
    const s = d.getState();
    d.teleport(s.avatar!.id, corner.x, corner.y);
    return { puppet, target, deadline: s.time + 2500 };
  }, { corner: CORNERS[2]! });

  const handle = await page.waitForFunction(({ puppet, target, reach, deadline }) => {
    const s = window.__nosiy!.getState();
    const a = s.puppets.find((p) => p.id === puppet);
    const b = s.enemies.find((e) => e.id === target);
    if (!a || !b) return { reached: false, gone: true };
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (distance < reach) return { reached: true, distance };
    return s.time >= deadline ? { reached: false, distance } : null;
  }, { puppet, target, reach, deadline }, { polling: 'raf' });
  expect(await handle.jsonValue()).toMatchObject({ reached: true });
});
