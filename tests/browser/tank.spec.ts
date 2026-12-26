import { expect, test } from '@playwright/test';

const settingsSection = (page: import('@playwright/test').Page, label: string) => page.locator('.set-nav-btn').filter({ hasText: label }).click();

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
test('the care rail folds away and restores without losing the drag grip', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 1 })));
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'open');
  await page.getByRole('button', { name: '收起工具栏' }).click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'collapsed');
  await expect(page.locator('.rail-toggle .control-label')).toHaveText('展开');
  await expect(page.locator('.tank-rail')).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('.drag-grip')).toBeVisible();
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'collapsed');
  await page.getByRole('button', { name: '展开工具栏' }).click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'open');
  await expect(page.locator('.feed-btn')).toBeVisible();
});

test('the compact top HUD stays inside safe bounds at both native scales', async ({ browser }) => {
  for (const setup of [
    { width: 320, height: 280, scale: 0.5, margin: 8, size: 'pet' },
    { width: 640, height: 560, scale: 1, margin: 14, size: 'full' },
  ]) {
    const context = await browser.newContext({ viewport: { width: setup.width, height: setup.height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.addInitScript(scale => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: scale })), setup.scale);
    await page.goto('/'); await page.evaluate(() => document.fonts.ready);
    const root = page.locator('.tide-root');
    await expect(root).toHaveAttribute('data-size', setup.size);
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => { const rect = document.querySelector(selector)!.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; };
      return { clock: box('.clock-plate'), controls: box('.top-controls'), rail: box('.tank-rail'), toggle: box('.rail-toggle'), grip: box('.drag-grip'), weather: box('.weather-tag') };
    });
    for (const item of [boxes.clock, boxes.controls, boxes.rail, boxes.weather]) {
      expect(item.x).toBeGreaterThanOrEqual(setup.margin - .01); expect(item.y).toBeGreaterThanOrEqual(setup.margin - .01);
      expect(item.x + item.width).toBeLessThanOrEqual(setup.width - setup.margin + .01);
      expect(item.y + item.height).toBeLessThanOrEqual(setup.height - setup.margin + .01);
    }
    expect(boxes.clock.width).toBeLessThanOrEqual(setup.width * .32);
    expect(boxes.clock.x + boxes.clock.width).toBeLessThan(boxes.controls.x);
    expect(boxes.controls.y + boxes.controls.height).toBeLessThan(boxes.rail.y);
    expect(boxes.toggle.height).toBeCloseTo(boxes.grip.height, 1);
    expect(boxes.grip.x).toBeCloseTo(boxes.toggle.x + boxes.toggle.width, 1);
    if (setup.size === 'pet') {
      // The companion readout is a transparent footer inside the clock plaque, not a detached floating badge.
      const stats = page.locator('.clock-plate .pet-stats');
      await expect(stats).toBeVisible();
      await expect(stats).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      const statsBox = (await stats.boundingBox())!;
      expect(statsBox.x).toBeGreaterThanOrEqual(boxes.clock.x - .01);
      expect(statsBox.x + statsBox.width).toBeLessThanOrEqual(boxes.clock.x + boxes.clock.width + .01);
      expect(statsBox.y).toBeGreaterThan(boxes.clock.y);
      expect(statsBox.y + statsBox.height).toBeLessThanOrEqual(boxes.clock.y + boxes.clock.height + .01);
      // It hangs below the clock face and still clears the reef's tallest pillar.
      expect(statsBox.y + statsBox.height).toBeLessThan(72);
      await expect(stats).toContainText('已运行');
      await expect(stats).toContainText('陪伴');
      await expect(page.locator('.clock-time')).toBeVisible();
      await expect(page.locator('.clock-plate .pet-stats')).toBeVisible();
      expect(boxes.clock.y + boxes.clock.height).toBeLessThan(72);
      // A koi that is still growing leaves the normal clock in place.
      const gatePage = await page.context().newPage();
      await gatePage.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 0.5, tankResidents: { mode: 'single', species: ['koi'] } })));
      await gatePage.goto('/'); await gatePage.evaluate(() => document.fonts.ready);
      await expect(gatePage.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
      await expect(gatePage.locator('.clock-time')).toBeVisible();
      await expect(gatePage.locator('.clock-plate .pet-stats')).toBeVisible();
      await gatePage.close();
      // Once the koi has grown for an hour the gate takes over the top centre;
      // the companion footer survives as a compact plaque underneath it.
      const readyPage = await page.context().newPage();
      await readyPage.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 0.5, tankResidents: { mode: 'single', species: ['koi'] } })));
      await readyPage.goto('/?koiMinutes=60'); await readyPage.evaluate(() => document.fonts.ready);
      await expect(readyPage.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
      await expect(readyPage.locator('.tide-root')).toHaveAttribute('data-gate-ready', 'on');
      await expect(readyPage.locator('.gate-prompt')).toBeVisible();
      await expect(readyPage.locator('.clock-time')).toBeVisible();
      await readyPage.locator('.gate-prompt').click();
      await expect(readyPage.locator('.gate-prompt')).toBeHidden();
      await expect(readyPage.locator('.tide-root')).toHaveAttribute('data-gate', 'on');
      await expect(readyPage.locator('.clock-time')).toBeHidden();
      const gateStats = readyPage.locator('.clock-plate .pet-stats');
      await expect(gateStats).toBeVisible();
      const gateBox = (await gateStats.boundingBox())!;
      expect(gateBox.y).toBeGreaterThanOrEqual(30);
      expect(gateBox.y + gateBox.height).toBeLessThan(72);
      await readyPage.close();
    }
    const toggle = page.locator('.rail-toggle');
    const resting = await toggle.evaluate(node => getComputedStyle(node).backgroundColor);
    await toggle.hover(); await expect.poll(() => toggle.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(resting);
    await toggle.focus();
    expect(await toggle.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
    await context.close();
  }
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
test('the compact drawer keeps clipboard text readable and gives each item local actions', async ({ page }) => {
  await page.locator('.scoop-btn').click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-mode', 'shelved');
  await expect(page.getByRole('tab', { name: /文件/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: /剪贴板/ }).click();
  await expect(page.getByRole('tab', { name: /剪贴板/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.clip-row')).toHaveCount(3);
  await expect(page.locator('.clip-row').first()).toContainText('潮汐窗 · 周五交付清单');
  await expect(page.locator('.shelf-actions')).toBeHidden();
  await expect(page.locator('.clip-foot')).toBeVisible();
  const readability = await page.locator('.clip-row p').first().evaluate(node => {
    const rect = node.getBoundingClientRect();
    return { width: rect.width, height: rect.height, fontSize: parseFloat(getComputedStyle(node).fontSize) };
  });
  expect(readability.width).toBeGreaterThan(150);
  expect(readability.height).toBeGreaterThan(14);
  expect(readability.fontSize).toBeGreaterThanOrEqual(11);
  await page.locator('.clip-row').first().getByRole('button', { name: /复制到剪贴板/ }).click();
  await expect(page.locator('.drawer-status')).toContainText('已写回系统剪贴板');
  await expect(page.locator('.drawer-status')).toHaveCSS('opacity', '1');
  await page.locator('.clip-row').first().getByRole('button', { name: /删除剪贴板记录/ }).click();
  await expect(page.locator('.clip-row')).toHaveCount(2);
  await expect(page.locator('.drawer-status')).toContainText('已删除这条剪贴板记录');
  await page.screenshot({ path: '.qa/clipboard-drawer.png' });
});
test('settings use a compact section navigator and persist only explicit local preferences', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 760, height: 680 }, deviceScaleFactor: 2 });
  const page = await context.newPage(); await page.goto('/?view=settings'); await page.evaluate(() => document.fonts.ready);
  const sound = page.getByRole('switch', { name: '细小的水声' }); await expect(sound).not.toBeChecked(); await sound.check();
  await expect(page.locator('.set-nav-btn')).toHaveCount(6);
  await expect(page.locator('.future-card')).toHaveCount(0);
  await settingsSection(page, '天气');
  await page.getByLabel('天气查询城市').fill('杭州'); await page.getByRole('button', { name: '看看窗外' }).click();
  await expect(page.locator('.forecast-result')).toContainText('杭州 · 22°C');
  await page.reload(); await expect(page.getByRole('switch', { name: '细小的水声' })).toBeChecked(); await settingsSection(page, '天气'); await expect(page.getByLabel('天气查询城市')).toHaveValue('杭州');
  const overflow = await page.locator('.set-body').evaluate(node => ({ client: node.clientWidth, scroll: node.scrollWidth }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
  await page.screenshot({ path: '.qa/settings.png' }); await context.close();
});

test('settings content scrolls inside the compact pane', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 760, height: 560 }, deviceScaleFactor: 2 });
  const page = await context.newPage(); await page.goto('/?view=settings'); await page.evaluate(() => document.fonts.ready);
  const body = page.locator('.set-body');
  const dims = await body.evaluate(node => ({ client: node.clientHeight, scroll: node.scrollHeight, overflow: getComputedStyle(node).overflowY }));
  expect(dims.overflow).toBe('auto');
  expect(dims.scroll).toBeGreaterThan(dims.client);
  const box = await body.boundingBox(); expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.wheel(0, 900);
  await expect.poll(() => body.evaluate(node => node.scrollTop)).toBeGreaterThan(40);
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
  expect(await setMark.boundingBox()).toMatchObject({ width: 40, height: 40 });
  const favicon = await context.request.get('/icon.svg'); expect(favicon.ok()).toBe(true);
  expect(await favicon.text()).toContain('shape-rendering="crispEdges"');
});

test('picks single fish or a school (single species or mixed) live; the koi comes along and the dragon stays locked', async ({ context }) => {
  const tank = await context.newPage(); await tank.goto('/');
  const settings = await context.newPage(); await settings.goto('/?view=settings'); await settings.evaluate(() => document.fonts.ready);
  await settingsSection(settings, '缸里');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'school');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'clown,tangblue,tangyellow,puffer,angel,koi');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
  await expect(tank.locator('.gate-prompt')).toBeHidden();
  await expect(tank.locator('.clock-time')).toBeVisible();
  await expect(settings.getByRole('radio', { name: '多条' })).toBeChecked();
  await expect(settings.locator('.resident-preview')).toContainText('混合 7 条');
  await expect(settings.locator('.resident-preview')).toContainText('龙鲤 ×1');
  await expect(settings.locator('.resident-preview')).toContainText('混合鱼种');
  // The guardian dragon is locked until a koi leaps the gate: its chip cannot be ticked.
  const dragonBox = settings.getByRole('checkbox', { name: /守护龙/ });
  await expect(dragonBox).toBeDisabled();
  await expect(settings.locator('.species-note').last()).toContainText('未解锁');
  // The koi is a species like any other: unchecking it leaves the six-fish school,
  // and adding it back still keeps the gate hidden until the one-hour mark.
  const koiBox = settings.getByRole('checkbox', { name: /龙鲤/ });
  await koiBox.uncheck();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'clown,tangblue,tangyellow,puffer,angel');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
  await expect(settings.locator('.resident-preview')).toContainText('混合 6 条');
  await koiBox.check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'clown,tangblue,tangyellow,puffer,angel,koi');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
  await expect(tank.locator('.clock-time')).toBeVisible();
  // Single fish: keeps the first species, then switches to the blue tang alone.
  await settings.getByRole('radio', { name: '单条' }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'single');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'clown');
  await expect(tank.locator('.tank-tip')).toContainText('单条');
  await expect(settings.locator('.resident-preview')).toContainText('单条「栗子」小丑鱼');
  // A locked dragon cannot be the single resident; the koi can.
  await expect(settings.getByRole('radio', { name: /守护龙/ })).toBeDisabled();
  await settings.getByRole('radio', { name: /龙鲤/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'koi');
  await expect(settings.locator('.resident-preview')).toContainText('单条「阿鲤」龙鲤');
  await settings.getByRole('radio', { name: /蓝吊/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue');
  await expect(tank.locator('.tank-tip')).toContainText('蓝吊');
  await expect(settings.locator('.resident-preview')).toContainText('单条「涟漪」蓝吊');
  // School of a single species: four blue tangs, no koi, no dragon.
  await settings.getByRole('radio', { name: '多条' }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'school');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue');
  await expect(settings.locator('.resident-preview')).toContainText('4 条蓝吊');
  await expect(settings.locator('.resident-preview')).toContainText('单鱼种');
  // Mixed species: adding the puffer yields six fish, then the koi makes seven (it does not count toward the cap).
  await settings.getByRole('checkbox', { name: /河豚/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue,puffer');
  await expect(settings.locator('.resident-preview')).toContainText('混合 6 条');
  await expect(settings.locator('.resident-preview')).toContainText('河豚 ×3');
  await settings.getByRole('checkbox', { name: /龙鲤/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue,puffer,koi');
  await expect(settings.locator('.resident-preview')).toContainText('混合 7 条');
  await expect(settings.locator('.resident-preview')).toContainText('龙鲤 ×1');
  // Persisted through reload of both windows.
  await tank.reload();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-residents', 'school');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'tangblue,puffer,koi');
  await settings.reload(); await settings.evaluate(() => document.fonts.ready);
  await settingsSection(settings, '缸里');
  await expect(settings.getByRole('radio', { name: '多条' })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: /蓝吊/ })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: /河豚/ })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: /龙鲤/ })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: /守护龙/ })).toBeDisabled();
  await expect(settings.getByRole('checkbox', { name: /小丑鱼/ })).not.toBeChecked();
  const overflow = await settings.locator('.set-body').evaluate(node => ({ client: node.clientWidth, scroll: node.scrollWidth }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
  const unlabeled = await settings.locator('button').evaluateAll(nodes => nodes.filter(node => !(node.getAttribute('aria-label') ?? node.textContent ?? '').trim()).length);
  expect(unlabeled).toBe(0);
  await settings.locator('.species-section').evaluate(node => node.scrollIntoView({ block: 'start' }));
  await settings.screenshot({ path: '.qa/settings-residents.png' });
  await tank.screenshot({ path: '.qa/tank-mixed.png' });
});
test('the koi needs an open hour before it may leap the gate; then it becomes 阿曜 and unlocks the dragon', async ({ page }) => {
  await page.goto('/?koiMinutes=58');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
  await expect(page.locator('.gate-prompt')).toBeHidden();
  await expect(page.locator('.clock-time')).toBeVisible();
  await expect(page.locator('.tank-tip')).not.toContainText('可以跃龙门');
  await expect(page.locator('.state-stats')).toContainText('已运行');
  const box = (await page.locator('.aquarium canvas').boundingBox())!;
  const gate = { x: box.x + 160 / 320 * box.width, y: box.y + 16 / 280 * box.height };
  await page.mouse.click(gate.x, gate.y);
  await expect(page.locator('.tank-tip')).not.toContainText('要满 1 小时才有资格');
  await page.goto('/?koiMinutes=60');
  // Readiness is a compact prompt and the clock stays in place until the user
  // invites the gate. Clicking starts the gate descent and leap in one gesture.
  await expect(page.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-gate-ready', 'on');
  await expect(page.locator('.gate-prompt')).toBeVisible();
  await expect(page.locator('.clock-time')).toBeVisible();
  await expect(page.locator('.tank-tip')).toContainText('可以跃龙门');
  await page.locator('.gate-prompt').click();
  // The gate descends over 1.5 s, so an early frame exposes fewer gate pixels
  // than the fully landed gate. The top canvas band contains no other scenery.
  await expect(page.locator('.tide-root')).toHaveAttribute('data-gate', 'on');
  await expect(page.locator('.gate-prompt')).toBeHidden();
  await expect(page.locator('.tank-tip')).toContainText('朝龙门跃去');
  await expect(page.locator('.clock-time')).toBeHidden();
  const gatePixels = () => page.locator('.aquarium canvas').evaluate(canvas => {
    const ctx = (canvas as HTMLCanvasElement).getContext('2d')!;
    const data = ctx.getImageData(134 * 2, 0, 52 * 2, 60).data;
    let count = 0; for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count++;
    return count;
  });
  const entering = await gatePixels();
  await page.waitForTimeout(1650);
  const landed = await gatePixels();
  expect(entering).toBeGreaterThan(0);
  expect(landed).toBeGreaterThan(entering);
  await expect(page.locator('.gate-banner')).toHaveClass(/show/);
  await expect(page.locator('.gate-banner')).toContainText('鱼跃龙门');
  await expect(page.locator('.gate-banner')).toContainText('守护龙「阿曜」已解锁');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-species', /dragon/);
  // A reload keeps the unlock and the dragon, and the gate is gone with the koi.
  await page.goto('/');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-species', /dragon/);
  await expect(page.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
});
test('an unlocked koi can be prepared for a permanent replay from settings while normal raising stays available', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 640, height: 560 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({
    tankScale: 1,
    tankResidents: { mode: 'single', species: ['dragon'] },
  })));
  const tank = await context.newPage();
  const settings = await context.newPage();
  await tank.goto('/');
  await settings.goto('/?view=settings'); await settings.evaluate(() => document.fonts.ready);
  await settingsSection(settings, '缸里');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'dragon');
  const prepare = settings.getByRole('button', { name: '准备鱼跃龙门' });
  await expect(prepare).toBeVisible();
  await expect(settings.locator('.koi-replay-line')).toContainText('首次跃门已永久解锁');
  await expect(tank.locator('.gate-prompt')).toBeHidden();
  await prepare.click();
  await expect(settings.locator('.koi-replay-line')).toContainText('已准备好');
  await expect(settings.getByRole('radio', { name: /龙鲤/ })).toBeChecked();
  await expect(settings.locator('.species-note').first()).toContainText('鱼苗');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'koi');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-gate', 'off');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-gate-ready', 'on');
  await expect(tank.locator('.clock-time')).toBeVisible();
  await expect(tank.locator('.gate-prompt')).toBeVisible();
  await tank.locator('.gate-prompt').click();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-gate', 'on');
  await expect(tank.locator('.gate-prompt')).toBeHidden();
  await context.close();
});
test('the top-right toolbar hides, peeks at the corner, and can be restored from settings', async ({ page, context }) => {
  await page.evaluate(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 1 })));
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-topbar', 'shown');
  await expect(page.locator('.top-controls .control-label')).toHaveText(['收起', '拖动', '隐藏']);
  await expect(page.locator('.rail-toggle')).toHaveAttribute('data-tip', '收起右侧照料栏');
  await page.getByRole('button', { name: '隐藏右上角工具栏' }).click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-topbar', 'hidden');
  await expect(page.locator('.top-controls')).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('.topbar-reveal')).toBeVisible();
  await page.mouse.move(560, 30);
  await expect(page.locator('.tide-root')).toHaveAttribute('data-topbar', 'peek');
  await page.mouse.move(200, 300);
  await expect(page.locator('.tide-root')).toHaveAttribute('data-topbar', 'hidden', { timeout: 3000 });
  await page.locator('.topbar-reveal').click();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-topbar', 'peek');
  await expect(page.locator('.top-controls')).toHaveAttribute('aria-hidden', 'false');
  await page.mouse.move(200, 300);
  await expect(page.locator('.tide-root')).toHaveAttribute('data-topbar', 'hidden', { timeout: 3000 });
  await page.reload();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-topbar', 'hidden');
  const settings = await context.newPage(); await settings.goto('/?view=settings');
  await settings.getByRole('switch', { name: '隐藏右上角工具栏' }).uncheck();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-topbar', 'shown');
  await settings.getByRole('switch', { name: '收起右侧照料竖栏' }).check();
  await expect(page.locator('.tide-root')).toHaveAttribute('data-rail', 'collapsed');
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
  await settingsSection(page, '系统');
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
  await settingsSection(page, '数据');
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
  // The scene has a bedtime (23:00–06:00) that fills the spots with sleepers; pin the clock to noon.
  await page.clock.install({ time: new Date(2026, 11, 23, 12, 0, 0) });
  await page.reload();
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
  await settingsSection(settings, '缸里');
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
  // A school of four whale maids, then a six-fish mixed school with clownfish.
  await settings.getByRole('radio', { name: '多条' }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'swimmer-whale');
  await expect(settings.locator('.resident-preview')).toContainText('4 条鲸鱼女仆');
  await settings.getByRole('checkbox', { name: /小丑鱼/ }).check();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-species', 'swimmer-whale,clown');
  await expect(settings.locator('.resident-preview')).toContainText('混合 6 条');
  await expect(settings.locator('.resident-preview')).toContainText('鲸鱼女仆 ×3');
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

test('hardware mapping: labelled preview readings become boiling water, exact status lines and keep transparent water', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 640, height: 560 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 1 })));
  await page.goto('/?temp=94&cpu=88&memory=92&battery=8&charging=0&disk=4');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-size', 'full');
  // Two 5 s samples confirm the stage; startup quotes wait 10 s.
  await expect.poll(() => page.evaluate(() => ({ ...document.body.dataset })), { timeout: 18_000 }).toMatchObject({
    heat: 'boiling', flow: 'surge', pressure: 'critical', tide: 'critical', storage: 'critical',
  });
  await expect(page.locator('.state-read')).toContainText('水像烧开了');
  await expect(page.locator('.tank-tip')).toContainText('设备温度 94°C（实测）');
  await expect(page.locator('.tank-tip')).toContainText('水已经咕嘟咕嘟了');
  await expect(page.locator('.state-plate')).toHaveAttribute('aria-label', /水像烧开了.*设备温度 94°C/);
  // Clicking the status plate opens exact readings and the source, and hides the transient tip to avoid overlap.
  await page.locator('.state-plate').click();
  const detail = page.locator('.state-detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('潮水很急 · CPU 88%');
  await expect(detail).toContainText('水色偏浑 · 内存 92%');
  await expect(detail).toContainText('设备温度 94°C（实测）');
  await expect(detail).toContainText('电量 8%（未接电）');
  await expect(detail).toContainText('磁盘可用不足 5%');
  await expect(page.locator('.tank-tip')).not.toHaveClass(/show/);
  const boxes = await page.evaluate(() => {
    const box = (selector: string) => { const r = document.querySelector(selector)!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
    return { clock: box('.clock-plate'), detail: box('.state-detail') };
  });
  expect(boxes.detail.x).toBeGreaterThanOrEqual(0);
  expect(boxes.detail.x + boxes.detail.width).toBeLessThanOrEqual(640);
  expect(boxes.detail.y).toBeGreaterThanOrEqual(boxes.clock.y + boxes.clock.height - 1);
  // Warm tint / fog use source-atop: empty desktop pixels stay fully transparent.
  const alpha = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!; const ctx = canvas.getContext('2d')!;
    const points: readonly (readonly [number, number])[] = [[4, 4], [316, 6], [4, 276], [316, 120]];
    return points.map(([x, y]) => ctx.getImageData(x * 4, y * 4, 1, 1).data[3]);
  });
  expect(alpha).toEqual([0, 0, 0, 0]);
  await context.close();
});

test('hardware mapping: unknown sensors stay neutral and are explained without invented values', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 640, height: 560 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('lantern-tide-settings', JSON.stringify({ tankScale: 1 })));
  await page.goto('/?temp=&thermal=&battery=&disk=');
  await expect(page.locator('.tide-root')).toHaveAttribute('data-size', 'full');
  await expect.poll(() => page.evaluate(() => ({ ...document.body.dataset }))).toMatchObject({ heat: 'unknown', tide: 'unknown', storage: 'unknown' });
  await expect(page.locator('.state-read')).toContainText('潮汐平稳');
  await page.locator('.state-plate').click();
  const detail = page.locator('.state-detail');
  await expect(detail).toContainText('未读到温度，不触发沸腾');
  await expect(detail).toContainText('电量未知，不触发潮位');
  await expect(detail).toContainText('磁盘可用未知，礁床保持原样');
  await expect(detail).not.toContainText('°C');
  await context.close();
});

test('settings show temperature, thermal state and battery sources, with a mapping switch', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 520, height: 640 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto('/?view=settings&temp=94&thermal=critical&battery=8&charging=0&disk=4');
  await page.evaluate(() => document.fonts.ready);
  const row = (key: string) => page.locator(`.metric-value[data-metric="${key}"]`);
  await expect(row('temperature')).toHaveText('94°C · 预览');
  await expect(row('thermal')).toHaveText('critical · 临界');
  await expect(row('battery')).toHaveText('8% · 未接电 · 预览');
  await expect(row('disk')).toHaveText('4%');
  const mapping = page.getByRole('switch', { name: '随系统状态变化' });
  await expect(mapping).toBeChecked();
  await mapping.uncheck();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-settings') ?? '{}').hardwareMapping)).toBe(false);
  await context.close();
});
