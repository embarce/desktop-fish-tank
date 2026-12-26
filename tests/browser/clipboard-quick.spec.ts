import { expect, test } from '@playwright/test';

test('clipboard quick offer waits for a click and then writes the native result back', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ clipboardQuick: true })));
  await page.goto('/');
  await page.waitForTimeout(200);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('lantern-clipboard-history', { detail: [{
    id: 99,
    preview: 'This is a complete English paragraph about a quiet tide and the small fish beneath the surface.',
    byteLen: 92,
    createdAt: new Date().toISOString(),
  }] })));
  await expect(page.locator('.clip-quick')).toBeVisible();
  await expect(page.locator('.clip-quick-text')).toContainText('翻译');
  await expect(page.locator('.clip-quick-action')).toHaveText('翻译');
  await page.locator('.clip-quick-action').click();
  await expect(page.locator('.clip-quick-text')).toContainText('已写回剪贴板');
});

test('clipboard quick offer stays hidden while the setting is off', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('lantern-clipboard-history', { detail: [{
    id: 98,
    preview: 'This is a complete English paragraph about a quiet tide and the small fish beneath the surface.',
    byteLen: 92,
    createdAt: new Date().toISOString(),
  }] })));
  await expect(page.locator('.clip-quick')).toBeHidden();
});
