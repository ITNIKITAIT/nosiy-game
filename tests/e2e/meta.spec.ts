import { expect, test, type Page } from '@playwright/test';
import type { DebugState } from '../../src/debug';
import { defaultSave, type SaveData } from '../../src/logic/meta';
import { waitForScene } from './helpers';

const KEY = 'nosiy.save';

async function openWithSave(page: Page, raw: string): Promise<void> {
  await page.goto('/');
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, raw]);
  await page.reload();
  await waitForScene(page, 'Menu');
}

async function storedSave(page: Page): Promise<SaveData> {
  return JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEY))!);
}

async function openMenuItem(page: Page, index: number, scene: DebugState['scene']): Promise<void> {
  for (let i = 0; i < index; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitForScene(page, scene);
}

test('купівля в «Інкубаторі» переживає перезавантаження сторінки', async ({ page }) => {
  await openWithSave(page, JSON.stringify({ ...defaultSave(), biomass: 100 }));
  await openMenuItem(page, 1, 'Incubator');
  await page.keyboard.press('Enter');
  await expect.poll(() => storedSave(page)).toMatchObject({ biomass: 70, upgrades: ['reserve'] });

  await page.reload();
  await waitForScene(page, 'Menu');
  await openMenuItem(page, 1, 'Incubator');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(() => storedSave(page)).toMatchObject({ biomass: 20, upgrades: ['reserve', 'fast_start'] });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await waitForScene(page, 'Menu');
  expect(await storedSave(page)).toMatchObject({ biomass: 20, upgrades: ['reserve', 'fast_start'] });
});

test('дві вкладки не стирають збережені одна одною зміни', async ({ context }) => {
  const a = await context.newPage();
  await openWithSave(a, JSON.stringify({ ...defaultSave(), biomass: 30, tutorialDone: true }));
  const b = await context.newPage();
  await b.goto('/');
  await waitForScene(b, 'Menu');

  await a.bringToFront();
  await openMenuItem(a, 1, 'Incubator');
  await a.keyboard.press('Enter');
  await expect.poll(() => storedSave(a)).toMatchObject({ biomass: 0, upgrades: ['reserve'] });

  await b.bringToFront();
  await openMenuItem(b, 2, 'Settings');
  await b.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await storedSave(b)).settings.musicVolume).toBe(60);

  await a.bringToFront();
  await a.keyboard.press('Escape');
  await waitForScene(a, 'Menu');
  await a.keyboard.press('ArrowUp');
  await a.keyboard.press('Enter');
  await a.keyboard.press('Enter');
  await expect.poll(() => storedSave(a)).toMatchObject({ tutorialDone: false });

  await b.reload();
  await waitForScene(b, 'Menu');
  expect(await storedSave(b)).toMatchObject({
    biomass: 0, upgrades: ['reserve'], tutorialDone: false, settings: { musicVolume: 60 },
  });
});

test('після невдалого запису наступне збереження дописує і його зміни', async ({ page }) => {
  await openWithSave(page, JSON.stringify({ ...defaultSave(), biomass: 100 }));
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = setItem;
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await openMenuItem(page, 1, 'Incubator');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__nosiy!.getMeta())).toMatchObject({ biomass: 70, upgrades: ['reserve'] });
  expect(await storedSave(page)).toMatchObject({ biomass: 100, upgrades: [] });

  await page.keyboard.press('Escape');
  await waitForScene(page, 'Menu');
  await openMenuItem(page, 2, 'Settings');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => storedSave(page)).toMatchObject({ biomass: 70, upgrades: ['reserve'], settings: { musicVolume: 60 } });

  await page.reload();
  await waitForScene(page, 'Menu');
  expect(await page.evaluate(() => window.__nosiy!.getMeta())).toMatchObject({
    biomass: 70, upgrades: ['reserve'], settings: { musicVolume: 60 },
  });
});

test('налаштування зберігаються, меню під ними не реагує на клавіші', async ({ page }) => {
  await page.goto('/');
  await page.evaluate((k) => localStorage.removeItem(k), KEY);
  await page.reload();
  await waitForScene(page, 'Menu');
  await openMenuItem(page, 2, 'Settings');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await waitForScene(page, 'Menu');
  expect((await storedSave(page)).settings).toEqual({ musicVolume: 60, sfxVolume: 90, screenShake: false });

  await page.keyboard.press('Enter');
  await waitForScene(page, 'Settings');
  await page.keyboard.press('Escape');
  await waitForScene(page, 'Menu');

  await page.reload();
  await waitForScene(page, 'Menu');
  await openMenuItem(page, 2, 'Settings');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await storedSave(page)).settings).toEqual({ musicVolume: 50, sfxVolume: 90, screenShake: false });
});

for (const [name, raw] of [
  ['пошкоджений JSON', '{"version":1,"biomass":'],
  ['чужа версія', JSON.stringify({ ...defaultSave(), version: 7, biomass: 500 })],
]) {
  test(`${name} у збереженні не ламає меню`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openWithSave(page, raw);
    await openMenuItem(page, 1, 'Incubator');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await waitForScene(page, 'Menu');
    await page.keyboard.press('Enter');
    await waitForScene(page, 'Game');
    expect(errors).toEqual([]);
  });
}

test('без доступу до localStorage меню, налаштування й старт забігу працюють', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error('blocked'); };
    Storage.prototype.setItem = () => { throw new Error('blocked'); };
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await waitForScene(page, 'Menu');
  await openMenuItem(page, 2, 'Settings');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await waitForScene(page, 'Menu');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Game');
  expect(errors).toEqual([]);
});

test('«Скинути навчання» з другого натискання знімає tutorialDone, титри відкриваються й закриваються', async ({ page }) => {
  await openWithSave(page, JSON.stringify({ ...defaultSave(), tutorialDone: true, biomass: 5 }));
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await storedSave(page)).toMatchObject({ tutorialDone: true });
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await storedSave(page)).toMatchObject({ tutorialDone: true });
  await page.keyboard.press('Enter');
  await expect.poll(() => storedSave(page)).toMatchObject({ tutorialDone: false, biomass: 5 });

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Credits');
  await page.keyboard.press('Escape');
  await waitForScene(page, 'Menu');
});

test('затиснутий Enter не підтверджує «Скинути навчання» автоповтором', async ({ page }) => {
  await openWithSave(page, JSON.stringify({ ...defaultSave(), tutorialDone: true }));
  await page.keyboard.press('ArrowUp');
  await page.keyboard.down('Enter');
  await page.waitForTimeout(300);
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.waitForTimeout(300);
  expect(await storedSave(page)).toMatchObject({ tutorialDone: true });

  await page.keyboard.up('Enter');
  await page.keyboard.press('Enter');
  await expect.poll(() => storedSave(page)).toMatchObject({ tutorialDone: false });
});
