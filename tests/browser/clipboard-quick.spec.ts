import { expect, test } from '@playwright/test';

const englishPassage = 'This is a complete English paragraph about a quiet tide and the small fish beneath the surface.';

test('copying text lights up the conch and asks through a bubble anchored above it', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 714 });
  await page.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ clipboardQuick: true, tankScale: 1 })));
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.evaluate(preview => window.dispatchEvent(new CustomEvent('lantern-clipboard-history', { detail: [{
    id: 99, preview, byteLen: 92, createdAt: new Date().toISOString(),
  }] })), englishPassage);
  const bubble = page.locator('.clip-quick');
  await expect(bubble).toBeVisible();
  await expect(page.locator('.clip-quick-title')).toHaveText('要不要问问神奇的海螺？');
  await expect(page.locator('.clip-quick-text')).toContainText('翻译');
  await expect(page.locator('.clip-quick-action')).toHaveText('问问海螺');
  await expect(page.locator('.clip-quick-close')).toBeVisible();
  // The shell itself highlights while the prompt waits for an answer.
  await expect(page.locator('.conch-hit')).toHaveClass(/attn/);
  const bubbleBox = (await bubble.boundingBox())!;
  const conchBox = (await page.locator('.conch-hit').boundingBox())!;
  expect(bubbleBox.x).toBeGreaterThanOrEqual(0);
  expect(bubbleBox.x + bubbleBox.width).toBeLessThanOrEqual(640.5);
  expect(bubbleBox.y).toBeGreaterThanOrEqual(0);
  expect(bubbleBox.y + bubbleBox.height).toBeLessThanOrEqual(conchBox.y + 1);
  await page.locator('.clip-quick-action').click();
  await expect(bubble).toContainText('已写回剪贴板');
  await expect(page.locator('.clip-quick-title')).toHaveText('神奇海螺回了你一句');
  await expect(page.locator('.clip-quick-action')).toBeHidden();
  await page.locator('.clip-quick-close').click();
  await expect(bubble).toBeHidden();
  await expect(page.locator('.conch-hit')).not.toHaveClass(/attn/);
});

test('plain copied text also asks, and the bubble stays inside the pet window', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 394 });
  await page.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ clipboardQuick: true, tankScale: 0.5 })));
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('lantern-clipboard-history', { detail: [{
    id: 100, preview: '明天的会议改到下午三点，记得带上方案和报价单。', byteLen: 60, createdAt: new Date().toISOString(),
  }] })));
  const bubble = page.locator('.clip-quick');
  await expect(bubble).toBeVisible();
  await expect(page.locator('.clip-quick-title')).toHaveText('要不要问问神奇的海螺？');
  await expect(page.locator('.clip-quick-text')).toContainText('交给海螺');
  await expect(page.locator('.clip-quick-action')).toHaveText('问问海螺');
  await expect(page.locator('.conch-hit')).toHaveClass(/attn/);
  const box = (await bubble.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(-0.5);
  expect(box.x + box.width).toBeLessThanOrEqual(320.5);
  expect(box.y).toBeGreaterThanOrEqual(-0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(394.5);
  await expect(page.locator('.conch-hint')).toBeHidden();
});

test('clipboard prompt stays hidden and the conch stays quiet while the setting is off', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ clipboardQuick: false })));
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-ready', 'on');
  await page.evaluate(preview => window.dispatchEvent(new CustomEvent('lantern-clipboard-history', { detail: [{
    id: 98, preview, byteLen: 92, createdAt: new Date().toISOString(),
  }] })), englishPassage);
  await expect(page.locator('.clip-quick')).toBeHidden();
  await expect(page.locator('.conch-hit')).not.toHaveClass(/attn/);
});
