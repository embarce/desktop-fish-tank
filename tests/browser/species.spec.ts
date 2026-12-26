import { expect, test } from '@playwright/test';

declare const Buffer: { from(input: Uint8Array): Uint8Array };

test.beforeEach(async ({ page }) => {
  await page.goto('/?view=species');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.sp-title h1')).toHaveText('物种志');
  await page.evaluate(() => document.fonts.ready);
});

test('shows the eight-line codex, locked progress and individual care details', async ({ page }) => {
  await expect(page.locator('.sp-card')).toHaveCount(8);
  await expect(page.locator('.sp-tab').nth(0)).toContainText('物种图鉴8');
  await expect(page.locator('.sp-tab').nth(1)).toContainText('我的水域5');
  await expect(page.locator('.sp-detail')).toContainText('小丑鱼苗');
  await page.getByRole('button', { name: /绿海龟/ }).click();
  await expect(page.locator('.sp-detail')).toContainText('成就解锁');
  await expect(page.locator('.sp-detail')).toContainText('陪伴一小时');
  await expect(page.getByRole('button', { name: '凝形一只' })).toHaveCount(0);
  await page.getByRole('button', { name: /河豚/ }).click();
  await expect(page.locator('.sp-detail')).toContainText('成长形态');
  const unlabeled = await page.locator('button:visible').evaluateAll(nodes => nodes.filter(node => !(node.getAttribute('aria-label') ?? node.textContent ?? '').trim()).length);
  expect(unlabeled).toBe(0);
});

test('generates, edits, publishes and sends a custom species into the tank', async ({ page, context }) => {
  await page.getByRole('button', { name: /创作工坊/ }).click();
  await expect(page.locator('.sp-start-card')).toHaveCount(4);
  await expect(page.locator('.sp-start-card').nth(3)).toContainText('外部模型灵感');
  await page.getByRole('button', { name: '生成起点' }).click();
  await expect(page.locator('.sp-editor-canvas')).toBeVisible();
  await expect(page.locator('.sp-check')).toContainText('可以发布');

  // Draw one pixel on the 32×32 backing canvas through the real pointer path.
  const canvas = page.locator('.sp-editor-canvas');
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByRole('button', { name: '加外轮廓' }).click();
  await page.getByRole('button', { name: '发布当前版本' }).click();
  await expect(page.locator('.sp-status')).toContainText('已发布');
  await expect(page.locator('.sp-card')).toHaveCount(9);

  await page.getByRole('button', { name: '凝形一只' }).click();
  await expect(page.locator('.sp-status')).toContainText('已经在我的水域里');
  await page.getByRole('button', { name: '加入鱼缸' }).click();
  await expect(page.locator('.sp-status')).toContainText('已经入缸');
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-codex-v1') ?? 'null'));
  expect(state.customSpecies).toHaveLength(1);
  expect(state.customSpecies[0].forms[0].art.frames).toHaveLength(3);
  expect(state.tankCustomIds).toEqual([state.customSpecies[0].id]);
  expect(state.creatures.at(-1).inTank).toBe(true);
  const tank = await context.newPage();
  await tank.goto('/'); await expect(tank.locator('.tide-root')).toBeVisible();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-custom-residents', '1');
  await tank.close();
});

test('imports a real local PNG as a draft without invoking a network service', async ({ page }) => {
  await page.getByRole('button', { name: /创作工坊/ }).click();
  const bytes = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = '#287b99'; ctx.fillRect(9, 8, 15, 17); ctx.fillStyle = '#ffd966'; ctx.fillRect(13, 12, 4, 4);
    const raw = atob(canvas.toDataURL('image/png').split(',')[1]!); return Array.from(raw, char => char.charCodeAt(0));
  });
  const png = Buffer.from(Uint8Array.from(bytes));
  await page.locator('input[type=file][accept="image/png,image/webp,image/jpeg"]').setInputFiles({ name: 'reef.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('.sp-editor-canvas')).toBeVisible();
  await expect(page.locator('input[aria-label="物种名"]')).toHaveValue('reef');
  await expect(page.locator('.sp-check')).toContainText('可以发布');
  const stateBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-codex-v1') ?? 'null'));
  expect(stateBefore.stats.imports).toBe(1);
});

test('previews requirements and commits an evolution only after explicit confirmation', async ({ page }) => {
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-codex-v1') ?? 'null'));
  const clown = state.creatures.find((creature: { speciesId: string }) => creature.speciesId === 'clown');
  clown.openSeconds = 900; clown.growth = 40; clown.level = 2; clown.levelProgress = 0; clown.bodySize = 40;
  await page.evaluate(next => localStorage.setItem('lantern-tide-codex-v1', JSON.stringify(next)), state);
  await page.reload();
  await expect(page.locator('.sp-creature-panel')).toContainText('Lv.2 / 5');
  await expect(page.locator('.sp-creature-panel')).toContainText('匀称 · 40 / 52');
  await expect(page.locator('.sp-edge')).toContainText('熟悉礁石');
  await expect(page.locator('.sp-edge')).toContainText('进化等级达到 Lv.2');
  await expect(page.locator('.sp-edge')).toContainText('已满足');
  const evolve = page.getByRole('button', { name: '准备进化' });
  await expect(evolve).toBeEnabled();
  await evolve.click();
  await expect(page.locator('.sp-status')).toContainText('承受闪电，进化为礁栖小丑鱼');
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-codex-v1') ?? 'null'));
  const changed = after.creatures.find((creature: { id: string }) => creature.id === clown.id);
  expect(changed.formId).toBe('reef');
  expect(changed.history).toHaveLength(1);
  expect(after.stats.evolutions).toBe(1);
});

test('uses level and body size to separate compact and heavy evolution branches', async ({ page }) => {
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-codex-v1') ?? 'null'));
  const puffer = state.creatures.find((creature: { speciesId: string }) => creature.speciesId === 'puffer');
  Object.assign(puffer, { formId: 'spike', openSeconds: 1500, level: 3, levelProgress: 0, bodySize: 60, growth: 85, traits: { vitality: 6, spirit: 6, affinity: 2 } });
  await page.evaluate(next => localStorage.setItem('lantern-tide-codex-v1', JSON.stringify(next)), state);
  await page.reload();
  await page.getByRole('button', { name: /河豚/ }).click();
  const heavy = page.locator('.sp-edge').filter({ hasText: '重甲路线' });
  const compact = page.locator('.sp-edge').filter({ hasText: '霞光路线' });
  await expect(heavy).toContainText('体型达到 60');
  await expect(compact).toContainText('当前 60，需不高于 59');
  await expect(compact.getByRole('button', { name: '还差一些条件' })).toBeDisabled();
  await heavy.getByRole('button', { name: '选择这条路线', exact: true }).click();
  await expect(heavy.getByRole('button', { name: '准备进化', exact: true })).toBeEnabled();
  await heavy.getByRole('button', { name: '准备进化', exact: true }).click();
  await expect(page.locator('.sp-status')).toContainText('承受闪电，进化为重甲豚');
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-codex-v1') ?? 'null'));
  expect(after.creatures.find((creature: { speciesId: string }) => creature.speciesId === 'puffer').formId).toBe('armor');
});

test('keeps the species workshop complete at both the narrow minimum and wide default window', async ({ page }) => {
  for (const viewport of [{ width: 760, height: 620 }, { width: 960, height: 700 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/?view=species'); await page.evaluate(() => localStorage.clear()); await page.reload();
    await page.getByRole('button', { name: /创作工坊/ }).click();
    await page.getByRole('button', { name: '生成起点' }).click();
    await page.getByRole('button', { name: /成长形态/ }).click();
    await expect(page.locator('.sp-editor-canvas')).toBeVisible();
    await expect(page.locator('.sp-condition-row')).toContainText('等级');
    const layout = await page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('.sp-content')!;
      const contentRect = content.getBoundingClientRect();
      const visible = [...content.querySelectorAll<HTMLElement>('input,select,textarea,button')].filter(node => node.getClientRects().length > 0);
      const clipped = visible.filter(node => { const rect = node.getBoundingClientRect(); return rect.left < contentRect.left - 1 || rect.right > contentRect.right + 1; }).length;
      const close = document.querySelector<HTMLElement>('.sp-close')!.getBoundingClientRect();
      return { scroll: content.scrollWidth, client: content.clientWidth, clipped, closeRight: innerWidth - close.right };
    });
    expect(layout.scroll).toBeLessThanOrEqual(layout.client + 1);
    expect(layout.clipped).toBe(0);
    expect(layout.closeRight).toBeLessThan(40);
  }
});

test('plays mixed-school evolutions one by one with lightning and fireworks in roster order', async ({ page, context }) => {
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-codex-v1') ?? 'null'));
  for (const creature of state.creatures) {
    if (creature.speciesId === 'clown' || creature.speciesId === 'tangblue') Object.assign(creature, { openSeconds: 900, growth: 40, level: 2, levelProgress: 0, bodySize: 40 });
  }
  await page.evaluate(next => localStorage.setItem('lantern-tide-codex-v1', JSON.stringify(next)), state);
  await page.reload();
  const tank = await context.newPage(); await tank.goto('/'); await expect(tank.locator('.tide-root')).toBeVisible();
  await page.getByRole('button', { name: /我的水域/ }).click();
  await page.getByRole('button', { name: '连续进化 2 位' }).click();
  const label = tank.locator('.evolution-cinematic .evo-label');
  await expect(label).toContainText('第 1 / 2 位', { timeout: 3500 });
  await expect(tank.locator('.evo-bolt')).toBeVisible();
  await expect(tank.locator('.evo-sparks i')).toHaveCount(24);
  await expect(label).toContainText('第 2 / 2 位', { timeout: 4500 });
  await expect(page.locator('.sp-status')).toContainText('连续进化完成：2 / 2', { timeout: 7000 });
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-codex-v1') ?? 'null'));
  const evolved = after.creatures.filter((creature: { history: unknown[] }) => creature.history.length > 0).map((creature: { speciesId: string; history: unknown[] }) => creature.speciesId);
  expect(evolved.slice(0, 2)).toEqual(['clown', 'tangblue']);
  await tank.close();
});
