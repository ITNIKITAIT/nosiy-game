import { expect, test, type Page } from '@playwright/test';
import type { DebugState } from '../../src/debug';
import type { HostTypeId, RoomId } from '../../src/logic/types';
import { getState, waitForScene } from './helpers';

type Point = { x: number; y: number };
type BodyState = DebugState['enemies'][number];

const GRENADE_DAMAGE = 30;
const SLAM_DAMAGE = 30;
const BLAST_DAMAGE = 40;
const BOMBER_EXIT_DAMAGE = 15.75;
const DECAY_SLACK = 15;

async function startRoom(page: Page, room: RoomId): Promise<void> {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate((route) => window.__nosiy!.startRun({ route }), [room, 'lab-boss'] as RoomId[]);
  await waitForScene(page, 'Game');
}

async function possessAndFreeze(page: Page, type: HostTypeId): Promise<DebugState> {
  await page.evaluate((t) => {
    window.__nosiy!.possess(t);
    window.__nosiy!.freezeEnemies();
  }, type);
  const s = await getState(page);
  expect(s.avatar?.type).toBe(type);
  return s;
}

function teleport(page: Page, id: number, at: Point): Promise<void> {
  return page.evaluate(({ id, at }) => window.__nosiy!.teleport(id, at.x, at.y), { id, at });
}

function enemy(s: DebugState, id: number): BodyState | undefined {
  return s.enemies.find((e) => e.id === id);
}

function enemyOf(s: DebugState, type: HostTypeId): BodyState {
  return s.enemies.find((e) => e.type === type)!;
}

async function toScreen(page: Page, at: Point): Promise<Point> {
  const box = (await page.locator('canvas').boundingBox())!;
  const scale = box.width / 960;
  return { x: box.x + at.x * scale, y: box.y + at.y * scale };
}

async function clickAt(page: Page, at: Point): Promise<void> {
  const p = await toScreen(page, at);
  await page.mouse.click(p.x, p.y);
}

function waitGameTime(page: Page, until: number): Promise<unknown> {
  return page.waitForFunction((t) => window.__nosiy!.getState().time >= t, until, { polling: 'raf' });
}

async function enemyHp(page: Page, id: number): Promise<number | undefined> {
  return enemy(await getState(page), id)?.hp;
}

test('граната захопленого підривника ранить ворога, але не своїх', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  const s = await possessAndFreeze(page, 'bomber');
  const host = { x: 200, y: 504 };
  const target = { x: 300, y: 504 };
  const shield = enemyOf(s, 'shield');
  await teleport(page, s.avatar!.id, host);
  await teleport(page, shield.id, target);

  await clickAt(page, { x: 250, y: 504 });
  await expect.poll(() => enemyHp(page, shield.id), { intervals: [50] }).toBeLessThan(shield.hp);
  const after = await getState(page);
  expect(enemy(after, shield.id)?.hp).toBe(shield.hp - GRENADE_DAMAGE);
  expect(after.avatar?.type).toBe('bomber');
  expect(s.avatar!.hp - after.avatar!.hp).toBeLessThan(DECAY_SLACK);
});

test('граната ворога ранить гравця', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  const s = await possessAndFreeze(page, 'bomber');
  const bomberId = s.avatar!.id;
  // Left in the same frame, so the parasite does not shove the body it just left.
  await page.evaluate(({ bomberId, parasiteAt, bomberAt }) => {
    const d = window.__nosiy!;
    d.leaveHost();
    d.teleport(d.getState().avatar!.id, parasiteAt.x, parasiteAt.y);
    d.teleport(bomberId, bomberAt.x, bomberAt.y);
    d.setAvatarHp(100);
    d.advanceTime(1500);
  }, { bomberId, parasiteAt: { x: 200, y: 504 }, bomberAt: { x: 400, y: 504 } });

  await expect.poll(async () => (await getState(page)).avatar?.hp, { intervals: [50], timeout: 5000 })
    .toBeLessThan(100);
  expect((await getState(page)).avatar?.hp).toBe(100 - GRENADE_DAMAGE);
});

test('удар по землі відкидає ворога', async ({ page }) => {
  await startRoom(page, 'barracks-a');
  const s = await possessAndFreeze(page, 'heavy');
  const guard = enemyOf(s, 'guard');
  const guardAt = { x: 360, y: 504 };
  await teleport(page, s.avatar!.id, { x: 300, y: 504 });
  await teleport(page, guard.id, guardAt);

  await clickAt(page, guardAt);
  await expect.poll(() => enemyHp(page, guard.id), { intervals: [50] }).toBe(guard.hp - SLAM_DAMAGE);
  await page.waitForTimeout(400);
  expect(enemy(await getState(page), guard.id)!.x - guardAt.x).toBeGreaterThan(8);
});

test('медик-ворог лікує пораненого сусіда', async ({ page }) => {
  await startRoom(page, 'barracks-a');
  const s = await possessAndFreeze(page, 'medic');
  const medicId = s.avatar!.id;
  const [near, far] = s.enemies.filter((e) => e.type === 'guard');
  await page.evaluate(({ medicId, nearId, parasiteAt, medicAt, nearAt }) => {
    const d = window.__nosiy!;
    d.leaveHost();
    d.teleport(d.getState().avatar!.id, parasiteAt.x, parasiteAt.y);
    d.setAvatarHp(1e6);
    d.teleport(medicId, medicAt.x, medicAt.y);
    d.teleport(nearId, nearAt.x, nearAt.y);
    d.setEnemyHp('guard', 0.5);
    d.advanceTime(1000);
  }, {
    medicId, nearId: near!.id,
    parasiteAt: { x: 220, y: 504 }, medicAt: { x: 480, y: 504 }, nearAt: { x: 560, y: 504 },
  });

  const before = await getState(page);
  await waitGameTime(page, before.time + 1000);
  const after = await getState(page);
  const healed = enemy(after, near!.id)!.hp - enemy(before, near!.id)!.hp;
  expect(healed).toBeGreaterThan(6);
  expect(healed).toBeLessThan(10);
  expect(enemy(after, far!.id)?.hp).toBe(enemy(before, far!.id)?.hp);
  expect(enemy(after, medicId)?.hp).toBe(enemy(before, medicId)?.hp);
});

test('захоплений медик лікується на Shift з перезарядкою, а аура вимкнена', async ({ page }) => {
  await startRoom(page, 'barracks-a');
  const s = await possessAndFreeze(page, 'medic');
  await page.evaluate(() => window.__nosiy!.setEnemyHp('guard', 0.5));
  const guard = enemyOf(await getState(page), 'guard');
  await teleport(page, guard.id, { x: s.avatar!.x - 60, y: s.avatar!.y });
  await page.evaluate(() => window.__nosiy!.setAvatarHp(10));

  await page.keyboard.press('Shift');
  await expect.poll(async () => (await getState(page)).avatar!.hp, { intervals: [50] }).toBeGreaterThan(20);
  const healed = (await getState(page)).avatar!.hp;

  await page.keyboard.press('Shift');
  await page.waitForTimeout(300);
  expect((await getState(page)).avatar!.hp).toBeLessThanOrEqual(healed);

  await page.evaluate(() => window.__nosiy!.advanceTime(8000));
  await page.keyboard.press('Shift');
  await expect.poll(async () => (await getState(page)).avatar!.hp, { intervals: [50] }).toBeGreaterThan(healed + 10);
  expect(await enemyHp(page, guard.id)).toBe(guard.hp);
});

test('вихід із підривника на E ранить сусіда на 40', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  const s = await possessAndFreeze(page, 'bomber');
  const host = s.avatar!;
  const shield = enemyOf(s, 'shield');
  await teleport(page, shield.id, { x: host.x - 60, y: host.y });

  await page.keyboard.press('KeyE');
  await expect.poll(async () => (await getState(page)).avatar?.type).toBe('parasite');
  const after = await getState(page);
  expect(Math.abs(enemy(after, host.id)!.hp - (host.hp - BOMBER_EXIT_DAMAGE))).toBeLessThanOrEqual(2);
  expect(enemy(after, shield.id)?.hp).toBe(shield.hp - BLAST_DAMAGE);
});

test('вибух підривника при стрибку не зачіпає ціль стрибка', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  const s = await possessAndFreeze(page, 'bomber');
  const host = s.avatar!;
  const shield = enemyOf(s, 'shield');
  const runner = enemyOf(s, 'runner');
  const runnerAt = { x: host.x + 60, y: host.y };
  await teleport(page, shield.id, { x: host.x - 60, y: host.y });
  await teleport(page, runner.id, runnerAt);

  const p = await toScreen(page, runnerAt);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await getState(page)).avatar?.id, { intervals: [50] }).toBe(runner.id);
  const after = await getState(page);
  expect(enemy(after, shield.id)?.hp).toBe(shield.hp - BLAST_DAMAGE);
  expect(runner.hp - after.avatar!.hp).toBeLessThan(DECAY_SLACK);
});

test('щитоносець добиває підривника гравця і гине від його вибуху, а гра йде далі', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startRoom(page, 'barracks-b');
  const s = await possessAndFreeze(page, 'bomber');
  const host = { x: 312, y: 504 };
  await teleport(page, s.avatar!.id, host);
  const shieldId = await page.evaluate(() => {
    const d = window.__nosiy!;
    d.setAvatarHp(20);
    const id = d.spawnEnemy('shield', 7, 10)!;
    d.setEnemyHp('shield', 0.3);
    return id;
  });

  await expect.poll(async () => (await getState(page)).avatar?.type, { timeout: 10_000 }).toBe('parasite');
  const after = await getState(page);
  expect(after.audio).toContain('melee-hit');
  expect(enemy(after, shieldId)).toBeUndefined();

  await page.keyboard.down('KeyD');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyD');
  const moved = await getState(page);
  expect(moved).toMatchObject({ scene: 'Game', avatar: { type: 'parasite' } });
  expect(moved.time).toBeGreaterThan(after.time);
  expect(moved.avatar!.x).toBeGreaterThan(after.avatar!.x + 20);
  expect(errors).toEqual([]);
});

test('удар бігуна без вбивства дає одну іскру', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  const s = await possessAndFreeze(page, 'runner');
  const shield = enemyOf(s, 'shield');
  const shieldAt = { x: 352, y: 504 };
  await teleport(page, s.avatar!.id, { x: 312, y: 504 });
  await teleport(page, shield.id, shieldAt);
  const before = (await getState(page)).sparkCount;

  await clickAt(page, shieldAt);
  await expect.poll(() => enemyHp(page, shield.id), { intervals: [50] }).toBe(shield.hp - 12);
  expect((await getState(page)).sparkCount).toBe(before + 1);
});

test('другий удар раніше ніж за 80 мс тримає білий спалах ще повні 80 мс', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  await page.evaluate(() => window.__nosiy!.freezeEnemies());
  const shield = enemyOf(await getState(page), 'shield');
  const { gap, lit } = await page.evaluate((id) => new Promise<{ gap: number; lit: number }>((done) => {
    const d = window.__nosiy!;
    const flashing = () => d.getState().enemies.find((e) => e.id === id)!.flashing;
    d.hitBody(id, 1);
    const first = d.getState().time;
    let second: number | null = null;
    const frame = () => {
      const now = d.getState().time;
      if (second === null && now - first >= 20) {
        d.hitBody(id, 1);
        second = now;
      } else if (second !== null && !flashing()) {
        done({ gap: second - first, lit: now - second });
        return;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }), shield.id);
  expect(gap).toBeLessThan(80);
  expect(lit).toBeGreaterThan(79.9);
});

test('щит щитоносця намальовано дугою 120° там, звідки він блокує кулі, і в захопленого теж', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  const s = await page.evaluate(() => {
    const d = window.__nosiy!;
    d.spawnEnemy('guard', 3, 5);
    d.possess('guard');
    d.freezeEnemies();
    return d.getState();
  });
  expect(s.avatar?.type).toBe('guard');
  const shield = enemyOf(s, 'shield');
  const shieldAt = { x: 480, y: 504 };
  await teleport(page, shield.id, shieldAt);
  const arc = enemy(await getState(page), shield.id)!.arc!;
  expect(arc.color).toBe(0x8a8fb0);
  expect(arc.end - arc.start).toBeCloseTo((120 * Math.PI) / 180);
  const mid = (arc.start + arc.end) / 2;
  const front = { x: Math.cos(mid), y: Math.sin(mid) };

  for (const side of [1, -1]) {
    await teleport(page, s.avatar!.id, { x: shieldAt.x + front.x * side * 200, y: shieldAt.y + front.y * side * 200 });
    const sparks = (await getState(page)).sparkCount;
    await page.waitForTimeout(450);
    await clickAt(page, shieldAt);
    await expect.poll(async () => (await getState(page)).sparkCount, { intervals: [50] }).toBeGreaterThan(sparks);
    expect(await enemyHp(page, shield.id)).toBe(side === 1 ? shield.hp : shield.hp - 10);
  }

  await page.evaluate(() => {
    const d = window.__nosiy!;
    d.spawnEnemy('shield', 4, 10);
    d.possess('shield');
    d.freezeEnemies();
  });
  const host = (await getState(page)).avatar!;
  expect(host.type).toBe('shield');
  const cursor = await toScreen(page, { x: host.x, y: host.y - 150 });
  await page.mouse.move(cursor.x, cursor.y);
  await expect.poll(async () => {
    const held = (await getState(page)).avatar!.arc;
    return held && (held.start + held.end) / 2;
  }, { intervals: [50] }).toBeCloseTo(-Math.PI / 2, 1);
});

test('щитоносець, що загинув від вибуху свого ж удару, не б’є маріонетку в тій самій дузі', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['barracks-b', 'lab-boss'], mutations: ['puppet'] }));
  await waitForScene(page, 'Game');
  // The puppet must follow the host in the body list, so the swing reaches it after the mutual kill.
  const ids = await page.evaluate(() => {
    const d = window.__nosiy!;
    const puppet = d.spawnEnemy('runner', 3, 5)!;
    d.possess('runner');
    d.possess('bomber');
    d.freezeEnemies();
    return { puppet, host: d.getState().avatar!.id };
  });
  const s = await getState(page);
  expect(s.avatar?.type).toBe('bomber');
  expect(s.puppets.map((p) => p.id)).toEqual([ids.puppet]);
  await teleport(page, ids.host, { x: 312, y: 504 });
  await teleport(page, ids.puppet, { x: 325, y: 535 });
  const puppetHp = s.puppets[0].hp;
  const shieldId = await page.evaluate(() => {
    const d = window.__nosiy!;
    d.setAvatarHp(20);
    const id = d.spawnEnemy('shield', 7, 10)!;
    d.setEnemyHp('shield', 0.3);
    return id;
  });

  await expect.poll(async () => (await getState(page)).avatar?.type, { timeout: 10_000 }).toBe('parasite');
  const after = await getState(page);
  expect(enemy(after, shieldId)).toBeUndefined();
  expect(after.puppets.find((p) => p.id === ids.puppet)?.hp).toBe(puppetHp);
});

test('удар по босу без сил не знімає HP і не дає іскри', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  const s = await possessAndFreeze(page, 'runner');
  const chiefAt = { x: 352, y: 504 };
  await teleport(page, s.avatar!.id, { x: 300, y: 504 });
  const chiefId = await page.evaluate(() => {
    const d = window.__nosiy!;
    const id = d.spawnEnemy('chief', 7, 10)!;
    d.freezeEnemies();
    d.hitBody(id, 10_000);
    return id;
  });
  await teleport(page, chiefId, chiefAt);
  expect(await enemyHp(page, chiefId)).toBe(0);
  await expect.poll(async () => (await getState(page)).bossBar.collapsed).toBe(true);
  const before = await getState(page);
  const swings = before.audio.filter((key) => key === 'melee-hit').length;

  await clickAt(page, chiefAt);
  await expect.poll(async () => (await getState(page)).audio.filter((key) => key === 'melee-hit').length, { intervals: [50] })
    .toBeGreaterThan(swings);
  const after = await getState(page);
  expect(enemy(after, chiefId)?.hp).toBe(0);
  expect(after.bossBar.collapsed).toBe(true);
  expect(after.sparkCount).toBe(before.sparkCount);
});

test('кислота з покинутого тіла під час білого спалаху фарбує його лише після спалаху', async ({ page }) => {
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await page.evaluate(() => window.__nosiy!.startRun({ route: ['barracks-b', 'lab-boss'], mutations: ['acid_blood'] }));
  await waitForScene(page, 'Game');
  const left = await page.evaluate(() => {
    const d = window.__nosiy!;
    d.possess('runner');
    d.freezeEnemies();
    const id = d.getState().avatar!.id;
    d.hitBody(id, 1);
    d.leaveHost();
    return d.getState().enemies.find((e) => e.id === id)!;
  });
  expect(left).toMatchObject({ burning: true, flashing: true });
  await expect.poll(async () => enemy(await getState(page), left.id)?.flashing, { intervals: [20] }).toBe(false);
  expect(enemy(await getState(page), left.id)?.burning).toBe(true);
});

test('дуга щитоносця, вбитого гранатою, зникає в кадрі вбивства, а не після завмирання', async ({ page }) => {
  await startRoom(page, 'barracks-b');
  const s = await possessAndFreeze(page, 'bomber');
  const shield = enemyOf(s, 'shield');
  await teleport(page, s.avatar!.id, { x: 200, y: 504 });
  await teleport(page, shield.id, { x: 300, y: 504 });
  await page.evaluate(() => window.__nosiy!.setEnemyHp('shield', 0.1));
  await expect.poll(async () => (await getState(page)).arcsDrawn).toBe(1);

  const watch = page.evaluate((id) => new Promise<{ drawn: number; fronts: number }>((done) => {
    const frame = () => {
      const st = window.__nosiy!.getState();
      if (st.enemies.some((e) => e.id === id)) {
        requestAnimationFrame(frame);
        return;
      }
      const bodies = [...st.enemies, ...st.puppets, ...(st.avatar ? [st.avatar] : [])];
      done({ drawn: st.arcsDrawn, fronts: bodies.filter((b) => b.arc).length });
    };
    requestAnimationFrame(frame);
  }), shield.id);
  await clickAt(page, { x: 250, y: 504 });
  const seen = await watch;
  expect(seen).toEqual({ drawn: 0, fronts: 0 });
});

test('щитоносець повертає щит повільно: за 0.5 с не встигає розвернутися до цілі за спиною', async ({ page }) => {
  await startRoom(page, 'lab-c');
  await page.evaluate(() => {
    window.__nosiy!.possess('guard');
    window.__nosiy!.clearRoom();
  });
  const id = (await page.evaluate(() => window.__nosiy!.spawnEnemy('shield', 10, 6)))!;
  const facing = (s: DebugState): number => {
    const arc = enemy(s, id)!.arc!;
    return (arc.start + arc.end) / 2;
  };
  const avatarId = (await getState(page)).avatar!.id;
  // Not to the right: a new body faces right before its first decision.
  await teleport(page, avatarId, { x: 504, y: 120 });
  const aimed = await page.waitForFunction((id) => {
    const s = window.__nosiy!.getState();
    const e = s.enemies.find((b) => b.id === id);
    if (!e?.arc || !s.avatar) return null;
    const want = Math.atan2(s.avatar.y - e.y, s.avatar.x - e.x);
    const diff = want - (e.arc.start + e.arc.end) / 2;
    return Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))) < 0.02 ? s : null;
  }, id, { polling: 'raf' });
  const before = (await aimed.jsonValue()) as DebugState;
  const shield = enemy(before, id)!;

  await teleport(page, avatarId, { x: shield.x + 20, y: 2 * shield.y - before.avatar!.y });
  await waitGameTime(page, before.time + 500);
  const after = await getState(page);
  const turned = Math.abs(Math.atan2(Math.sin(facing(after) - facing(before)), Math.cos(facing(after) - facing(before))));
  expect(turned).toBeGreaterThan(Math.PI / 8);
  expect(turned).toBeLessThan(Math.PI / 3);
});
