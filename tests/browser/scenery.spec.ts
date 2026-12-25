import { expect, test } from '@playwright/test';

declare const Buffer: { from(input: Uint8Array): Uint8Array };

test.beforeEach(async ({ page }) => {
  await page.goto('/?view=species');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.sp-title h1')).toHaveText('物种志');
  await page.getByRole('button', { name: /造景方案/ }).click();
  await expect(page.locator('.sc-preview-canvas')).toBeVisible();
});

test('edits, saves and applies a scenery scheme to the tank', async ({ page, context }) => {
  await expect(page.locator('.sc-card')).toHaveCount(5);
  await page.locator('.sc-card').filter({ hasText: '海藻庭院' }).click();
  await page.getByRole('button', { name: '+ 贝壳' }).click();
  await expect(page.locator('.sc-prop-card')).toContainText('贝壳');
  const xInput = page.getByRole('spinbutton', { name: '装饰横坐标' });
  await xInput.fill('123'); await xInput.blur();
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect(page.locator('.sp-status')).toContainText('已保存并应用到鱼缸');
  const workspace = await page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-scenery-v1') ?? 'null'));
  expect(workspace.activeId).toBe('scenery-kelp');
  const saved = workspace.designs.find((design: { id: string }) => design.id === 'scenery-kelp');
  expect(saved.props).toHaveLength(7);
  expect(saved.props.at(-1).x).toBe(123);

  const tank = await context.newPage();
  await tank.goto('/'); await expect(tank.locator('.tide-root')).toBeVisible();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-scenery', 'scenery-kelp');
  await tank.close();
});

test('supports keyboard nudging and local package import without changing fixed interaction spots', async ({ page }) => {
  await page.locator('.sc-card').filter({ hasText: '默认礁景' }).click();
  await page.getByRole('button', { name: '+ 海星' }).click();
  const before = Number(await page.getByRole('spinbutton', { name: '装饰横坐标' }).inputValue());
  await page.locator('.sc-preview-canvas').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('spinbutton', { name: '装饰横坐标' })).toHaveValue(String(before + 2));

  const packageJson = JSON.stringify({ format: 'tidescenery', formatVersion: 1, design: {
    id: 'imported-scenery', version: 1, name: '导入的潮灯礁', description: '本机导入', theme: 'dusk',
    props: [{ id: 'p1', kind: 'lantern', x: 250, y: 140, layer: 'front', scale: 1, flip: false }], createdAt: '2026-12-25T00:00:00Z', updatedAt: '2026-12-25T00:00:00Z',
  } });
  const bytes = new TextEncoder().encode(packageJson);
  await page.locator('input[type=file][accept=".tidescenery,application/json"]').setInputFiles({ name: 'tide.tidescenery', mimeType: 'application/json', buffer: Buffer.from(bytes) });
  await expect(page.locator('.sp-status')).toContainText('已导入');
  await expect(page.locator('.sc-card')).toHaveCount(6);
  await expect(page.locator('.sc-card').filter({ hasText: '导入的潮灯礁' })).toBeVisible();
  await expect(page.locator('.sc-fixed-note')).toContainText('继续固定');
  await expect(page.locator('.sc-fixed-note')).toContainText('可以移动或取消');
});

test('exports the selected scheme as a local .tidescenery file', async ({ page }) => {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/scenery-classic-v1\.tidescenery$/);
  await expect(page.locator('.sp-status')).toContainText('本机造景包下载');
});

test('cancels and moves functional objects and lets the tank use the new anchors', async ({ page, context }) => {
  await page.locator('.sc-card').filter({ hasText: '默认礁景' }).click();
  await page.locator('.sc-object-row').filter({ hasText: '神奇海螺' }).click();
  await page.getByRole('button', { name: '取消这个造景' }).click();
  await expect(page.locator('.sc-object-row').filter({ hasText: '神奇海螺' })).toContainText('已隐藏');

  await page.locator('.sc-object-row').filter({ hasText: '西侧盘龙柱' }).click();
  const x = page.getByRole('spinbutton', { name: '造景对象横坐标' });
  await x.fill('112'); await x.blur();
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect(page.locator('.sp-status')).toContainText('已保存并应用到鱼缸');

  const tank = await context.newPage();
  await tank.goto('/'); await expect(tank.locator('.tide-root')).toBeVisible();
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-scenery-conch', 'off');
  await expect(tank.locator('.tide-root')).toHaveAttribute('data-scenery-pillars', 'pillar-west:112,pillar-east:206');
  await expect(tank.locator('.conch-hit')).toBeHidden();
  await tank.close();
});

test('includes the shipwreck preset as a movable large scenery object', async ({ page }) => {
  const card = page.locator('.sc-card').filter({ hasText: '沉船秘境' });
  await expect(card).toContainText('沉船秘境');
  await card.click();
  await page.locator('.sc-object-row').filter({ hasText: '沉船' }).click();
  await expect(page.locator('.sc-object-card')).toContainText('沉船只影响观感');
  await page.getByRole('button', { name: '放大到 2×' }).click();
  await expect(page.getByRole('button', { name: '缩小到 1×' })).toBeVisible();
});
