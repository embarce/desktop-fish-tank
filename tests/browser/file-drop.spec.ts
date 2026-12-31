import { expect, test } from '@playwright/test';

test('a native-style file drag shows the bottle veil and opens Tide Shelf on drop', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('lantern-porter-drag', { detail: { active: true, count: 2 } })));
  await expect(page.locator('.drop-veil')).toBeVisible();
  await expect(page.locator('.drop-veil')).toContainText('(2)');
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('lantern-porter-drop', { detail: { accepted: true, count: 2, skipped: 1 } }));
    window.dispatchEvent(new CustomEvent('lantern-porter-drag', { detail: { active: false, count: 0 } }));
  });
  await expect(page.locator('.drop-veil')).toBeHidden();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-mode', 'shelved');
  await expect(page.locator('.shelf-drawer')).toBeVisible();
});
