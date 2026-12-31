import { expect, test } from '@playwright/test';

// The main canvas includes the 40-logical-px upper activity band above the 320×280 tank.
const LOFT = 40;
const at = (box: { x: number; y: number; width: number; height: number }, lx: number, ly: number) => ({
  x: box.x + lx / 320 * box.width,
  y: box.y + (ly + LOFT) / (280 + LOFT) * box.height,
});

test('the conch has one generous hit square at both scales and never steals scenery interactions', async ({ browser }) => {
  for (const scale of [0.5, 1]) {
    const context = await browser.newContext({ viewport: { width: 640, height: 714 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.addInitScript(scale => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: scale })), scale);
    await page.goto('/'); await page.evaluate(() => document.fonts.ready);
    const box = (await page.locator('.aquarium canvas:not(.pixi-atmosphere)').boundingBox())!;
    const tag = page.locator('.weather-tag');
    await page.mouse.move(at(box, 286, 254).x, at(box, 286, 254).y);
    await expect(tag).toHaveText('神奇海螺 · 轻点问一句');
    const conchBox = await page.locator('.conch-hit').boundingBox();
    expect(conchBox).not.toBeNull();
    expect(conchBox!.width).toBeCloseTo(40 * (box.width / 320), 1);
    expect(conchBox!.height).toBeCloseTo(40 * (box.height / (280 + LOFT)), 1);
    // Nearby scenery keeps its own labels and hit targets.
    await page.mouse.move(at(box, 164, 224).x, at(box, 164, 224).y);
    await expect(tag).toHaveText(/^石洞.*TIDE CAVE$/);
    await page.mouse.move(at(box, 64, 184).x, at(box, 64, 184).y);
    await expect(tag).toHaveText(/^海草.*KELP GROVE$/);
    await page.mouse.move(at(box, 247, 196).x, at(box, 247, 196).y);
    await expect(tag).toHaveText(/^粉珊瑚.*PINK CORAL$/);
    // The ruin pillar stays buried until 阿曜 coils: open water above it is ordinary water, while
    // the low stone base in the sand still answers with the pillar's label.
    await page.mouse.move(at(box, 206, 150).x, at(box, 206, 150).y);
    await expect(tag).not.toHaveText('盘龙柱 · DRAGON PILLAR');
    await page.mouse.move(at(box, 206, 242).x, at(box, 206, 242).y);
    await expect(tag).toHaveText('盘龙柱 · DRAGON PILLAR');
    await context.close();
  }
});

test('unconfigured conch opens only guidance and sends no request; 去设置 lands on the conch card', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { const host = new URL(request.url()).hostname; if (!['127.0.0.1', 'localhost'].includes(host)) requests.push(request.url()); });
  await page.goto('/'); await page.evaluate(() => document.fonts.ready);
  await page.locator('.conch-hit').click();
  await expect(page.locator('.conch-window')).toBeVisible();
  await expect(page.locator('.conch-window')).toHaveCSS('width', '380px');
  await expect(page.locator('.conch-window')).toHaveCSS('height', '500px');
  await expect(page.locator('.conch-guide')).toBeVisible();
  await expect(page.locator('.conch-guide')).toContainText('还没连上服务');
  await expect(page.locator('.conch-input')).toBeDisabled();
  // The send button stays clickable and explains itself instead of being silently disabled.
  await expect(page.locator('.conch-send')).toBeEnabled();
  await page.locator('.conch-send').click();
  await expect(page.locator('.conch-status-line')).toContainText('先去设置连上服务');
  await expect(page.locator('.conch-dot')).toHaveAttribute('data-state', 'unconfigured');
  expect(requests, `unexpected external requests: ${requests.join(', ')}`).toEqual([]);
  await page.locator('.conch-guide-btn').click();
  await expect(page.locator('.conch-section')).toBeVisible();
  await expect(page.locator('.conch-state-badge')).toHaveText('尚未配置');
  await expect(page.locator('.conch-base')).toHaveValue('https://api.openai.com/v1');
  await expect(page.locator('.conch-model')).toHaveValue('');
  await expect(page.locator('.conch-demo-note')).toBeVisible();
  await page.locator('.conch-secret').fill('sk-demo-should-never-be-saved');
  await page.locator('.conch-reveal').click();
  await expect(page.locator('.conch-secret')).toHaveAttribute('type', 'text');
  await page.locator('.conch-reveal').click();
  await expect(page.locator('.conch-secret')).toHaveAttribute('type', 'password');
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain('sk-demo-should-never-be-saved');
  await page.screenshot({ path: '.qa/conch-settings.png' });
});

test('the dismissed conch discovery hint stays dismissed across a reload', async ({ page }) => {
  await page.goto('/');
  const hint = page.locator('.conch-hint');
  await expect(hint).toBeVisible({ timeout: 10_000 });
  await hint.locator('.conch-hint-x').click();
  await expect(hint).toBeHidden();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-conch-hint') ?? '{}').dismissed)).toBe(true);
  await page.reload();
  await expect(hint).toBeHidden();
});

test('demo conversation respects 500 chars, IME, Shift+Enter, cancel, copy, new conversation and close', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/?conchDemo=1'); await page.evaluate(() => document.fonts.ready);
  await page.locator('.conch-hit').click();
  await expect(page.locator('.conch-window')).toBeVisible();
  await expect(page.locator('.conch-empty')).toHaveText('把想问的话，轻轻放进来。');
  await expect(page.locator('.conch-dot')).toHaveAttribute('data-state', 'connected');
  await expect(page.locator('.conch-privacy')).toHaveText('文字与图片会发送到你设置的 Base URL。');
  await expect(page.locator('.conch-count')).toHaveText('0 / 500');
  const input = page.locator('.conch-input');
  await input.fill('字'.repeat(501));
  await expect(input).toHaveValue('字'.repeat(500));
  await expect(page.locator('.conch-count')).toHaveText('500 / 500');
  await input.fill('');
  await input.type('你好');
  await input.press('Enter');
  await expect(page.locator('.conch-status-line')).toContainText('海螺在听');
  await expect(page.locator('.conch-cancel')).toBeVisible();
  await page.locator('.conch-cancel').click();
  await expect(page.locator('.conch-status-line')).toContainText('已收回这句话');
  await expect(page.locator('.conch-bubble.from-conch')).toHaveCount(0);
  await input.fill('');
  await input.type('潮水');
  await input.press('Shift+Enter');
  await input.type('你好');
  await expect(input).toHaveValue('潮水\n你好');
  await input.press('Enter');
  await expect(page.locator('.conch-bubble.from-user')).toHaveCount(1);
  await expect(page.locator('.conch-bubble.from-conch')).toHaveCount(1);
  await expect(page.locator('.conch-bubble.from-conch')).toContainText('演示回话');
  await page.locator('.conch-copy').click();
  await expect(page.locator('.conch-copy')).toHaveText('已复制');
  await expect(page.locator('.conch-new')).toBeVisible();
  await page.screenshot({ path: '.qa/conch-window.png' });
  // No HTML injection: model text is rendered only as plain text.
  await input.fill('<img src=x onerror=alert(1)>');
  await input.press('Enter');
  await expect(page.locator('.conch-bubble img')).toHaveCount(0);
  await expect(page.locator('.conch-bubble.from-user').last()).toContainText('<img src=x onerror=alert(1)>');
  await page.locator('.conch-new').click();
  await expect(page.locator('.conch-bubble')).toHaveCount(0);
  await expect(page.locator('.conch-empty')).toBeVisible();
  await expect(page.locator('.conch-new')).toBeHidden();
  // Closing and reopening starts fresh.
  await input.fill('再说一句');
  await input.press('Enter');
  await expect(page.locator('.conch-bubble.from-conch')).toHaveCount(1);
  await page.locator('.conch-close').click();
  await expect(page.locator('.conch-window')).toHaveCount(0);
  await page.locator('.conch-hit').click();
  await expect(page.locator('.conch-bubble')).toHaveCount(0);
});

test('image attachments are capped at 3, removable, shown in the user bubble and sent with text', async ({ page }) => {
  const png = (globalThis as unknown as { Buffer: { from: (s: string, enc: string) => Uint8Array } }).Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVR4nGP4dKrlPzJmIF0AAOd2M/HQrHIzAAAAAElFTkSuQmCC', 'base64');
  const files = [1, 2, 3, 4].map(n => ({ name: `dot-${n}.png`, mimeType: 'image/png', buffer: png }));
  await page.goto('/?conchDemo=1'); await page.evaluate(() => document.fonts.ready);
  await page.locator('.conch-hit').click();
  await expect(page.locator('.conch-attach')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles(files);
  await expect(page.locator('.conch-draft')).toHaveCount(3);
  await expect(page.locator('.conch-status-line')).toContainText('最多带 3 张图片');
  await expect(page.locator('.conch-attach')).toBeDisabled();
  await page.locator('.conch-draft-x').first().click();
  await expect(page.locator('.conch-draft')).toHaveCount(2);
  await expect(page.locator('.conch-attach')).toBeEnabled();
  await expect(page.locator('.conch-send')).toBeEnabled(); // image-only messages are allowed
  await page.locator('.conch-input').fill('看看这两张');
  await expect(page.locator('.conch-send')).toBeEnabled();
  await page.locator('.conch-send').click();
  await expect(page.locator('.conch-bubble.from-user .conch-bubble-images img')).toHaveCount(2);
  await expect(page.locator('.conch-bubble.from-conch')).toContainText('2 张图片');
  await expect(page.locator('.conch-draft')).toHaveCount(0);
  await page.locator('.conch-new').click();
  await expect(page.locator('.conch-bubble-images')).toHaveCount(0);
  await page.screenshot({ path: '.qa/conch-images.png' });
});

test('the conch window fits 380×500 with named controls and no horizontal overflow', async ({ page }) => {
  await page.goto('/?conchDemo=1'); await page.evaluate(() => document.fonts.ready);
  await page.locator('.conch-hit').click();
  const dims = await page.locator('.conch-window').evaluate(node => ({ w: node.clientWidth, h: node.clientHeight, scroll: node.scrollWidth, client: node.clientWidth }));
  expect(dims.w).toBe(378); expect(dims.h).toBe(498); // 380×500 including 1px borders
  expect(dims.scroll).toBeLessThanOrEqual(dims.client);
  const unlabeled = await page.locator('.conch-window button:visible').evaluateAll(nodes => nodes.filter(node => !(node.getAttribute('aria-label') ?? node.textContent ?? '').trim()).length);
  expect(unlabeled).toBe(0);
  await expect(page.locator('.conch-count')).toBeVisible();
});
