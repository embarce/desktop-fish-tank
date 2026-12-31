import { expect, test } from '@playwright/test';

test('Tide Audio lives in the tank window, exposes five tracks and persists its mix while starting muted', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.keyboard.press('Shift+M');
  const sheet = page.locator('.mixer-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('input[type=range]')).toHaveCount(6);
  await expect(sheet.locator('.mixer-sheet-preset')).toHaveCount(5);
  await sheet.locator('.mixer-sheet-preset').filter({ hasText: '雨夜' }).click();
  const rain = sheet.locator('.mixer-sheet-row').filter({ hasText: '水面雨滴' }).locator('input[type=range]');
  await expect(rain).toHaveValue('55');
  await rain.fill('72');
  await rain.dispatchEvent('change');
  await sheet.locator('.mixer-sheet-warm').selectOption('tape');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.keyboard.press('Shift+M');
  await expect(page.locator('.mixer-sheet-row').filter({ hasText: '水面雨滴' }).locator('input[type=range]')).toHaveValue('72');
  await expect(page.locator('.mixer-sheet-warm')).toHaveValue('tape');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-settings') ?? '{}'));
  expect(stored.sound).toBe(false);
  expect(stored.soundMix).toMatchObject({ rain: 72, warmSource: 'tape', preset: 'custom' });
});

test('settings offers a direct button to the in-tank mixer instead of duplicating the sliders', async ({ context }) => {
  const tank = await context.newPage(); await tank.goto('/');
  const settings = await context.newPage(); await settings.goto('/?view=settings');
  await expect(settings.locator('.tide-audio-mixer')).toHaveCount(0);
  await settings.getByRole('button', { name: '在鱼缸中调音 (Shift M)' }).click();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-mixer', 'on');
  await expect(tank.locator('.mixer-sheet')).toBeVisible();
});
