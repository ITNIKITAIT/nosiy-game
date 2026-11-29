import { expect, test } from '@playwright/test';
import { waitForScene } from './helpers';

test('гра відкривається на меню', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await waitForScene(page, 'Menu');
});
