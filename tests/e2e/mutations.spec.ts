import { expect, test, type Page } from '@playwright/test';
import { MUTATIONS } from '../../src/config/mutations';
import type { HostTypeId, MutationId, RoomId } from '../../src/logic/types';
import { getState, nextFrames, waitForPlay, waitForScene } from './helpers';

const RARE_FRAME = 0x9b59ff;

async function startIn(page: Page, roomId: RoomId, mutations: MutationId[]): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  const first = roomId === 'start';
  const route: RoomId[] = first ? ['start', 'lab-a', 'lab-b', 'lab-c', 'lab-boss'] : ['start', roomId, 'lab-c', 'lab-d', 'lab-boss'];
  const roomIndex = first ? 0 : 1;
  await page.evaluate(() => window.__nosiy!.setMeta({ tutorialDone: true }));
  await page.evaluate((opts) => window.__nosiy!.startRun(opts), { route, roomIndex, mutations });
  await waitForScene(page, 'Game');
  await waitForPlay(page);
  expect((await getState(page)).run).toMatchObject({ roomId, mutations });
}

function possess(page: Page, type?: HostTypeId): Promise<void> {
  return page.evaluate((t) => window.__nosiy!.possess(t), type);
}

function advanceTime(page: Page, ms: number): Promise<void> {
  return page.evaluate((ms) => window.__nosiy!.advanceTime(ms), ms);
}

function teleport(page: Page, id: number, x: number, y: number): Promise<void> {
  return page.evaluate(([id, x, y]) => window.__nosiy!.teleport(id, x, y), [id, x, y]);
}

async function enemyHp(page: Page, id: number): Promise<number | undefined> {
  return (await getState(page)).enemies.find((e) => e.id === id)?.hp;
}

async function canvasPoint(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  return { x: box.x + x * scale, y: box.y + y * scale };
}

// Reads the HP in the same task, before a frame of decay changes it.
function killAllAt(page: Page, hp: number): Promise<number> {
  return page.evaluate((hp) => {
    const debug = window.__nosiy!;
    debug.setAvatarHp(hp);
    debug.clearRoom();
    return debug.getState().avatar!.hp;
  }, hp);
}

async function speedWhileHolding(page: Page, key: string): Promise<number> {
  await page.keyboard.down(key);
  await nextFrames(page);
  await nextFrames(page);
  const speed = (await getState(page)).avatar!.speed;
  await page.keyboard.up(key);
  return speed;
}

test('Лють: постріл захопленого тіла завдає на 25% більше урону', async ({ page }) => {
  await startIn(page, 'lab-a', ['rage']);
  await possess(page, 'guard');
  const runnerId = await page.evaluate(() => {
    const debug = window.__nosiy!;
    debug.clearRoom();
    const id = debug.spawnEnemy('runner', 14, 5)!;
    debug.freezeEnemies();
    return id;
  });
  const runner = (await getState(page)).enemies.find((e) => e.id === runnerId)!;
  await teleport(page, (await getState(page)).avatar!.id, runner.x - 150, runner.y);
  const at = await canvasPoint(page, runner.x, runner.y);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => enemyHp(page, runnerId)).toBe(runner.hp - 12.5);
});

test('Швидкі ноги: захоплене тіло на 15% швидше, паразит — ні', async ({ page }) => {
  await startIn(page, 'start', ['swift_legs']);
  await possess(page, 'runner');
  expect(await speedWhileHolding(page, 'a')).toBeCloseTo(220 * 1.15, 0);

  await page.evaluate(() => window.__nosiy!.leaveHost());
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  expect(await speedWhileHolding(page, 'a')).toBeCloseTo(260, 0);
});

test('Холоднокровність: перезарядка стрибка 1.05 с замість 1.5', async ({ page }) => {
  await startIn(page, 'start', ['cold_blood']);
  const s = await getState(page);
  const runner = s.enemies[0];
  await teleport(page, runner.id, s.avatar!.x + 120, s.avatar!.y);
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  await nextFrames(page);
  const at = await canvasPoint(page, s.avatar!.x + 120, s.avatar!.y);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__nosiy!.getState().leapReadyIn > 0);

  const readyIn = (await getState(page)).leapReadyIn;
  expect(readyIn).toBeGreaterThan(900);
  expect(readyIn).toBeLessThanOrEqual(1_050);
});

test('Ненажерливість: кожне вбивство лікує тіло на 10, не вище максимуму', async ({ page }) => {
  await startIn(page, 'lab-a', ['gluttony']);
  await possess(page, 'guard');
  expect(await killAllAt(page, 20)).toBe(40);

  await startIn(page, 'lab-a', ['gluttony']);
  await possess(page, 'guard');
  expect(await killAllAt(page, 50)).toBe(60);
});

test('Кислотна кров: покинуте тіло горить 3 с по 5 урону і може згоріти', async ({ page }) => {
  await startIn(page, 'lab-a', ['acid_blood']);
  await possess(page, 'guard');
  const guardId = (await getState(page)).avatar!.id;
  await page.evaluate(() => {
    window.__nosiy!.leaveHost();
    window.__nosiy!.freezeEnemies();
  });
  const left = (await getState(page)).enemies.find((e) => e.id === guardId)!;
  expect(left.burning).toBe(true);

  await advanceTime(page, 1_000);
  await nextFrames(page);
  expect(await enemyHp(page, guardId)).toBeCloseTo(left.hp - 5);
  await advanceTime(page, 2_000);
  await nextFrames(page);
  expect(await enemyHp(page, guardId)).toBeCloseTo(left.hp - 15);
  expect((await getState(page)).enemies.find((e) => e.id === guardId)!.burning).toBe(false);
  await advanceTime(page, 2_000);
  await nextFrames(page);
  expect(await enemyHp(page, guardId)).toBeCloseTo(left.hp - 15);

  await startIn(page, 'lab-a', ['acid_blood']);
  await possess(page, 'guard');
  const doomedId = (await getState(page)).avatar!.id;
  await page.evaluate(() => {
    window.__nosiy!.setAvatarHp(30);
    window.__nosiy!.leaveHost();
    window.__nosiy!.freezeEnemies();
  });
  await advanceTime(page, 2_000);
  await nextFrames(page);
  expect(await enemyHp(page, doomedId)).toBeUndefined();
});

test('Маріонетка: покинуте тіло 3 с б\'ється за гравця і не тримає двері', async ({ page }) => {
  await startIn(page, 'lab-a', ['puppet']);
  await possess(page, 'guard');
  const puppetId = (await getState(page)).avatar!.id;
  await possess(page, 'guard');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  let s = await getState(page);
  expect(s.puppets.map((p) => p.id)).toEqual([puppetId]);
  expect(s.enemies.map((e) => e.id)).not.toContain(puppetId);

  const target = s.enemies[0];
  await teleport(page, puppetId, target.x - 200, target.y);
  await expect.poll(() => enemyHp(page, target.id), { timeout: 2_000 }).toBeLessThan(60);

  await page.evaluate(() => window.__nosiy!.clearRoom());
  s = await getState(page);
  expect(s.doorOpen).toBe(true);
  expect(s.puppets).toHaveLength(1);

  await advanceTime(page, 3_000);
  await nextFrames(page);
  s = await getState(page);
  expect(s.puppets).toHaveLength(0);
  expect(s.enemies.map((e) => e.id)).toEqual([puppetId]);
});

test('Маріонетка з кислотною кров\'ю: горіння починається, коли тіло стає ворогом', async ({ page }) => {
  await startIn(page, 'lab-a', ['puppet', 'acid_blood']);
  await possess(page, 'guard');
  const puppetId = (await getState(page)).avatar!.id;
  await possess(page, 'guard');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  expect((await getState(page)).puppets[0]).toMatchObject({ id: puppetId, burning: false });

  await advanceTime(page, 3_000);
  await nextFrames(page);
  expect((await getState(page)).enemies.find((e) => e.id === puppetId)).toMatchObject({ burning: true });
});

test('Друга шкіра: перший удар по паразиту ігнорується, другий вбиває', async ({ page }) => {
  await startIn(page, 'start', ['second_skin']);
  expect((await getState(page)).secondSkinReady).toBe(true);
  await page.waitForFunction(() => !window.__nosiy!.getState().secondSkinReady, undefined, { timeout: 10_000 });
  const s = await getState(page);
  expect(s.scene).toBe('Game');
  expect(s.avatar?.type).toBe('parasite');
  await waitForScene(page, 'Result');
  expect((await getState(page)).outcome).toBe('defeat');
});

test('Друга шкіра відновлюється в наступній кімнаті', async ({ page }) => {
  await startIn(page, 'start', ['second_skin']);
  // Frozen in the same frame the skin is spent, so the runner cannot strike again.
  const spent = await page.waitForFunction(() => {
    const debug = window.__nosiy!;
    const s = debug.getState();
    if (s.secondSkinReady) return null;
    debug.freezeEnemies();
    return s;
  }, undefined, { timeout: 10_000 });
  const { avatar } = (await spent.jsonValue())!;
  expect(avatar?.type).toBe('parasite');
  expect(avatar!.invulnerableFor).toBeGreaterThan(0);
  expect(avatar!.invulnerableFor).toBeLessThanOrEqual(300);
  await possess(page, 'runner');
  await page.evaluate(() => window.__nosiy!.enterDoor());
  await page.waitForFunction(() => window.__nosiy!.getState().run?.roomIndex === 1, undefined, { timeout: 10_000 });
  expect((await getState(page)).secondSkinReady).toBe(true);
});

test('Гібрид: атака старого тіла на ПКМ 10 с, без тіла не працює', async ({ page }) => {
  await startIn(page, 'lab-b', ['hybrid']);
  await possess(page, 'guard');
  await possess(page, 'runner');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  let s = await getState(page);
  expect(s.avatar?.type).toBe('runner');
  expect(s.hybrid?.attack).toBe('shoot');
  expect(s.hybrid!.leftMs).toBeGreaterThan(9_000);
  const hybridBadge = async () => (await page.evaluate(() => window.__nosiy!.mutationCards()))!.cards[0].badge;
  await expect.poll(hybridBadge).toMatch(/^(10|9)$/);

  const aim = await canvasPoint(page, s.avatar!.x, s.avatar!.y + 150);
  const fired = s.bulletsFired;
  await page.mouse.click(aim.x, aim.y, { button: 'right' });
  await expect.poll(async () => (await getState(page)).bulletsFired).toBe(fired + 1);

  await advanceTime(page, 10_000);
  await nextFrames(page);
  s = await getState(page);
  expect(s.hybrid).toBeNull();
  await expect.poll(hybridBadge).toBe('');
  await page.mouse.click(aim.x, aim.y, { button: 'right' });
  await nextFrames(page);
  expect((await getState(page)).bulletsFired).toBe(fired + 1);

  await startIn(page, 'lab-b', ['hybrid']);
  await possess(page, 'guard');
  await page.evaluate(() => {
    window.__nosiy!.leaveHost();
    window.__nosiy!.freezeEnemies();
  });
  s = await getState(page);
  expect(s.avatar?.type).toBe('parasite');
  expect(s.hybrid).toBeNull();
  await page.mouse.click(aim.x, aim.y, { button: 'right' });
  await nextFrames(page);
  expect((await getState(page)).bulletsFired).toBe(s.bulletsFired);
});

test('рідкісні мутації мають фіолетову рамку', async ({ page }) => {
  await startIn(page, 'lab-a', []);
  await page.evaluate(() => window.__nosiy!.setRareChance(1));
  await possess(page, 'guard');
  await page.evaluate(() => {
    window.__nosiy!.clearRoom();
    window.__nosiy!.enterDoor();
  });
  await waitForScene(page, 'Mutation');
  const s = await getState(page);
  expect(s.offerRarities).toEqual(['rare', 'rare', 'rare']);
  expect(await page.evaluate(() => window.__nosiy!.cardStrokes())).toEqual([RARE_FRAME, RARE_FRAME, RARE_FRAME]);
});

test('Гібрид не переходить через вихід на E в наступний стрибок без тіла', async ({ page }) => {
  await startIn(page, 'lab-b', ['hybrid']);
  await possess(page, 'guard');
  await possess(page, 'runner');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  expect((await getState(page)).hybrid?.attack).toBe('shoot');

  await page.keyboard.press('e');
  await expect.poll(async () => (await getState(page)).avatar?.type).toBe('parasite');
  const s = await getState(page);
  const medic = s.enemies.find((e) => e.type === 'medic')!;
  await teleport(page, medic.id, s.avatar!.x + 100, s.avatar!.y);
  await nextFrames(page);
  const at = await canvasPoint(page, s.avatar!.x + 100, s.avatar!.y);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await getState(page)).avatar?.type).toBe('medic');
  expect((await getState(page)).hybrid).toBeNull();
});

async function hybridShotFires(page: Page): Promise<void> {
  await possess(page, 'guard');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const s = await getState(page);
  expect(s.hybrid?.attack).toBe('shoot');
  const prevented = await page.evaluate(() => !document.querySelector('canvas')!.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
  ));
  expect(prevented).toBe(true);
  const aim = await canvasPoint(page, s.avatar!.x, s.avatar!.y + 100);
  await page.mouse.click(aim.x, aim.y, { button: 'right' });
  await expect.poll(async () => (await getState(page)).bulletsFired).toBe(s.bulletsFired + 1);
}

test('ПКМ працює і в наступній кімнаті, контекстне меню вимкнене', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({
    route: ['start', 'lab-a', 'lab-c', 'lab-d', 'lab-boss'], roomIndex: 1, mutations: ['hybrid'],
  }));
  await waitForScene(page, 'Game');
  await possess(page, 'guard');
  await hybridShotFires(page);

  await page.evaluate(() => {
    window.__nosiy!.clearRoom();
    window.__nosiy!.enterDoor();
  });
  await waitForScene(page, 'Mutation');
  const offer = (await getState(page)).offer;
  await page.keyboard.press(String(offer.findIndex((id) => id !== 'puppet') + 1));
  await waitForScene(page, 'Game');
  expect((await getState(page)).run).toMatchObject({ roomId: 'lab-c' });
  await hybridShotFires(page);
});

test('усі 12 мутацій видно в HUD картками з підказкою, клік по картці не заважає атаці', async ({ page }) => {
  const all = Object.keys(MUTATIONS) as MutationId[];
  expect(all).toHaveLength(12);
  await startIn(page, 'lab-a', all);
  await possess(page, 'guard');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  await nextFrames(page);
  const { cards, tooltip } = (await page.evaluate(() => window.__nosiy!.mutationCards()))!;
  expect(cards.map((c) => c.id)).toEqual(all);
  expect(tooltip).toBeNull();
  for (const card of cards) {
    expect(card.left).toBeGreaterThanOrEqual(0);
    expect(card.right).toBeLessThanOrEqual(960);
    expect(card.top).toBeGreaterThan(576 / 2);
    expect(card.bottom).toBeLessThanOrEqual(576);
  }

  const last = cards[11];
  const over = await canvasPoint(page, (last.left + last.right) / 2, (last.top + last.bottom) / 2);
  await page.mouse.move(over.x, over.y);
  await expect.poll(async () => (await page.evaluate(() => window.__nosiy!.mutationCards()))!.tooltip?.id).toBe(last.id);
  const tip = (await page.evaluate(() => window.__nosiy!.mutationCards()))!.tooltip!;
  expect(tip).toMatchObject({ name: MUTATIONS[last.id].name, rarity: 'рідкісна', description: MUTATIONS[last.id].description });
  expect(tip.left).toBeGreaterThanOrEqual(0);
  expect(tip.right).toBeLessThanOrEqual(960);
  expect(tip.top).toBeGreaterThanOrEqual(0);
  expect(tip.bottom).toBeLessThanOrEqual(last.top);
  await page.locator('canvas').screenshot({ path: test.info().outputPath('hud-all-mutations.png') });

  const fired = (await getState(page)).bulletsFired;
  await page.mouse.click(over.x, over.y);
  await expect.poll(async () => (await getState(page)).bulletsFired).toBe(fired + 1);

  const away = await canvasPoint(page, 480, 300);
  await page.mouse.move(away.x, away.y);
  await expect.poll(async () => (await page.evaluate(() => window.__nosiy!.mutationCards()))!.tooltip).toBeNull();
});
