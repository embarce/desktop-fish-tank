import { expect, test } from '@playwright/test';

test('Tide Palette opens clipboard with C, searches and copies with Enter', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.keyboard.press('c');
  await expect(page.locator('.palette-sheet')).toBeVisible();
  await expect(page.locator('.palette-tab[aria-selected="true"]')).toHaveText('剪贴板');
  await expect(page.locator('.palette-row')).toHaveCount(3);
  await page.locator('.palette-search').fill('git');
  await expect(page.locator('.palette-row')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.palette-sheet')).toBeHidden();
});

test('Tide Palette actions run from the keyboard and Escape closes the top layer', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette-sheet')).toBeVisible();
  await expect(page.locator('.palette-tab[aria-selected="true"]')).toHaveText('动作');
  await page.locator('.palette-search').fill('专注');
  await page.keyboard.press('Enter');
  await expect(page.locator('.palette-sheet')).toBeHidden();
  await expect(page.locator('.focus-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.focus-sheet')).toBeHidden();
});

test('tank size can be switched from Tide Palette without opening settings', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.keyboard.press('Control+k');
  await page.locator('.palette-search').fill('切换鱼缸大小');
  await page.keyboard.press('Enter');
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-settings') ?? '{}').tankScale)).toBe(1);
});
