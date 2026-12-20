import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
});
test('opens the real drawer, picks a file, and returns to the tank', async ({ page }) => {
  await page.locator('.feed-btn').click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-mode', 'float');
  await page.locator('.scoop-btn').click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-mode', 'shelved');
  await expect(page.locator('.shelf-drawer')).toBeVisible();
  await page.locator('.shelf-actions .ink-btn').first().click();
  await expect(page.locator('.shelf-rows')).toContainText('周末茶会');
  await expect(page.locator('.shelf-actions .ink-btn').first()).toBeEnabled();
  await expect(page.locator('.shelf-row input:disabled')).toHaveCount(3);
  await expect(page.locator('.solidify-btn')).toBeDisabled();
  await page.locator('.drawer-back').click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-mode', 'float');
});
test('keyboard feeding, sound, and all control buttons have accessible names', async ({ page }) => {
  await page.keyboard.press('f'); await page.keyboard.press('m');
  const unlabeled = await page.locator('button:visible').evaluateAll(nodes => nodes.filter(el => !(el.getAttribute('aria-label') ?? el.textContent ?? '').trim()).length);
  expect(unlabeled).toBe(0);
  const rects = await page.locator('button').evaluateAll(nodes => nodes.map(el => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }));
  for (const [i, a] of rects.entries()) for (const [j, b] of rects.entries()) if (i !== j) expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).toBe(false);
  await page.screenshot({ path: '.qa/tank.png' }); // Generated QA only, ignored in git.
});
test('drawer controls stay within the native bounds and its rows scroll instead of moving actions', async ({ page }) => {
  await page.locator('.scoop-btn').click(); await page.locator('.shelf-actions .ink-btn').first().click(); await expect(page.locator('.shelf-row')).toHaveCount(3);
  const drawer = await page.locator('.shelf-drawer').boundingBox(); const foot = await page.locator('.drawer-foot').boundingBox();
  expect(drawer).not.toBeNull(); expect(foot).not.toBeNull();
  expect(foot!.x).toBeGreaterThanOrEqual(drawer!.x); expect(foot!.x + foot!.width).toBeLessThanOrEqual(drawer!.x + drawer!.width);
  expect(foot!.y + foot!.height).toBeLessThanOrEqual(drawer!.y + drawer!.height);
  const size = await page.locator('.shelf-rows').evaluate(node => ({ scroll: node.scrollHeight, client: node.clientHeight, overflow: getComputedStyle(node).overflowY }));
  expect(size.scroll).toBeGreaterThanOrEqual(size.client); expect(size.overflow).toBe('auto');
  await page.screenshot({ path: '.qa/porter.png' });
});
test('settings persist only explicit local preferences, with unsupported features marked unavailable', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 520, height: 640 }, deviceScaleFactor: 2 });
  const page = await context.newPage(); await page.goto('/?view=settings'); await page.evaluate(() => document.fonts.ready);
  const sound = page.getByRole('switch', { name: '细小的水声' }); await expect(sound).not.toBeChecked(); await sound.check();
  for (const name of ['知道我在认真工作（即将开放）', '让屏幕多亮一会儿（即将开放）', '开机时想起这片水（即将开放）']) await expect(page.getByRole('switch', { name })).toBeDisabled();
  await page.getByLabel('天气查询城市').fill('杭州'); await page.getByRole('button', { name: '看看窗外' }).click();
  await expect(page.locator('.forecast-result')).toContainText('杭州 · 22°C');
  await page.reload(); await expect(page.getByRole('switch', { name: '细小的水声' })).toBeChecked(); await expect(page.getByLabel('天气查询城市')).toHaveValue('杭州');
  const overflow = await page.locator('.set-body').evaluate(node => ({ client: node.clientWidth, scroll: node.scrollWidth }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
  await page.screenshot({ path: '.qa/settings.png' }); await context.close();
});

test('pin switches both ways and a failed toggle does not leave a fake on state', async ({ page }) => {
  const pin = page.locator('.pin-btn');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('body')).toHaveAttribute('data-layer', 'normal');
  await page.evaluate(() => { (window as unknown as { __forceLayerRejected: boolean }).__forceLayerRejected = true; });
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('body')).toHaveAttribute('data-layer', 'normal');
  await expect(pin).toBeEnabled();

});
