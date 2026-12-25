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
test('staged files copy through the native file command, not the plain-text action', async ({ page }) => {
  // Exercise the Tauri branch only when a real IPC surface is present, never
  // replace the bridge with a fake result that could pass without native wiring.
  const hasTauri = await page.evaluate(() => '__TAURI_INTERNALS__' in window);
  test.skip(!hasTauri, 'browser preview has no native IPC');
  await page.locator('.scoop-btn').click();
  await expect(page.locator('.copy-file')).toHaveCount(3);
  await expect(page.locator('.copy-file + .remove-file')).toHaveCount(0);
  await expect(page.locator('.quiet-text-btn')).toHaveText('复制清单');
  await expect(page.getByRole('button', { name: /复制.*周末茶会/ })).toBeVisible();
});

test('keyboard feeding, sound, and all control buttons have accessible names', async ({ page }) => {
  await page.keyboard.press('f'); await page.keyboard.press('m');
  const unlabeled = await page.locator('button:visible').evaluateAll(nodes => nodes.filter(el => !(el.getAttribute('aria-label') ?? el.textContent ?? '').trim()).length);
  expect(unlabeled).toBe(0);
  const rects = await page.locator('button').evaluateAll(nodes => nodes.map(el => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }));
  for (const [i, a] of rects.entries()) for (const [j, b] of rects.entries()) if (i !== j) expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).toBe(false);
  await page.screenshot({ path: '.qa/tank.png' }); // Generated QA only, ignored in git.
});
test('the care rail folds away into a small bottom button and restores', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 648 });
  await page.evaluate(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 1 })));
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'open');
  await expect(page.locator('.drag-grip')).toHaveCount(0);
  const toggle = page.locator('.rail-toggle');
  const openBox = await toggle.boundingBox();
  expect(openBox).not.toBeNull();
  await page.getByRole('button', { name: '收起工具栏' }).click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'collapsed');
  await expect(page.locator('.rail-actions')).toBeHidden();
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveCSS('pointer-events', 'auto');
  const box = await toggle.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThanOrEqual(24);
  expect(box!.height).toBeLessThanOrEqual(24);
  expect(box!.y + box!.height).toBeGreaterThan(520);
  expect(box).toEqual(openBox);
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'collapsed');
  await expect(await toggle.boundingBox()).toEqual(openBox);
  await page.getByRole('button', { name: '展开工具栏' }).click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'open');
  await expect(page.locator('.feed-btn')).toBeVisible();
  await expect(await toggle.boundingBox()).toEqual(openBox);
});

test('the compact top HUD stays inside safe bounds at both native scales', async ({ browser }) => {
  for (const setup of [
    { width: 320, height: 368, scale: 0.5, margin: 6, size: 'pet' },
    { width: 640, height: 648, scale: 1, margin: 14, size: 'full' },
  ]) {
    const context = await browser.newContext({ viewport: { width: setup.width, height: setup.height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.addInitScript(scale => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: scale })), setup.scale);
    await page.goto('/'); await page.evaluate(() => document.fonts.ready);
    const root = page.locator('.tide-root');
    await expect(root).toHaveAttribute('data-size', setup.size);
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => { const rect = document.querySelector(selector)!.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; };
      return { clock: box('.clock-plate'), rail: box('.tank-rail'), toggle: box('.rail-toggle'), weather: box('.weather-tag') };
    });
    for (const item of [boxes.clock, boxes.rail, boxes.weather]) {
      expect(item.x).toBeGreaterThanOrEqual(setup.margin - .01); expect(item.y).toBeGreaterThanOrEqual(setup.margin - .01);
      expect(item.x + item.width).toBeLessThanOrEqual(setup.width - setup.margin + .01);
      expect(item.y + item.height).toBeLessThanOrEqual(setup.height - setup.margin + .01);
    }
    expect(boxes.clock.width).toBeLessThanOrEqual(setup.width * .32);
    expect(boxes.clock.y + boxes.clock.height).toBeLessThan(boxes.rail.y);
    expect(boxes.toggle.x).toBeGreaterThanOrEqual(boxes.rail.x);
    expect(boxes.toggle.x + boxes.toggle.width).toBeLessThanOrEqual(boxes.rail.x + boxes.rail.width + .01);
    expect(boxes.toggle.y).toBeGreaterThanOrEqual(boxes.rail.y);
    expect(boxes.toggle.height).toBeLessThanOrEqual(setup.size === 'pet' ? 40 : 22);
    const toggle = page.locator('.rail-toggle');
    const resting = await toggle.evaluate(node => getComputedStyle(node).backgroundColor);
    await toggle.hover(); await expect.poll(() => toggle.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(resting);
    await toggle.focus();
    expect(await toggle.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
    await context.close();
  }
});

test('live system metrics sit below the tank in two rows and behavior notices sit above it', async ({ browser }) => {
  for (const setup of [
    { width: 320, height: 368, scale: 0.5, size: 'pet' },
    { width: 640, height: 648, scale: 1, size: 'full' },
  ]) {
    const context = await browser.newContext({ viewport: { width: setup.width, height: setup.height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.addInitScript(scale => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: scale })), setup.scale);
    await page.goto('/'); await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.tide-root')).toHaveAttribute('data-size', setup.size);
    const panel = page.locator('.metrics-panel');
    await expect(panel).toBeVisible();
    for (const label of ['CPU', 'GPU', '网络', '内存']) await expect(panel).toContainText(label);
    for (const key of ['cpu', 'gpu', 'memory']) {
      await expect(page.locator(`.metric-cell[data-metric="${key}"] .metric-val`)).toHaveText(/^\d+%$/);
    }
    await expect(page.locator('.metric-net .net-val').nth(0)).toHaveText(/^↓ .+\/s$/);
    await expect(page.locator('.metric-net .net-val').nth(1)).toHaveText(/^↑ .+\/s$/);
    const boxes = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect().toJSON();
      return {
        canvas: box('.aquarium canvas'), tip: box('.tank-tip'), panel: box('.metrics-panel'),
        cpu: box('.metric-cell[data-metric="cpu"]'), gpu: box('.metric-cell[data-metric="gpu"]'),
        net: box('.metric-cell[data-metric="network"]'), memory: box('.metric-cell[data-metric="memory"]'),
      };
    });
    // Fixed physical 44px height in both presets, right below the canvas.
    expect(boxes.panel.height).toBeCloseTo(44, 0);
    expect(boxes.panel.y).toBeGreaterThanOrEqual(boxes.canvas.bottom - .01);
    expect(Math.abs(boxes.panel.x - boxes.canvas.x)).toBeLessThanOrEqual(.01);
    expect(Math.abs(boxes.panel.right - boxes.canvas.right)).toBeLessThanOrEqual(.01);
    // Row 1: CPU + GPU; row 2: network + memory.
    expect(boxes.cpu.y).toBeCloseTo(boxes.gpu.y, 0);
    expect(boxes.net.y).toBeCloseTo(boxes.memory.y, 0);
    expect(boxes.net.y).toBeGreaterThan(boxes.cpu.y + 10);
    expect(boxes.tip.y + boxes.tip.height).toBeLessThanOrEqual(boxes.canvas.y + .01);
    expect(boxes.tip.right).toBeLessThanOrEqual(boxes.canvas.right + .01);
    if (setup.scale === 1) {
      await page.locator('.weather-tag').click();
      await expect(page.locator('.tank-tip')).toHaveClass(/show/);
      const shown = await page.locator('.tank-tip').boundingBox();
      expect(shown!.y + shown!.height).toBeLessThanOrEqual(boxes.canvas.y + .01);
    }
    await context.close();
  }
});

test('right-click menu exposes every tank action', async ({ page }) => {
  await page.locator('.aquarium canvas').click({ button: 'right' });
  await expect(page.locator('.tank-menu')).toBeVisible();
  const labels = await page.locator('.tank-menu .menu-label').allTextContents();
  for (const label of ['撒一小撮鱼食', '开启水声', '显示鱼缸里的水', '隐藏时间', '认识附近的小家伙', '打开潮汐匣', '打开鱼缸客户端页面', '切换窗口层级（置顶）', '日常与设置', '收起工具栏', '收好鱼缸']) {
    expect(labels).toContain(label);
  }
  await page.locator('.menu-item', { hasText: '显示鱼缸里的水' }).click();
  await expect(page.locator('.tank-menu')).toBeHidden();
  await page.locator('.aquarium canvas').click({ button: 'right' });
  await expect(page.locator('.menu-item', { hasText: '隐藏鱼缸里的水' })).toBeVisible();
  await page.locator('.menu-item', { hasText: '隐藏时间' }).click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-clock', 'hidden');
  await expect(page.locator('.state-read')).toHaveText('潮汐平稳');
  await page.locator('.aquarium canvas').click({ button: 'right' });
  await expect(page.locator('.menu-item', { hasText: '显示时间' })).toBeVisible();
  await page.locator('.menu-item', { hasText: '显示时间' }).click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-clock', 'shown');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tank-menu')).toBeHidden();
});
test('rail hover descriptions and menu hover highlights follow the pointer', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 1 })));
  await page.reload();
  const feed = page.locator('.feed-btn');
  const scoop = page.locator('.scoop-btn');
  await feed.hover();
  await expect(page.locator('.rail-tip')).toBeVisible();
  await expect(page.locator('.rail-tip')).toContainText('撒一小撮鱼食');
  await expect(feed).toHaveClass(/is-hovered/);
  await scoop.hover();
  await expect(page.locator('.rail-tip')).toContainText('打开潮汐匣');
  await expect(feed).not.toHaveClass(/is-hovered/);
  await expect(scoop).toHaveClass(/is-hovered/);
  await page.mouse.move(10, 10);
  await expect(page.locator('.rail-tip')).toBeHidden();
  await expect(page.locator('.is-hovered')).toHaveCount(0);

  await page.locator('.aquarium canvas').click({ button: 'right' });
  await expect(page.locator('.tank-menu')).toBeVisible();
  const first = page.locator('.menu-item:not(:disabled)').nth(0);
  const second = page.locator('.menu-item:not(:disabled)').nth(1);
  await first.hover();
  await expect(first).toHaveClass(/is-hovered/);
  await second.hover();
  await expect(second).toHaveClass(/is-hovered/);
  await expect(first).not.toHaveClass(/is-hovered/);
  await expect(page.locator('.menu-item.is-hovered')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.tank-menu')).toBeHidden();
});
test('feeding has a cooldown so the feeding animation can finish', async ({ page }) => {
  const feed = page.locator('.feed-btn');
  await feed.click();
  await expect(feed).toBeDisabled();
  await page.keyboard.press('f');
  await expect(feed).toBeDisabled();
  await expect(feed).toBeEnabled({ timeout: 4500 });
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

test('settings window scrolls with the wheel inside its 520×640 body', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 520, height: 640 }, deviceScaleFactor: 2 });
  const page = await context.newPage(); await page.goto('/?view=settings'); await page.evaluate(() => document.fonts.ready);
  const body = page.locator('.set-body');
  const dims = await body.evaluate(node => ({ client: node.clientHeight, scroll: node.scrollHeight, overflow: getComputedStyle(node).overflowY }));
  expect(dims.overflow).toBe('auto');
  expect(dims.scroll).toBeGreaterThan(dims.client + 600);
  const box = await body.boundingBox(); expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.wheel(0, 900);
  await expect.poll(() => body.evaluate(node => node.scrollTop)).toBeGreaterThan(200);
  await context.close();
});

test('uses the pixel fish emblem as the brand mark in the tank and settings title bars', async ({ context }) => {
  const tank = await context.newPage();
  await tank.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 1 })));
  await tank.goto('/'); await tank.evaluate(() => document.fonts.ready);
  const tankMark = tank.locator('.plate .monogram .brand-mark');
  await expect(tankMark).toBeVisible();
  await expect(tankMark).toHaveAttribute('shape-rendering', 'crispEdges');
  await expect(tankMark).toHaveAttribute('viewBox', '0 0 16 16');
  expect(await tankMark.boundingBox()).toMatchObject({ width: 32, height: 32 });
  // the brand text stays readable next to the emblem and the state/caption badges do not overlap it
  await expect(tank.locator('.plate .brand-name')).toHaveText('潮汐窗');
  const plate = await tank.locator('.plate').boundingBox(); const state = await tank.locator('.state-plate').boundingBox();
  expect(plate && state && state.y).toBeGreaterThan(plate ? plate.y + plate.height - 1 : 0);
  const settings = await context.newPage(); await settings.goto('/?view=settings'); await settings.evaluate(() => document.fonts.ready);
  const setMark = settings.locator('.set-titlebar .set-mark .brand-mark');
  await expect(setMark).toBeVisible();
  await expect(setMark).toHaveAttribute('shape-rendering', 'crispEdges');
  expect(await setMark.boundingBox()).toMatchObject({ width: 48, height: 48 });
  const favicon = await context.request.get('/icon.svg'); expect(favicon.ok()).toBe(true);
  expect(await favicon.text()).toContain('shape-rendering="crispEdges"');
});

test('picks single fish or a school (single species or mixed) live, with the guardian dragon as a selectable species', async ({ context }) => {
  const tank = await context.newPage(); await tank.goto('/');
  const settings = await context.newPage(); await settings.goto('/?view=settings'); await settings.evaluate(() => document.fonts.ready);
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'school');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'clown,tangblue,tangyellow,puffer,angel,dragon');
  await expect(settings.getByRole('radio', { name: '多条' })).toBeChecked();
  await expect(settings.getByRole('switch', { name: '养一条龙' })).toHaveCount(0);
  await expect(settings.locator('.resident-preview')).toContainText('混合 10 条');
  await expect(settings.locator('.resident-preview')).toContainText('守护龙 ×1');
  await expect(settings.locator('.resident-preview')).toContainText('混合鱼种');
  // The dragon is just a species: unchecking it leaves the nine-fish school, checking it brings 阿曜 back.
  const dragonBox = settings.getByRole('checkbox', { name: /守护龙/ });
  await expect(dragonBox).toBeChecked();
  await dragonBox.uncheck();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'clown,tangblue,tangyellow,puffer,angel');
  await expect(settings.locator('.resident-preview')).toContainText('混合 9 条');
  await expect(settings.locator('.resident-preview')).not.toContainText('守护龙 ×');
  await dragonBox.check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'clown,tangblue,tangyellow,puffer,angel,dragon');
  // Single fish: keeps the first species, then switches to the blue tang alone.
  await settings.getByRole('radio', { name: '单条' }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'single');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'clown');
  await expect(tank.locator('.tank-tip')).toContainText('单条');
  await expect(settings.locator('.resident-preview')).toContainText('单条「栗子」小丑鱼');
  // Single dragon: 阿曜 lives alone.
  await settings.getByRole('radio', { name: /守护龙/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'dragon');
  await expect(tank.locator('.tank-tip')).toContainText('单条「阿曜」守护龙');
  await expect(settings.locator('.resident-preview')).toContainText('单条「阿曜」守护龙');
  await expect(settings.locator('.resident-preview')).toContainText('只养守护龙「阿曜」一位');
  await settings.getByRole('radio', { name: /蓝吊/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue');
  await expect(tank.locator('.tank-tip')).toContainText('蓝吊');
  await expect(settings.locator('.resident-preview')).toContainText('单条「涟漪」蓝吊');
  // School of a single species: six blue tangs and no dragon.
  await settings.getByRole('radio', { name: '多条' }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'school');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue');
  await expect(settings.locator('.resident-preview')).toContainText('6 条蓝吊');
  await expect(settings.locator('.resident-preview')).toContainText('单鱼种');
  // Mixed species: adding the puffer yields nine fish, then adding the dragon makes ten with 阿曜.
  await settings.getByRole('checkbox', { name: /河豚/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue,puffer');
  await expect(settings.locator('.resident-preview')).toContainText('混合 9 条');
  await expect(settings.locator('.resident-preview')).toContainText('河豚 ×4');
  await settings.getByRole('checkbox', { name: /守护龙/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue,puffer,dragon');
  await expect(settings.locator('.resident-preview')).toContainText('混合 10 条');
  await expect(settings.locator('.resident-preview')).toContainText('守护龙 ×1');
  // Persisted through reload of both windows.
  await tank.reload();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'school');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue,puffer,dragon');
  await settings.reload(); await settings.evaluate(() => document.fonts.ready);
  await expect(settings.getByRole('radio', { name: '多条' })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: /蓝吊/ })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: /河豚/ })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: /守护龙/ })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: /小丑鱼/ })).not.toBeChecked();
  const overflow = await settings.locator('.set-body').evaluate(node => ({ client: node.clientWidth, scroll: node.scrollWidth }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
  const unlabeled = await settings.locator('button').evaluateAll(nodes => nodes.filter(node => !(node.getAttribute('aria-label') ?? node.textContent ?? '').trim()).length);
  expect(unlabeled).toBe(0);
  await settings.locator('.species-section').evaluate(node => node.scrollIntoView({ block: 'start' }));
  await settings.screenshot({ path: '.qa/settings-residents.png' });
  await tank.screenshot({ path: '.qa/tank-mixed.png' });
});
test('migrates legacy theme and dragon settings into the new resident selection', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankTheme: 'turtle', dragon: false })));
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-residents', 'school');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-species', 'turtle-green,turtle-amber');
  // Old stores without dragon:false keep the dragon as the default species.
  await page.evaluate(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankTheme: 'turtle' })));
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-species', 'turtle-green,turtle-amber,dragon');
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

test('settings show SQLite-backed system status, memory tidy, clipboard history, and storage stats', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 520, height: 640 }, deviceScaleFactor: 2 });
  const page = await context.newPage(); await page.goto('/?view=settings'); await page.evaluate(() => document.fonts.ready);
  // Live readings and sparkline come from the browser preview data, never a fake zero.
  for (const key of ['cpu', 'memory', 'disk']) await expect(page.locator(`.metric-value[data-metric="${key}"]`)).toHaveText(/%$/);
  await expect(page.locator('.spark-cpu')).toHaveAttribute('d', /M/);
  await page.locator('.system-section').scrollIntoViewIfNeeded();
  await page.screenshot({ path: '.qa/settings-system-top.png' });
  await page.getByRole('button', { name: '整理内存' }).click();
  await expect(page.locator('.system-section .result-line').first()).toContainText('系统级整理需要管理员权限');
  await expect(page.locator('.system-section .result-line').first()).toContainText('实测可用内存增加约');
  await expect(page.getByRole('button', { name: '整理内存' })).toBeEnabled();
  // Clipboard preview: copy, pause, delete, clear history, clear system clipboard.
  await expect(page.getByRole('switch', { name: '暂停记录剪贴板' })).not.toBeChecked();
  await expect(page.locator('.clip-row')).toHaveCount(3);
  await page.locator('.clip-row').first().getByRole('button', { name: /复制到剪贴板/ }).click();
  await expect(page.locator('.clip-line')).toContainText('已写回系统剪贴板');
  await page.getByRole('switch', { name: '暂停记录剪贴板' }).check();
  await expect(page.locator('.clip-state')).toContainText('已暂停记录');
  await expect(page.getByRole('switch', { name: '暂停记录剪贴板' })).toBeChecked();
  await page.locator('.clip-row').first().getByRole('button', { name: /删除剪贴板记录/ }).click();
  await expect(page.locator('.clip-row')).toHaveCount(2);
  await page.getByRole('button', { name: '清空系统剪贴板' }).click();
  await expect(page.locator('.clip-line')).toContainText('已清空系统剪贴板');
  await page.getByRole('button', { name: '清空历史' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(0);
  await expect(page.locator('.clip-empty')).toContainText('还没有记录');
  await expect(page.locator('.storage-line')).toContainText('SQLite 占用');
  // No horizontal overflow and every button has an accessible name.
  const overflow = await page.locator('.set-body').evaluate(node => ({ client: node.clientWidth, scroll: node.scrollWidth }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
  const unlabeled = await page.locator('button').evaluateAll(nodes => nodes.filter(node => !(node.getAttribute('aria-label') ?? node.textContent ?? '').trim()).length);
  expect(unlabeled).toBe(0);
  await page.locator('.clip-card').scrollIntoViewIfNeeded();
  await page.screenshot({ path: '.qa/settings-system.png' });
  await context.close();
});

test('scenery spots answer hover and taps: invite, wait, poke out, then free again', async ({ page }) => {
  const box = await page.locator('.aquarium canvas').boundingBox();
  expect(box).not.toBeNull();
  const at = (lx: number, ly: number) => ({ x: box!.x + lx / 320 * box!.width, y: box!.y + ly / 280 * box!.height });
  const tag = page.locator('.weather-tag'); const tip = page.locator('.tank-tip');
  const cave = at(164, 224);
  // hover the cave mouth: the name tag describes the scenery, not a passing fish
  await page.mouse.move(cave.x, cave.y);
  await expect(tag).toHaveText('石洞 · TIDE CAVE');
  // tap to invite the nearest eligible resident; a second tap only asks it to wait
  await page.mouse.click(cave.x, cave.y);
  await expect(tip).toContainText('朝「石洞」游去');
  const called = (await tip.textContent())!.match(/^(.+?)听见了/)![1]!;
  await page.mouse.move(cave.x, cave.y);
  await expect(tag).toContainText(`石洞 · ${called}`);
  await page.mouse.click(cave.x, cave.y);
  await expect(tip).toContainText('石洞');
  // the occupant is released (or finishes its visit) and the cave reads as empty again
  await expect.poll(async () => {
    await page.mouse.move(200, 240); await page.mouse.move(cave.x, cave.y);
    return (await tag.textContent())?.trim();
  }, { timeout: 15000 }).toBe('石洞 · TIDE CAVE');
  await page.screenshot({ path: '.qa/scenery-cave.png' });
  // kelp and coral are interactive too
  const kelp = at(64, 184);
  await page.mouse.move(kelp.x, kelp.y);
  await expect(tag).toHaveText('海草 · KELP GROVE');
  await page.mouse.click(kelp.x, kelp.y);
  await expect(tip).toContainText('海草');
  const coral = at(247, 196);
  await page.mouse.move(coral.x, coral.y);
  await expect(tag).toHaveText('粉珊瑚 · PINK CORAL');
  await page.mouse.click(coral.x, coral.y);
  await expect(tip).toContainText('粉珊瑚');
});

test('whale-maid swimmer 小鲸 is selectable in settings and lives in the tank', async ({ context }) => {
  const tank = await context.newPage(); await tank.goto('/');
  const settings = await context.newPage(); await settings.goto('/?view=settings'); await settings.evaluate(() => document.fonts.ready);
  // The swimmer group now offers the whale maid alongside the three original swimmers.
  const swimmerGroup = settings.getByRole('group', { name: '泳者' });
  await expect(swimmerGroup.locator('.species-chip')).toHaveCount(4);
  await expect(swimmerGroup.locator('.species-chip').last()).toContainText('鲸鱼女仆');
  await expect(swimmerGroup.locator('.species-chip').last()).toContainText('小鲸');
  // Single whale maid.
  await settings.getByRole('radio', { name: '单条' }).check();
  await settings.getByRole('radio', { name: /鲸鱼女仆/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'single');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'swimmer-whale');
  await expect(tank.locator('.tank-tip')).toContainText('单条「小鲸」鲸鱼女仆');
  await expect(settings.locator('.resident-preview')).toContainText('单条「小鲸」鲸鱼女仆');
  // A school of six whale maids, then a mixed school with clownfish.
  await settings.getByRole('radio', { name: '多条' }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'swimmer-whale');
  await expect(settings.locator('.resident-preview')).toContainText('6 条鲸鱼女仆');
  await settings.getByRole('checkbox', { name: /小丑鱼/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'swimmer-whale,clown');
  await expect(settings.locator('.resident-preview')).toContainText('混合 9 条');
  await expect(settings.locator('.resident-preview')).toContainText('鲸鱼女仆 ×5');
  // The taller 48×36 sprite does not push the settings page or the preview strip sideways.
  const overflow = await settings.locator('.set-body').evaluate(node => ({ client: node.clientWidth, scroll: node.scrollWidth }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
  const preview = await settings.locator('.resident-preview').evaluate(node => ({ client: node.clientWidth, scroll: node.scrollWidth }));
  expect(preview.scroll).toBeLessThanOrEqual(preview.client);
  await settings.locator('.species-section').evaluate(node => node.scrollIntoView({ block: 'start' }));
  await settings.screenshot({ path: '.qa/settings-whale.png' });
  // Back to a single whale for the tank screenshot.
  await settings.getByRole('radio', { name: '单条' }).check();
  await settings.getByRole('radio', { name: /鲸鱼女仆/ }).check();
  await tank.bringToFront();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'swimmer-whale');
  await tank.waitForTimeout(600);
  await tank.screenshot({ path: '.qa/tank-whale.png' });
});
