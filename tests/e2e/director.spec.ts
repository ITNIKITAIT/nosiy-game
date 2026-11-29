import { expect, test, type Page } from '@playwright/test';
import type { DebugState } from '../../src/debug';
import type { HostTypeId } from '../../src/logic/types';
import { getState, nextFrames, waitForScene } from './helpers';

const DIRECTOR_AT = { x: 14 * 48 + 24, y: 6 * 48 + 24 };
const SHOOT_FROM = { x: 18 * 48 + 24, y: DIRECTOR_AT.y };
const BEHIND_PILLAR = { x: 9 * 48 + 24, y: DIRECTOR_AT.y };

function advanceTime(page: Page, ms: number): Promise<void> {
  return page.evaluate((ms) => window.__nosiy!.advanceTime(ms), ms);
}

function breakModules(page: Page, count: number): Promise<void> {
  return page.evaluate((n) => {
    for (let i = 0; i < n; i++) window.__nosiy!.breakModule();
  }, count);
}

function director(s: DebugState) {
  return s.enemies.find((e) => e.type === 'director')!;
}

async function count(page: Page, type: HostTypeId): Promise<number> {
  return (await getState(page)).enemies.filter((e) => e.type === type).length;
}

async function aloneWithDirector(page: Page): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ floor: 2, route: ['control-boss'] }));
  await waitForScene(page, 'Game');
  // Cleared first: a kill brings the host's HP back down to its normal maximum.
  await page.evaluate(() => {
    const d = window.__nosiy!;
    d.possess('guard');
    d.clearRoom();
    d.setAvatarHp(1_000_000);
  });
  // Ring and drone timers start only once the director is active, after the room's start grace.
  await page.waitForFunction(() => window.__nosiy!.getState().time > 1_000);
  const s = await getState(page);
  expect(s.run).toMatchObject({ roomId: 'control-boss' });
  expect(s.avatar?.type).toBe('guard');
  expect(s.avatar!.hp).toBeGreaterThan(999_000);
  expect(s.enemies.map((e) => e.type)).toEqual(['director']);
}

async function squad(page: Page): Promise<[HostTypeId, boolean][]> {
  return (await getState(page)).enemies
    .filter((e) => e.type !== 'director' && e.type !== 'drone')
    .map((e): [HostTypeId, boolean] => [e.type, e.elite]).sort();
}

async function drones(page: Page): Promise<number> {
  const s = await getState(page);
  return [...s.enemies, ...(s.avatar ? [s.avatar] : [])].filter((b) => b.type === 'drone').length;
}

async function faceDirector(page: Page): Promise<void> {
  const s = await getState(page);
  await page.evaluate(([avatar, boss, ax, ay, bx, by]) => {
    const d = window.__nosiy!;
    d.freezeEnemies();
    d.teleport(avatar, ax, ay);
    d.teleport(boss, bx, by);
  }, [s.avatar!.id, director(s).id, SHOOT_FROM.x, SHOOT_FROM.y, DIRECTOR_AT.x, DIRECTOR_AT.y]);
  await nextFrames(page);
}

async function shootDirector(page: Page, ms: number): Promise<void> {
  const target = director(await getState(page));
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  await page.mouse.move(box.x + target.x * scale, box.y + target.y * scale);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test('ядро не ранить, поки цілий хоч один модуль, а після трьох зламаних ранить', async ({ page }) => {
  await aloneWithDirector(page);
  const start = await getState(page);
  expect(start).toMatchObject({ directorModules: [150, 150, 150], directorPhase: 0 });
  await faceDirector(page);

  const fired = (await getState(page)).bulletsFired;
  await shootDirector(page, 2_000);
  const shot = await getState(page);
  expect(shot.bulletsFired - fired).toBeGreaterThanOrEqual(4);
  expect(director(shot).hp).toBe(700);

  await breakModules(page, 2);
  expect(await getState(page)).toMatchObject({ directorPhase: 2 });
  await shootDirector(page, 1_000);
  expect(director(await getState(page)).hp).toBe(700);

  await breakModules(page, 1);
  expect(await getState(page)).toMatchObject({ directorModules: [0, 0, 0], directorPhase: 3 });
  await shootDirector(page, 2_000);
  expect(director(await getState(page)).hp).toBeLessThan(700);
});

test('модулі ловлять кулі гравця, а кулі Директора їх не чіпають', async ({ page }) => {
  await aloneWithDirector(page);
  await page.waitForFunction(() => window.__nosiy!.getState().bulletsFired >= 6, undefined, { timeout: 10_000 });
  expect((await getState(page)).directorModules).toEqual([150, 150, 150]);

  await faceDirector(page);
  await shootDirector(page, 3_000);
  const modules = (await getState(page)).directorModules!;
  expect(modules.reduce((a, b) => a + b, 0)).toBeLessThan(450);
});

test('фаза 1 — кільце з 12 куль через 3 с', async ({ page }) => {
  await aloneWithDirector(page);
  const s = await getState(page);
  await page.evaluate(([avatar, boss, ax, ay, bx, by]) => {
    const d = window.__nosiy!;
    d.teleport(avatar, ax, ay);
    d.teleport(boss, bx, by);
    d.breakModule();
  }, [s.avatar!.id, director(s).id, BEHIND_PILLAR.x, BEHIND_PILLAR.y, DIRECTOR_AT.x, DIRECTOR_AT.y]);
  await nextFrames(page);
  expect((await getState(page)).directorPhase).toBe(1);

  const ringAfter = (ms: number) => page.evaluate((ms) => new Promise<number>((done) => {
    const d = window.__nosiy!;
    const before = d.getState().bulletsFired;
    let frames = 0;
    const frame = () => {
      const fired = d.getState().bulletsFired - before;
      if (fired > 0 || ++frames > 10) return done(fired);
      requestAnimationFrame(frame);
    };
    d.advanceTime(ms);
    requestAnimationFrame(frame);
  }), ms);
  expect(await ringAfter(2_500)).toBe(0);
  expect(await ringAfter(500)).toBe(12);
});

test('без тіл у фазі 0 Директор кличе звичайних охоронця й бігуна, у них можна вселитися', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ floor: 2, route: ['control-boss'] }));
  await waitForScene(page, 'Game');
  await page.evaluate(() => {
    const d = window.__nosiy!;
    d.clearRoom();
    d.setAvatarHp(1_000_000);
  });
  const s = await getState(page);
  expect(s.avatar?.type).toBe('parasite');
  expect(s.enemies.map((e) => e.type)).toEqual(['director']);
  expect(s.directorPhase).toBe(0);

  await nextFrames(page);
  await advanceTime(page, 12_100);
  await expect.poll(() => squad(page)).toEqual([['guard', false], ['runner', false]]);
  expect((await getState(page)).directorPhase).toBe(0);
  await page.evaluate(() => window.__nosiy!.possess('runner'));
  expect((await getState(page)).avatar?.type).toBe('runner');
  await page.evaluate(() => window.__nosiy!.possess('guard'));
  expect((await getState(page)).avatar?.type).toBe('guard');
});

test('фаза 2 — по 2 дрони кожні 8 с, не більше 4 живих, і вселений дрон теж рахується', async ({ page }) => {
  await aloneWithDirector(page);
  await breakModules(page, 2);
  await nextFrames(page);
  expect((await getState(page)).directorPhase).toBe(2);
  expect(await count(page, 'drone')).toBe(0);

  await advanceTime(page, 8_000);
  await expect.poll(() => count(page, 'drone')).toBe(2);
  await advanceTime(page, 8_000);
  await expect.poll(() => count(page, 'drone')).toBe(4);
  await advanceTime(page, 8_000);
  await nextFrames(page);
  expect(await count(page, 'drone')).toBe(4);

  await page.evaluate(() => {
    const d = window.__nosiy!;
    d.possess('drone');
    d.setAvatarHp(1_000_000);
  });
  expect((await getState(page)).avatar?.type).toBe('drone');
  expect(await count(page, 'drone')).toBe(3);
  await advanceTime(page, 8_000);
  await nextFrames(page);
  await nextFrames(page);
  expect(await drones(page)).toBe(4);
  expect((await getState(page)).directorModules).toEqual([0, 0, 150]);
});

test('у фазі 3 Директор кличе елітних охоронця й Важкого', async ({ page }) => {
  await aloneWithDirector(page);
  await breakModules(page, 3);
  await nextFrames(page);
  expect((await getState(page)).directorPhase).toBe(3);
  await advanceTime(page, 12_100);
  await expect.poll(() => squad(page)).toEqual([['guard', true], ['heavy', true]]);
});

test('ядро падає без сил лише з усіма зламаними модулями, і тоді вселення — перемога у забігу', async ({ page }) => {
  await aloneWithDirector(page);
  await page.evaluate(() => {
    window.__nosiy!.setEnemyHp('director', 0);
    window.__nosiy!.possess('director');
  });
  let s = await getState(page);
  expect(s.avatar?.type).toBe('guard');
  expect(director(s).hp).toBe(700);

  await breakModules(page, 2);
  await nextFrames(page);
  await advanceTime(page, 8_000);
  await expect.poll(() => count(page, 'drone')).toBe(2);

  await page.evaluate(() => {
    window.__nosiy!.setEnemyHp('director', 0);
    window.__nosiy!.possess('director');
  });
  await nextFrames(page);
  s = await getState(page);
  expect(s).toMatchObject({ scene: 'Game', outcome: null, avatar: { type: 'guard' }, directorPhase: 2 });
  expect(director(s).hp).toBe(700);
  expect(s.bossBar).toMatchObject({ collapsed: false, ready: false });

  await breakModules(page, 1);
  await page.evaluate(() => {
    window.__nosiy!.setEnemyHp('director', 0);
    window.__nosiy!.possess('director');
  });
  await waitForScene(page, 'Result');
  expect((await getState(page)).outcome).toBe('victory');
});

test('не встигли вселитися — Директор підводиться з 30%, модулі лишаються зламаними', async ({ page }) => {
  await aloneWithDirector(page);
  await breakModules(page, 3);
  await page.evaluate(() => window.__nosiy!.setEnemyHp('director', 0));
  await nextFrames(page);
  expect((await getState(page)).bossBar).toMatchObject({ collapsed: true, modules: 0 });

  await advanceTime(page, 4_000);
  await nextFrames(page);
  const s = await getState(page);
  expect(director(s).hp).toBe(210);
  expect(s).toMatchObject({ directorModules: [0, 0, 0], directorPhase: 3, bossBar: { collapsed: false, ready: false } });
});

test('стрибок у Директора з цілим модулем не вселяє: ядро не падає без сил', async ({ page }) => {
  await aloneWithDirector(page);
  await breakModules(page, 2);
  await page.evaluate(() => {
    const d = window.__nosiy!;
    d.freezeEnemies();
    d.setEnemyHp('director', 0);
  });
  const core = director(await getState(page));
  expect(core.hp).toBe(700);
  await page.evaluate(([id, x, y]) => window.__nosiy!.teleport(id, x, y), [(await getState(page)).avatar!.id, core.x + 120, core.y]);
  await nextFrames(page);
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  await page.mouse.move(box.x + core.x * scale, box.y + core.y * scale);
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  const s = await getState(page);
  expect(s).toMatchObject({ scene: 'Game', leaping: false, avatar: { type: 'guard' }, directorPhase: 2 });
});
