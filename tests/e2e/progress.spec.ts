import { expect, test, type Page } from '@playwright/test';
import { MUTATIONS } from '../../src/config/mutations';
import type { SaveData } from '../../src/logic/meta';
import type { MutationId, RoomId } from '../../src/logic/types';
import { getState, waitForScene } from './helpers';

const ROUTE: RoomId[] = ['start', 'lab-a', 'lab-b', 'lab-c', 'lab-d', 'lab-boss'];

async function openMenu(page: Page, save: Partial<SaveData> = {}): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate((s) => window.__nosiy!.setMeta(s), save);
}

async function toScreen(page: Page, at: { x: number; y: number }): Promise<[number, number]> {
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  return [box.x + at.x * scale, box.y + at.y * scale];
}

function getMeta(page: Page): Promise<SaveData> {
  return page.evaluate(() => window.__nosiy!.getMeta());
}

async function startMetaRun(page: Page, roomIndex: number, mutations?: MutationId[]): Promise<void> {
  await page.evaluate((opts) => window.__nosiy!.startRun({ ...opts, meta: true }), { route: ROUTE, roomIndex, mutations });
  await waitForScene(page, 'Game');
}

async function toMutationScreen(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__nosiy!.clearRoom();
    window.__nosiy!.enterDoor();
  });
  await waitForScene(page, 'Mutation');
}

test('біомаса після смерті з’являється в «Інкубаторі» і записується один раз', async ({ page }) => {
  await openMenu(page, { biomass: 27 });
  await startMetaRun(page, 1);
  await page.evaluate(() => window.__nosiy!.clearRoom());
  const { runStats } = await getState(page);
  expect(runStats).toEqual({ kills: 3, possessions: 0, biomass: 3 + 3 });

  await page.evaluate(() => window.__nosiy!.spawnEnemy('runner', 4, 5));
  await waitForScene(page, 'Result');
  expect((await getState(page)).outcome).toBe('defeat');
  await page.waitForTimeout(500);
  expect(await getMeta(page)).toMatchObject({ biomass: 33, runs: 1, wins: 0, bestFloor: 1 });

  await page.keyboard.press('KeyM');
  await waitForScene(page, 'Menu');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Incubator');
  await page.keyboard.press('Enter');
  await expect.poll(() => getMeta(page)).toMatchObject({ biomass: 3, upgrades: ['reserve'] });
});

test('куплена рідкісна мутація трапляється в пропозиціях, некуплена — ні', async ({ page }) => {
  await openMenu(page);
  await page.evaluate(() => window.__nosiy!.setRareChance(1));
  await startMetaRun(page, 1);
  await toMutationScreen(page);
  expect((await getState(page)).offerRarities).toEqual(['common', 'common', 'common']);

  await page.evaluate(() => window.__nosiy!.setMeta({ upgrades: ['hybrid'] }));
  await startMetaRun(page, 1);
  await toMutationScreen(page);
  const s = await getState(page);
  expect(s.offer).toContain('hybrid');
  expect(s.offerRarities.filter((r) => r === 'rare')).toHaveLength(1);
});

test('«Запас»: переброс на R дає інші картки і витрачається', async ({ page }) => {
  await openMenu(page, { upgrades: ['reserve'] });
  await startMetaRun(page, 1);
  await toMutationScreen(page);
  const first = await getState(page);
  expect(first.rerolls).toBe(1);

  await page.keyboard.press('KeyR');
  const handle = await page.waitForFunction(() => {
    const s = window.__nosiy!.getState();
    return s.scene === 'Mutation' && s.rerolls === 0 && s.offer.length === 3 ? s.offer : null;
  }, undefined, { timeout: 10_000 });
  const rerolled = (await handle.jsonValue()) as MutationId[];
  for (const id of first.offer) expect(rerolled).not.toContain(id);

  await page.keyboard.press('KeyR');
  await page.waitForTimeout(200);
  expect((await getState(page)).offer).toEqual(rerolled);

  await page.keyboard.press('1');
  await waitForScene(page, 'Game');
  expect((await getState(page)).run?.mutations).toEqual([rerolled[0]]);
  expect((await getState(page)).rerolls).toBe(0);
});

test('«Швидкий старт» і «Стартова мутація» діють у забігу з меню', async ({ page }) => {
  await openMenu(page, { upgrades: ['fast_start', 'starting_mutation'], tutorialDone: true });
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  const s = await getState(page);
  expect(s.run?.mutations).toHaveLength(1);
  const [mutation] = s.run!.mutations;
  expect(MUTATIONS[mutation].rarity).toBe('common');
  expect(s.leapCooldownMs).toBeCloseTo(1300 * (mutation === 'cold_blood' ? 0.7 : 1));

  await page.evaluate(() => window.__nosiy!.startRun({}));
  await waitForScene(page, 'Game');
  expect(await getState(page)).toMatchObject({ leapCooldownMs: 1500, run: { mutations: [] } });
});

test('«Товста шкіра» витрачається першою, «Друга шкіра» лишається; на поверх — один раз', async ({ page }) => {
  await openMenu(page, { upgrades: ['thick_skin'], tutorialDone: true });
  await startMetaRun(page, 0, ['second_skin']);
  expect(await getState(page)).toMatchObject({ thickSkinReady: true, secondSkinReady: true });

  // Frozen in the same frame the skin is spent, so the runner cannot strike again.
  const spent = await page.waitForFunction(() => {
    const debug = window.__nosiy!;
    const s = debug.getState();
    if (s.thickSkinReady) return null;
    debug.freezeEnemies();
    return s;
  }, undefined, { timeout: 10_000 });
  const s = (await spent.jsonValue())!;
  expect(s).toMatchObject({ scene: 'Game', secondSkinReady: true, avatar: { type: 'parasite' } });
  expect(s.avatar!.invulnerableFor).toBeGreaterThan(0);

  await page.evaluate(() => {
    window.__nosiy!.possess('runner');
    window.__nosiy!.enterDoor();
  });
  await page.waitForFunction(() => window.__nosiy!.getState().run?.roomIndex === 1, undefined, { timeout: 10_000 });
  expect(await getState(page)).toMatchObject({ thickSkinReady: false, secondSkinReady: true });
});

test('навчання проходиться в стартовій кімнаті і більше не з’являється', async ({ page }) => {
  await openMenu(page);
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  expect((await getState(page)).tutorialStep).toBe('move');

  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.__nosiy!.getState().tutorialStep === 'leap', undefined, { timeout: 10_000 });
  await page.waitForFunction(() => {
    const s = window.__nosiy!.getState();
    return Math.hypot(s.enemies[0]!.x - s.avatar!.x, s.enemies[0]!.y - s.avatar!.y) < 180;
  }, undefined, { timeout: 10_000, polling: 'raf' });
  await page.keyboard.up('KeyD');
  const runner = (await getState(page)).enemies[0]!;
  await page.mouse.move(...(await toScreen(page, runner)));
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__nosiy!.getState().avatar?.type === 'runner', undefined, { timeout: 10_000 });
  expect((await getState(page)).tutorialStep).toBe('attack');

  const host = (await getState(page)).avatar!;
  await page.evaluate(({ id, x, y }) => window.__nosiy!.teleport(id, x, y), { id: host.id, x: 480, y: 264 });
  await page.mouse.click(...(await toScreen(page, { x: 480, y: 264 })));
  await page.waitForTimeout(300);
  expect((await getState(page)).tutorialStep).toBe('attack');

  await page.mouse.click(...(await toScreen(page, { x: 600, y: 264 })));
  await page.waitForFunction(() => window.__nosiy!.getState().tutorialStep === 'eject', undefined, { timeout: 10_000 });
  expect((await getState(page)).audio).toContain('melee-hit');

  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__nosiy!.getState().tutorialStep === 'door', undefined, { timeout: 10_000 });
  const left = await getState(page);
  expect(left).toMatchObject({ doorOpen: true, avatar: { type: 'parasite' }, enemies: [{ type: 'runner' }] });
  expect((await getMeta(page)).tutorialDone).toBe(false);

  await page.evaluate(() => window.__nosiy!.enterDoor());
  await page.waitForFunction(() => window.__nosiy!.getState().run?.roomIndex === 1, undefined, { timeout: 10_000 });
  expect((await getState(page)).tutorialStep).toBeNull();
  expect((await getMeta(page)).tutorialDone).toBe(true);

  await page.reload();
  await waitForScene(page, 'Menu');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  expect((await getState(page)).run?.roomId).toBe('start');
  expect((await getState(page)).tutorialStep).toBeNull();
});

test('у навчанні бігун не нападає ні до вселення, ні після виходу з нього', async ({ page }) => {
  await openMenu(page);
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  const runner = (await getState(page)).enemies[0];
  await page.evaluate(() => window.__nosiy!.advanceTime(5_000));
  await page.waitForTimeout(500);
  const held = await getState(page);
  expect(held).toMatchObject({ tutorialStep: 'move', floorTitle: null, avatar: { type: 'parasite' } });
  expect(held.enemies).toEqual([expect.objectContaining({ id: runner.id, x: runner.x, y: runner.y })]);

  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__nosiy!.getState().tutorialStep === 'leap', undefined, { timeout: 10_000 });
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(1_500);
  const reading = await getState(page);
  expect(reading).toMatchObject({ scene: 'Game', tutorialStep: 'leap', avatar: { type: 'parasite' } });
  expect(reading.enemies).toEqual([expect.objectContaining({ id: runner.id, x: runner.x, y: runner.y })]);

  await page.evaluate(() => window.__nosiy!.possess('runner'));
  expect((await getState(page)).tutorialStep).toBe('attack');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__nosiy!.getState().avatar?.type === 'parasite', undefined, { timeout: 10_000 });
  await page.waitForTimeout(300);
  const left = (await getState(page)).enemies[0];
  expect(left.id).toBe(runner.id);
  await page.waitForTimeout(2_500);
  const after = await getState(page);
  expect(after).toMatchObject({ scene: 'Game', avatar: { type: 'parasite' } });
  expect(after.enemies).toEqual([expect.objectContaining({ id: runner.id, x: left.x, y: left.y })]);
});

test('навчання не заважає грі: двері без кроків ведуть далі, а навчання з’являється знову', async ({ page }) => {
  await openMenu(page);
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  await page.evaluate(() => window.__nosiy!.possess('runner'));
  await page.waitForFunction(() => window.__nosiy!.getState().tutorialStep === 'attack', undefined, { timeout: 10_000 });
  await page.evaluate(() => window.__nosiy!.enterDoor());
  await page.waitForFunction(() => window.__nosiy!.getState().run?.roomIndex === 1, undefined, { timeout: 10_000 });
  expect((await getMeta(page)).tutorialDone).toBe(false);

  await page.reload();
  await waitForScene(page, 'Menu');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  expect(await getState(page)).toMatchObject({ run: { roomId: 'start' }, tutorialStep: 'move' });
});

test('бігун згнив у навчанні: показано двері, але навчання не пройдене', async ({ page }) => {
  await openMenu(page);
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  await page.evaluate(() => window.__nosiy!.possess('runner'));
  await page.waitForFunction(() => window.__nosiy!.getState().tutorialStep === 'attack', undefined, { timeout: 10_000 });
  await page.evaluate(() => window.__nosiy!.setAvatarHp(0.01));
  await page.waitForFunction(() => window.__nosiy!.getState().avatar?.type === 'parasite', undefined, { timeout: 10_000 });
  expect(await getState(page)).toMatchObject({ tutorialStep: 'door', doorOpen: true, enemies: [] });

  await page.evaluate(() => window.__nosiy!.enterDoor());
  await page.waitForFunction(() => window.__nosiy!.getState().run?.roomIndex === 1, undefined, { timeout: 10_000 });
  expect((await getMeta(page)).tutorialDone).toBe(false);
});
