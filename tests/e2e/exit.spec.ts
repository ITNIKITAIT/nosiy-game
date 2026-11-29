import { expect, test, type Page } from '@playwright/test';
import type { DebugState } from '../../src/debug';
import type { MutationId, RoomId } from '../../src/logic/types';
import { getState, waitForScene } from './helpers';

const ROUTE: RoomId[] = ['lab-b', 'lab-boss'];
const RUNNER_EXIT_DAMAGE = 14;
const DECAY_SLACK = 2;
const BLAST_DAMAGE = 40;
const NEAR = 60;

type Point = { x: number; y: number };
type BodyState = DebugState['enemies'][number];

async function startLab(page: Page, mutations: MutationId[] = [], route = ROUTE): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate((opts) => window.__nosiy!.startRun(opts), { route, mutations });
  await waitForScene(page, 'Game');
}

function enemy(s: DebugState, id: number): BodyState | undefined {
  return s.enemies.find((e) => e.id === id);
}

async function avatarId(page: Page): Promise<number | undefined> {
  return (await getState(page)).avatar?.id;
}

function teleport(page: Page, id: number, at: Point): Promise<void> {
  return page.evaluate(({ id, at }) => window.__nosiy!.teleport(id, at.x, at.y), { id, at });
}

async function leapAt(page: Page, at: Point): Promise<void> {
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  await page.mouse.move(box.x + at.x * scale, box.y + at.y * scale);
  await page.keyboard.press('Space');
}

async function expectNoLeap(page: Page, stayIn: number): Promise<void> {
  await page.waitForTimeout(300);
  const s = await getState(page);
  expect(s.leaping).toBe(false);
  expect(s.avatar?.id).toBe(stayIn);
}

async function walkRight(page: Page, dash: boolean): Promise<number> {
  const before = (await getState(page)).avatar!.x;
  await page.keyboard.down('KeyD');
  if (dash) await page.keyboard.press('Shift');
  await page.waitForTimeout(200);
  await page.keyboard.up('KeyD');
  return (await getState(page)).avatar!.x - before;
}

test('після виходу тіло виживає, повертається до ворогів і стоїть оглушене', async ({ page }) => {
  await startLab(page);
  await page.evaluate(() => {
    window.__nosiy!.possess('runner');
    window.__nosiy!.freezeEnemies();
  });
  const host = (await getState(page)).avatar!;
  expect(host.type).toBe('runner');

  // In the same frame, so the parasite does not shove the body it just left.
  const left = await page.evaluate((x) => {
    const d = window.__nosiy!;
    d.leaveHost();
    const parasite = d.getState().avatar!;
    d.teleport(parasite.id, x, parasite.y);
    return d.getState();
  }, host.x - 150);
  expect(left.avatar?.type).toBe('parasite');
  const back = enemy(left, host.id)!;
  expect(back).toBeDefined();
  expect(Math.abs(back.hp - (host.hp - RUNNER_EXIT_DAMAGE))).toBeLessThanOrEqual(DECAY_SLACK);

  await page.waitForTimeout(500);
  expect(enemy(await getState(page), host.id)).toMatchObject({ x: back.x, y: back.y });

  await expect.poll(async () => {
    const e = enemy(await getState(page), host.id);
    return e ? Math.hypot(e.x - back.x, e.y - back.y) : -1;
  }, { intervals: [50] }).toBeGreaterThan(5);
});

test('E виходить з тіла без вибуху: тіло втрачає 35% і лишається ворогом', async ({ page }) => {
  await startLab(page);
  const total = (await getState(page)).enemies.length;
  await page.evaluate(() => {
    window.__nosiy!.possess('runner');
    window.__nosiy!.freezeEnemies();
  });
  const s = await getState(page);
  const host = s.avatar!;
  const [a, b] = s.enemies;
  await teleport(page, a.id, { x: host.x + NEAR, y: host.y });
  await teleport(page, b.id, { x: host.x, y: host.y + NEAR });

  await page.keyboard.press('KeyE');
  await expect.poll(async () => (await getState(page)).avatar?.type).toBe('parasite');
  const after = await getState(page);
  expect(after.enemies).toHaveLength(total);
  expect(Math.abs(enemy(after, host.id)!.hp - (host.hp - RUNNER_EXIT_DAMAGE))).toBeLessThanOrEqual(DECAY_SLACK);
  expect(enemy(after, a.id)?.hp).toBe(a.hp);
  expect(enemy(after, b.id)?.hp).toBe(b.hp);
});

test('E добиває тіло, в якому лишалося 35% здоров\'я або менше', async ({ page }) => {
  await startLab(page);
  const total = (await getState(page)).enemies.length;
  await page.evaluate(() => {
    window.__nosiy!.possess('runner');
    window.__nosiy!.freezeEnemies();
    window.__nosiy!.setAvatarHp(10);
  });
  const host = (await getState(page)).avatar!;

  await page.keyboard.press('KeyE');
  await expect.poll(async () => (await getState(page)).avatar?.type).toBe('parasite');
  const after = await getState(page);
  expect(after.enemies).toHaveLength(total - 1);
  expect(enemy(after, host.id)).toBeUndefined();
});

test('стрибок перезаряджається 1,5 с', async ({ page }) => {
  await startLab(page);
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const s = await getState(page);
  const start = s.avatar!;
  const [first, second] = s.enemies.filter((e) => e.type === 'runner');
  const firstAt = { x: start.x + 144, y: start.y };
  const secondAt = { x: start.x + 144, y: start.y + 96 };
  await teleport(page, first.id, firstAt);
  await teleport(page, second.id, secondAt);

  await leapAt(page, firstAt);
  await expect.poll(() => avatarId(page), { intervals: [50] }).toBe(first.id);

  await leapAt(page, secondAt);
  await expectNoLeap(page, first.id);

  await page.evaluate(() => window.__nosiy!.advanceTime(1500));
  await leapAt(page, secondAt);
  await expect.poll(() => avatarId(page), { intervals: [50] }).toBe(second.id);
});

test('без тіла стрибок далі, ніж із тіла', async ({ page }) => {
  await startLab(page);
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const s = await getState(page);
  const start = s.avatar!;
  const guard = s.enemies.find((e) => e.type === 'guard')!;
  const runner = s.enemies.find((e) => e.type === 'runner')!;
  const guardAt = { x: start.x + 200, y: start.y };
  await teleport(page, guard.id, guardAt);

  await leapAt(page, guardAt);
  await expect.poll(() => avatarId(page), { intervals: [50] }).toBe(guard.id);
  await page.evaluate(() => window.__nosiy!.advanceTime(1500));

  const host = (await getState(page)).avatar!;
  const far = { x: host.x, y: host.y - 200 };
  await teleport(page, runner.id, far);
  await leapAt(page, far);
  await expectNoLeap(page, guard.id);

  const close = { x: host.x, y: host.y - 150 };
  await teleport(page, runner.id, close);
  await leapAt(page, close);
  await expect.poll(() => avatarId(page), { intervals: [50] }).toBe(runner.id);
});

test('двері лишаються відчиненими, коли покинуте тіло знову ворог', async ({ page }) => {
  await startLab(page);
  await page.evaluate(() => {
    window.__nosiy!.possess('runner');
    window.__nosiy!.clearRoom();
  });
  const cleared = await getState(page);
  expect(cleared.enemies).toHaveLength(0);
  expect(cleared.doorOpen).toBe(true);
  const host = cleared.avatar!;

  await page.evaluate(() => window.__nosiy!.leaveHost());
  const left = await getState(page);
  expect(left.avatar?.type).toBe('parasite');
  expect(left.enemies.map((e) => e.id)).toEqual([host.id]);
  expect(left.doorOpen).toBe(true);

  await page.evaluate(() => window.__nosiy!.enterDoor());
  await waitForScene(page, 'Mutation');
});

test('тіло з попередньої кімнати після виходу стає ворогом нової кімнати', async ({ page }) => {
  await startLab(page, [], ['lab-b', 'lab-a', 'lab-boss']);
  await page.evaluate(() => {
    window.__nosiy!.possess('runner');
    window.__nosiy!.clearRoom();
    window.__nosiy!.enterDoor();
  });
  await waitForScene(page, 'Mutation');
  const offer = (await getState(page)).offer;
  await page.keyboard.press(String(offer.findIndex((id) => id !== 'puppet') + 1));
  await waitForScene(page, 'Game');
  const s = await getState(page);
  expect(s.run?.roomId).toBe('lab-a');
  const host = s.avatar!;
  expect(host.type).toBe('runner');

  await page.evaluate(() => window.__nosiy!.leaveHost());
  const left = await getState(page);
  expect(left.avatar?.type).toBe('parasite');
  expect(left.enemies).toHaveLength(s.enemies.length + 1);
  expect(enemy(left, host.id)?.type).toBe('runner');
});

test('Shift — ривок паразита', async ({ page }) => {
  await startLab(page);
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const start = (await getState(page)).avatar!;
  const walk = await walkRight(page, false);
  await teleport(page, start.id, start);
  const dash = await walkRight(page, true);
  expect(dash).toBeGreaterThan(walk + 40);
});

async function hostBomberBesideShield(page: Page, hp: number): Promise<number> {
  await startLab(page, [], ['barracks-b', 'lab-boss']);
  await page.evaluate(() => window.__nosiy!.possess('bomber'));
  const s = await getState(page);
  const shield = s.enemies.find((e) => e.type === 'shield')!;
  await teleport(page, shield.id, { x: s.avatar!.x - 50, y: s.avatar!.y });
  await page.evaluate((hp) => window.__nosiy!.setAvatarHp(hp), hp);
  return shield.id;
}

async function waitForBareParasite(page: Page): Promise<DebugState> {
  const handle = await page.waitForFunction(() => {
    const s = window.__nosiy!.getState();
    return s.avatar?.type === 'parasite' ? s : null;
  }, undefined, { timeout: 5_000 });
  return (await handle.jsonValue())!;
}

test('захоплений підривник, що згнив, вибухає один раз', async ({ page }) => {
  const shieldId = await hostBomberBesideShield(page, 0.01);
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  expect(enemy(await waitForBareParasite(page), shieldId)?.hp).toBe(100 - BLAST_DAMAGE);
});

test('захоплений підривник, якого вбили, вибухає один раз', async ({ page }) => {
  const shieldId = await hostBomberBesideShield(page, 24);
  const start = (await getState(page)).time;
  const s = await waitForBareParasite(page);
  expect(s.time - start).toBeLessThan(3_000);
  expect(enemy(s, shieldId)?.hp).toBe(100 - BLAST_DAMAGE);
});

async function throughDoor(page: Page): Promise<DebugState> {
  const before = await page.evaluate(() => {
    const d = window.__nosiy!;
    d.clearRoom();
    const s = d.getState();
    d.enterDoor();
    return s;
  });
  await waitForScene(page, 'Mutation');
  const offer = (await getState(page)).offer;
  await page.keyboard.press(String(offer.findIndex((id) => id !== 'puppet') + 1));
  await page.waitForFunction((i) => window.__nosiy!.getState().run?.roomIndex === i + 1, before.run!.roomIndex);
  return before;
}

function expectCarried(after: number, before: number): void {
  expect(after).toBeLessThanOrEqual(before);
  expect(after).toBeGreaterThan(before - 300);
}

test('тіло переносить у наступну кімнату HP, перезарядки здібності й стрибка і час «Гібрида»', async ({ page }) => {
  await startLab(page, ['hybrid'], ['lab-b', 'lab-a', 'lab-c', 'lab-boss']);
  await page.evaluate(() => {
    window.__nosiy!.freezeEnemies();
    window.__nosiy!.possess('guard');
  });
  const s = await getState(page);
  const runner = s.enemies.find((e) => e.type === 'runner')!;
  const runnerAt = { x: s.avatar!.x + 100, y: s.avatar!.y };
  await teleport(page, runner.id, runnerAt);
  await leapAt(page, runnerAt);
  await expect.poll(() => avatarId(page), { intervals: [50] }).toBe(runner.id);

  const left = await throughDoor(page);
  expect(left.leapReadyIn).toBeGreaterThan(0);
  expect(left.hybrid?.attack).toBe('shoot');
  let s2 = await getState(page);
  expect(s2.run?.roomId).toBe('lab-a');
  expect(s2.avatar?.type).toBe('runner');
  expectCarried(s2.avatar!.hp, left.avatar!.hp);
  expectCarried(s2.leapReadyIn, left.leapReadyIn);
  expect(s2.hybrid?.attack).toBe('shoot');
  expectCarried(s2.hybrid!.leftMs, left.hybrid!.leftMs);

  await page.evaluate(() => window.__nosiy!.clearRoom());
  await page.keyboard.press('Shift');
  await expect.poll(async () => (await getState(page)).avatar!.abilityReadyIn).toBeGreaterThan(0);
  const dashed = await throughDoor(page);
  s2 = await getState(page);
  expect(s2.run?.roomId).toBe('lab-c');
  expectCarried(s2.avatar!.abilityReadyIn, dashed.avatar!.abilityReadyIn);
});

test('перезарядка ривка паразита без тіла переходить через двері', async ({ page }) => {
  await startLab(page, [], ['lab-b', 'lab-a', 'lab-boss']);
  await page.evaluate(() => window.__nosiy!.clearRoom());
  await page.keyboard.press('Shift');
  await expect.poll(async () => (await getState(page)).avatar!.abilityReadyIn).toBeGreaterThan(0);
  await page.evaluate(() => window.__nosiy!.advanceTime(600));

  const left = await throughDoor(page);
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const s = await getState(page);
  expect(s.run?.roomId).toBe('lab-a');
  expect(s.avatar?.type).toBe('parasite');
  expect(left.avatar!.abilityReadyIn).toBeLessThan(700);
  expectCarried(s.avatar!.abilityReadyIn, left.avatar!.abilityReadyIn);

  await page.keyboard.press('Shift');
  await page.waitForTimeout(100);
  expect((await getState(page)).avatar!.abilityReadyIn).toBeLessThan(left.avatar!.abilityReadyIn);
});
