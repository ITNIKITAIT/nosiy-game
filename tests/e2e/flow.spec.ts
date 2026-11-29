import { expect, test, type Page } from '@playwright/test';
import type { DebugState } from '../../src/debug';
import type { HostTypeId, RoomId } from '../../src/logic/types';
import { getState, nextFrames, waitForScene } from './helpers';

const BOSS_ROUTE: RoomId[] = ['start', 'lab-a', 'lab-b', 'lab-c', 'lab-boss'];

async function startRun(page: Page): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
}

function possess(page: Page, type?: HostTypeId): Promise<void> {
  return page.evaluate((t) => window.__nosiy!.possess(t), type);
}

function teleport(page: Page, id: number, x: number, y: number): Promise<void> {
  return page.evaluate(([id, x, y]) => window.__nosiy!.teleport(id, x, y), [id, x, y]);
}

function advanceTime(page: Page, ms: number): Promise<void> {
  return page.evaluate((ms) => window.__nosiy!.advanceTime(ms), ms);
}

async function enemyTypes(page: Page): Promise<HostTypeId[]> {
  return (await getState(page)).enemies.map((e) => e.type).sort();
}

async function clearBossRoom(page: Page): Promise<void> {
  await page.evaluate(() => window.__nosiy!.clearRoom());
  await nextFrames(page);
}

async function startBossRoom(page: Page): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate((route) => window.__nosiy!.startRun({ route, roomIndex: 4 }), BOSS_ROUTE);
  await waitForScene(page, 'Game');
  expect((await getState(page)).run).toMatchObject({ roomId: 'lab-boss' });
}

async function faceChiefAlone(page: Page, distance: number): Promise<void> {
  await possess(page, 'guard');
  await clearBossRoom(page);
  const s = await getState(page);
  const chief = s.enemies.find((e) => e.type === 'chief')!;
  await page.evaluate(([id, x, y]) => window.__nosiy!.teleport(id, x, y), [s.avatar!.id, chief.x - distance, chief.y]);
}

function setChiefHp(page: Page, fraction: number): Promise<void> {
  return page.evaluate((f) => window.__nosiy!.setEnemyHp('chief', f), fraction);
}

// Polled every frame: a slower poll can miss a whole 0.4 s charge.
async function waitForFlag(page: Page, flag: 'bossTelegraphing' | 'bossCharging', value = true): Promise<DebugState> {
  const handle = await page.waitForFunction(([f, v]) => {
    const s = window.__nosiy!.getState();
    return s[f] === v ? s : null;
  }, [flag, value] as const);
  return (await handle.jsonValue()) as DebugState;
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

async function mouseAt(page: Page, at: { x: number; y: number }): Promise<void> {
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  await page.mouse.move(box.x + at.x * scale, box.y + at.y * scale);
}

function chiefOf(s: DebugState): DebugState['enemies'][number] {
  return s.enemies.find((e) => e.type === 'chief')!;
}

async function nextVolley(page: Page): Promise<number> {
  const before = (await getState(page)).bulletsFired;
  const after = await page.waitForFunction((b) => {
    const fired = window.__nosiy!.getState().bulletsFired;
    return fired > b ? fired : 0;
  }, before);
  return (await after.jsonValue()) - before;
}

async function nextRoom(page: Page): Promise<void> {
  const index = (await getState(page)).run!.roomIndex;
  await page.evaluate(() => window.__nosiy!.enterDoor());
  const handle = await page.waitForFunction((i) => {
    const s = window.__nosiy!.getState();
    return s.scene === 'Mutation' || (s.scene === 'Game' && s.run?.roomIndex === i + 1) ? s.scene : null;
  }, index, { timeout: 10_000 });
  if ((await handle.jsonValue()) === 'Mutation') {
    await page.keyboard.press('1');
    await page.waitForFunction((i) => window.__nosiy!.getState().run?.roomIndex === i + 1, index, { timeout: 10_000 });
  }
}

test('захоплення останнього ворога відчиняє двері', async ({ page }) => {
  await startRun(page);
  expect((await getState(page)).doorOpen).toBe(false);
  await possess(page, 'runner');
  const s = await getState(page);
  expect(s.avatar?.type).toBe('runner');
  expect(s.enemies).toHaveLength(0);
  expect(s.doorOpen).toBe(true);
});

test('після стартової кімнати вибору немає, тіло переходить далі', async ({ page }) => {
  await startRun(page);
  const start = await getState(page);
  expect(start).toMatchObject({ floor: 0, floorTitle: 'Поверх 1 · Лабораторія' });
  expect(start.run).toMatchObject({ roomId: 'start', roomIndex: 0 });
  await possess(page, 'runner');
  const hp = (await getState(page)).avatar!.hp;
  await page.evaluate(() => window.__nosiy!.enterDoor());
  await page.waitForFunction(() => window.__nosiy!.getState().run?.roomIndex === 1, undefined, { timeout: 10_000 });
  const s = await getState(page);
  expect(s.scene).toBe('Game');
  expect(s.run?.mutations).toEqual([]);
  expect(s.floorTitle).toBeNull();
  expect(s.avatar?.type).toBe('runner');
  expect(s.avatar!.hp).toBeLessThanOrEqual(hp);
  expect(s.avatar!.hp).toBeGreaterThan(0);
});

test('бойова кімната → вибір мутації → наступна кімната з тим самим тілом', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate((route) => window.__nosiy!.startRun({ route, roomIndex: 1 }), BOSS_ROUTE);
  await waitForScene(page, 'Game');
  await possess(page, 'guard');
  await page.evaluate(() => window.__nosiy!.clearRoom());
  const hp = (await getState(page)).avatar!.hp;
  await page.evaluate(() => window.__nosiy!.enterDoor());
  await waitForScene(page, 'Mutation');
  expect((await getState(page)).offer).toHaveLength(3);

  await page.keyboard.press('1');
  await waitForScene(page, 'Game');
  const s = await getState(page);
  expect(s.run).toMatchObject({ roomIndex: 2 });
  expect(s.run?.mutations).toHaveLength(1);
  expect(s.avatar?.type).toBe('guard');
  expect(s.avatar!.hp).toBeLessThanOrEqual(hp);
  expect(s.avatar!.hp).toBeGreaterThan(0);
});

test('бос поверху 1 → рідкісні мутації → напис поверху 2 → старт без тіла', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ floor: 0, roomIndex: 5 }));
  await waitForScene(page, 'Game');
  expect(await getState(page)).toMatchObject({ floor: 0, run: { roomId: 'lab-boss' }, floorTitle: null });
  await possess(page, 'guard');
  await clearBossRoom(page);
  await setChiefHp(page, 0);
  await possess(page, 'chief');
  await waitForScene(page, 'Mutation');
  expect((await getState(page)).offerRarities).toEqual(['rare', 'rare', 'rare']);

  await page.keyboard.press('1');
  await waitForScene(page, 'Game');
  const s = await getState(page);
  expect(s).toMatchObject({ floor: 1, floorTitle: 'Поверх 2 · Казарми', leapReadyIn: 0 });
  expect(s.run).toMatchObject({ roomId: 'barracks-start', roomIndex: 0 });
  expect(s.run?.mutations).toHaveLength(1);
  expect(s.avatar?.type).toBe('parasite');
  expect(s.enemies.map((e) => e.type)).toEqual(['runner']);

  await page.keyboard.press('Escape');
  await expect.poll(async () => (await getState(page)).paused).toBe(true);
  await page.waitForTimeout(1_700);
  expect((await getState(page)).floorTitle).toBe('Поверх 2 · Казарми');
  await page.keyboard.press('Escape');
  await advanceTime(page, 1_500);
  await nextFrames(page);
  expect((await getState(page)).floorTitle).toBeNull();
});

test('напис поверху йде перед грою: під ним ніхто не рухається, пільга кімнати — після нього', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ floor: 1 }));
  await waitForScene(page, 'Game');
  const start = await getState(page);
  expect(start).toMatchObject({ floorTitle: 'Поверх 2 · Казарми', run: { roomId: 'barracks-start' } });
  const at = (s: DebugState) => [s.avatar!.x, s.avatar!.y, ...s.enemies.flatMap((e) => [e.x, e.y])];

  await page.keyboard.down('KeyD');
  await page.keyboard.press('Shift');
  await page.waitForTimeout(500);
  const under = await getState(page);
  expect(under.time).toBeGreaterThan(start.time);
  expect(under.floorTitle).toBe('Поверх 2 · Казарми');
  expect(at(under)).toEqual(at(start));
  expect(under.avatar!.abilityReadyIn).toBe(0);

  await page.evaluate(() => window.__nosiy!.advanceTime(1_500 - window.__nosiy!.getState().time));
  const moved = await page.waitForFunction((x) => {
    const s = window.__nosiy!.getState();
    return s.avatar!.x > x + 30 ? s : null;
  }, start.avatar!.x, { timeout: 5_000, polling: 'raf' });
  const after = (await moved.jsonValue())!;
  await page.keyboard.up('KeyD');
  expect(after.floorTitle).toBeNull();
  expect(after.time).toBeLessThan(1_500 + 800);
  expect(after.avatar!.abilityReadyIn).toBe(0);
  expect(after.enemies.map((e) => [e.x, e.y])).toEqual(start.enemies.map((e) => [e.x, e.y]));
});

test('повний забіг: 3 поверхи, 18 кімнат, перемога після боса третього поверху', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.setMeta({ upgrades: ['acid_blood', 'puppet', 'second_skin', 'hybrid'] }));
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  for (let floor = 0; floor < 2; floor++) {
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => window.__nosiy!.clearRoom());
      expect((await getState(page)).doorOpen).toBe(true);
      await nextRoom(page);
    }
    const bossKind: HostTypeId = floor === 0 ? 'chief' : 'warden';
    expect(await getState(page)).toMatchObject({ floor, run: { roomIndex: 5 }, bossKind });
    await clearBossRoom(page);
    await page.evaluate((b) => window.__nosiy!.setEnemyHp(b, 0), bossKind);
    await possess(page, bossKind);
    await waitForScene(page, 'Mutation');
    await page.keyboard.press('1');
    await page.waitForFunction((f) => window.__nosiy!.getState().floor === f + 1, floor, { timeout: 10_000 });
    const next = await getState(page);
    expect(next.run).toMatchObject({ roomIndex: 0 });
    expect(next.avatar?.type).toBe('parasite');
  }
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => window.__nosiy!.clearRoom());
    await nextRoom(page);
  }
  const boss = await getState(page);
  expect(boss).toMatchObject({ floor: 2, run: { roomId: 'control-boss', roomIndex: 5 } });
  expect(boss.run?.mutations).toHaveLength(12);

  await clearBossRoom(page);
  const cleared = await getState(page);
  expect(cleared.scene).toBe('Game');
  expect(cleared.enemies.map((e) => e.type)).toEqual(['director']);

  await possess(page, 'director');
  expect((await getState(page)).avatar?.type).not.toBe('director');

  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) window.__nosiy!.breakModule();
  });
  await nextFrames(page);
  await advanceTime(page, 11_500);
  await page.evaluate(() => window.__nosiy!.setEnemyHp('director', 0));
  const before = (await getState(page)).runStats!;
  expect(before.biomass).toBe(before.kills + 12 * 3 + 2 * 15);
  await possess(page, 'director');
  await waitForScene(page, 'Result');
  await page.waitForTimeout(300);
  const s = await getState(page);
  expect(s.scene).toBe('Result');
  expect(s.outcome).toBe('victory');
  expect(await page.evaluate(() => window.__nosiy!.getMeta())).toMatchObject({
    biomass: before.biomass + 15, runs: 1, wins: 1, bestFloor: 3,
  });

  await page.keyboard.press('Enter');
  await waitForScene(page, 'Credits');
  await page.keyboard.press('Escape');
  await waitForScene(page, 'Menu');
});

test('Начальник на нулі падає без сил, урону не отримує, і стрибок у нього проходить поверх', async ({ page }) => {
  await startBossRoom(page);
  await faceChiefAlone(page, 150);
  await page.evaluate(() => {
    window.__nosiy!.freezeEnemies();
    window.__nosiy!.setAvatarHp(1_000);
  });
  await setChiefHp(page, 0.05);
  const chief = chiefOf(await getState(page));
  expect(chief.hp).toBe(15);

  await mouseAt(page, chief);
  await page.mouse.down();
  await page.waitForFunction(() => window.__nosiy!.getState().bossBar.collapsed === true, undefined, { timeout: 5_000 });
  const fired = (await getState(page)).bulletsFired;
  await page.waitForFunction((f) => window.__nosiy!.getState().bulletsFired >= f + 3, fired, { timeout: 5_000 });
  await page.mouse.up();
  await waitGameTime(page, 300);
  const down = await getState(page);
  expect(chiefOf(down).hp).toBe(0);
  expect(down.bossBar).toMatchObject({ collapsed: true, ready: true, hint: 'Вселіться: Space' });

  await page.keyboard.press('Space');
  await waitForScene(page, 'Mutation');
  expect((await getState(page)).offerRarities).toEqual(['rare', 'rare', 'rare']);
});

test('не встигли вселитися — Начальник підводиться з 30% і б\'ється далі, а стрибок у нього на ногах не діє', async ({ page }) => {
  await startBossRoom(page);
  await faceChiefAlone(page, 340);
  await page.evaluate(() => window.__nosiy!.setAvatarHp(1_000));
  await setChiefHp(page, 0);
  await nextFrames(page);
  const down = await getState(page);
  expect(chiefOf(down).hp).toBe(0);
  expect(down.bossBar).toMatchObject({ collapsed: true, hint: 'Вселіться: Space' });

  await waitGameTime(page, 1_500);
  const lying = await getState(page);
  expect(lying.bulletsFired).toBe(down.bulletsFired);
  expect([chiefOf(lying).x, chiefOf(lying).y]).toEqual([chiefOf(down).x, chiefOf(down).y]);
  expect(lying.bossBar.collapsed).toBe(true);

  await page.keyboard.press('Escape');
  await expect.poll(async () => (await getState(page)).paused).toBe(true);
  // The bar is what the HUD drew last frame: one more frame and it shows the paused time.
  await nextFrames(page);
  const paused = (await getState(page)).bossBar.collapseLeftMs!;
  await page.waitForTimeout(1_000);
  expect((await getState(page)).bossBar.collapseLeftMs).toBe(paused);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await getState(page)).paused).toBe(false);

  await advanceTime(page, 4_000);
  await nextFrames(page);
  const up = await getState(page);
  expect(chiefOf(up).hp).toBe(90);
  expect(up.bossBar).toMatchObject({ collapsed: false, ready: false, hp: 90, hint: 'Збийте шкалу' });
  expect(up.bossPhase).toBe(3);
  expect(await nextVolley(page)).toBe(5);

  const s = await getState(page);
  const chief = chiefOf(s);
  await teleport(page, s.avatar!.id, chief.x - 100, chief.y);
  await mouseAt(page, chief);
  await page.keyboard.press('Space');
  await nextFrames(page);
  expect(await getState(page)).toMatchObject({ scene: 'Game', leaping: false, avatar: { type: 'guard' }, leapReadyIn: 0 });
});

test('бос викликає підкріплення, коли охорони немає', async ({ page }) => {
  await startBossRoom(page);
  await clearBossRoom(page);
  expect(await enemyTypes(page)).toEqual(['chief']);

  await advanceTime(page, 11_000);
  await nextFrames(page);
  expect(await enemyTypes(page)).toEqual(['chief']);

  await advanceTime(page, 1_100);
  await expect.poll(() => enemyTypes(page)).toEqual(['chief', 'guard', 'runner']);
});

test('фази боса: 3 кулі, на половині здоров\'я 5, після лікування до 0.7 знову 3', async ({ page }) => {
  await startBossRoom(page);
  await faceChiefAlone(page, 340);
  expect(await nextVolley(page)).toBe(3);

  await setChiefHp(page, 0.5);
  expect((await getState(page)).bossPhase).toBe(2);
  expect(await nextVolley(page)).toBe(5);

  await setChiefHp(page, 0.7);
  expect((await getState(page)).bossPhase).toBe(1);
  expect(await nextVolley(page)).toBe(3);
});

test('фаза 3: попередження і ривок через 4–5 с ігрового часу', async ({ page }) => {
  await startBossRoom(page);
  await faceChiefAlone(page, 340);
  await setChiefHp(page, 0.3);
  await nextFrames(page);
  const start = await getState(page);
  expect(start.bossPhase).toBe(3);

  await advanceTime(page, 3_500);
  await nextFrames(page);
  expect(await getState(page)).toMatchObject({ bossTelegraphing: false, bossCharging: false });

  await advanceTime(page, 500);
  await waitForFlag(page, 'bossTelegraphing');
  const charging = await waitForFlag(page, 'bossCharging');
  expect(charging.time - start.time).toBeGreaterThanOrEqual(4_000);
  expect(charging.time - start.time).toBeLessThanOrEqual(5_000);

  await setChiefHp(page, 0.7);
  await nextFrames(page);
  expect(await getState(page)).toMatchObject({ bossPhase: 1, bossTelegraphing: false, bossCharging: false });
});

test('ривок, що дістав гравця, знімає 20 здоров\'я один раз', async ({ page }) => {
  await startBossRoom(page);
  await faceChiefAlone(page, 110);
  await page.evaluate(() => window.__nosiy!.setAvatarHp(1_000));
  await setChiefHp(page, 0.3);
  await nextFrames(page);
  await advanceTime(page, 4_000);

  const drops = await page.evaluate(() => new Promise<number[]>((done) => {
    const debug = window.__nosiy!;
    const found: number[] = [];
    let last = debug.getState().avatar!.hp;
    let charged = false;
    const frame = () => {
      const s = debug.getState();
      if (s.bossCharging && last - s.avatar!.hp > 1) found.push(last - s.avatar!.hp);
      last = s.avatar!.hp;
      if (s.bossCharging) charged = true;
      else if (charged) return done(found);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }));
  expect(drops).toHaveLength(1);
  expect(drops[0]).toBeCloseTo(20, 0);
  expect((await getState(page)).avatar?.type).toBe('guard');
});

test('ривок елітного Начальника знімає на п\'яту більше — 24', async ({ page }) => {
  const chiefAt = { col: 16, row: 2 };
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['lab-a', 'lab-boss'] }));
  await waitForScene(page, 'Game');
  await page.evaluate(({ col, row }) => {
    const d = window.__nosiy!;
    d.possess('guard');
    d.clearRoom();
    d.spawnEnemy('chief', col, row, { elite: true });
    d.setAvatarHp(1_000);
    d.teleport(d.getState().avatar!.id, (col + 0.5) * 48 - 110, (row + 0.5) * 48);
    d.setEnemyHp('chief', 0.3);
  }, chiefAt);
  await nextFrames(page);
  expect((await getState(page)).enemies.map((e) => [e.type, e.elite])).toEqual([['chief', true]]);
  expect((await getState(page)).bossPhase).toBe(3);
  await advanceTime(page, 4_000);

  const drops = await page.evaluate(() => new Promise<number[]>((done) => {
    const debug = window.__nosiy!;
    const found: number[] = [];
    let last = debug.getState().avatar!.hp;
    let charged = false;
    const frame = () => {
      const s = debug.getState();
      if (s.bossCharging && last - s.avatar!.hp > 1) found.push(last - s.avatar!.hp);
      last = s.avatar!.hp;
      if (s.bossCharging) charged = true;
      else if (charged) return done(found);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }));
  expect(drops).toHaveLength(1);
  expect(drops[0]).toBeCloseTo(24, 0);
});

test('стіна обриває ривок, наступне попередження за розкладом', async ({ page }) => {
  await startBossRoom(page);
  await possess(page, 'guard');
  await clearBossRoom(page);
  const s0 = await getState(page);
  const chiefId = s0.enemies.find((e) => e.type === 'chief')!.id;
  const avatarId = s0.avatar!.id;
  await page.evaluate(() => window.__nosiy!.setAvatarHp(1_000));
  await setChiefHp(page, 0.3);
  await nextFrames(page);
  await page.evaluate(([chief, avatar]) => {
    window.__nosiy!.teleport(chief, 744, 168);
    window.__nosiy!.teleport(avatar, 500, 168);
    window.__nosiy!.advanceTime(4_000);
  }, [chiefId, avatarId]);
  const telegraph = await waitForFlag(page, 'bossTelegraphing');
  const charge = await waitForFlag(page, 'bossCharging');
  const after = await waitForFlag(page, 'bossCharging', false);
  const chief = after.enemies.find((e) => e.id === chiefId)!;
  expect(chief.x).toBeGreaterThan(690);
  expect(after.time - charge.time).toBeLessThan(300);

  await teleport(page, avatarId, chief.x, chief.y + 44);
  await nextFrames(page);
  expect((await getState(page)).bossCharging).toBe(false);

  await advanceTime(page, telegraph.time + 3_900 - (await getState(page)).time);
  await nextFrames(page);
  expect((await getState(page)).bossTelegraphing).toBe(false);
  await advanceTime(page, 200);
  await waitForFlag(page, 'bossTelegraphing');
});

test('кімната без ворогів відчиняє двері одразу', async ({ page }) => {
  await page.route('**/maps/lab-a.tmj', async (route) => {
    const map = await (await route.fetch()).json();
    for (const layer of map.layers) {
      if (layer.type === 'objectgroup') layer.objects = layer.objects.filter((o: { type: string }) => o.type !== 'enemy');
    }
    await route.fulfill({ json: map });
  });
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['start', 'lab-a', 'lab-b', 'lab-c', 'lab-boss'], roomIndex: 1 }));
  await waitForScene(page, 'Game');
  const s = await getState(page);
  expect(s.run).toMatchObject({ roomId: 'lab-a' });
  expect(s.enemies).toEqual([]);
  expect(s.doorOpen).toBe(true);
});
