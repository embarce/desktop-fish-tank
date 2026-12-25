import { expect, test } from '@playwright/test';

test('Tide Audio exposes five tracks, presets, warm source and persists the mix while starting muted', async ({ page }) => {
  await page.goto('/?view=settings');
  await expect(page.locator('.mixer-channel input[type=range]')).toHaveCount(6);
  await expect(page.locator('input[name="sound-preset"]')).toHaveCount(5);
  await page.getByRole('radio', { name: '雨夜' }).check();
  const rain = page.locator('.mixer-rain input[type=range]');
  await expect(rain).toHaveValue('55');
  await rain.fill('72');
  await expect(rain).toHaveValue('72');
  await page.locator('.mixer-source').selectOption('tape');
  await page.reload();
  await expect(page.locator('.mixer-rain input[type=range]')).toHaveValue('72');
  await expect(page.locator('.mixer-source')).toHaveValue('tape');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-settings') ?? '{}'));
  expect(stored.sound).toBe(false);
  expect(stored.soundMix).toMatchObject({ rain: 72, warmSource: 'tape', preset: 'custom' });
});
