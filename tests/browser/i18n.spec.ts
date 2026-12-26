import { expect, test } from '@playwright/test';

test('follows an English system language and can switch back to Chinese without reload', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 520, height: 640 } });
  const page = await context.newPage();
  await page.goto('/?view=settings');
  await expect(page.locator('.set-lockup strong')).toHaveText('Daily & Settings');
  await expect(page.locator('.language-choices')).toContainText('System');
  await expect(page.locator('.language-choices')).toContainText('English');
  await page.getByRole('radio', { name: '简体中文' }).check();
  await expect(page.locator('.set-lockup strong')).toHaveText('日常与设置');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await page.reload();
  await expect(page.locator('.set-lockup strong')).toHaveText('日常与设置');
  await context.close();
});

test('English tank labels render without restarting or changing the saved tank', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 640, height: 560 } });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('.brand-name')).toHaveText('Lantern Tide');
  await expect(page.locator('.feed-btn')).toHaveAttribute('aria-label', 'Drop a pinch of food (F)');
  await context.close();
});
