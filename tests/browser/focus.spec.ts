import { expect, test } from '@playwright/test';

test('Tide Focus opens from the clock, starts, pauses, resumes and cancels', async ({ page }) => {
  await page.goto('/');
  await page.locator('.clock-face').click();
  await expect(page.locator('.focus-sheet')).toBeVisible();
  await expect(page.locator('.focus-time')).toHaveText('25:00');
  await page.getByRole('radio', { name: '15 min' }).check();
  await expect(page.locator('.focus-time')).toHaveText('15:00');
  await page.locator('.focus-primary').click();
  await expect(page.locator('.focus-primary')).toHaveText('暂停');
  await expect(page.locator('.focus-cancel')).toBeVisible();
  await page.locator('.focus-primary').click();
  await expect(page.locator('.focus-primary')).toHaveText('继续');
  await page.locator('.focus-primary').click();
  await expect(page.locator('.focus-primary')).toHaveText('暂停');
  await page.locator('.focus-cancel').click();
  await expect(page.locator('.focus-primary')).toHaveText('开始专注');
  await expect(page.locator('.focus-time')).toHaveText('15:00');
  await page.locator('.focus-close').click();
  await expect(page.locator('.focus-sheet')).toBeHidden();
});

test('a completed session advances Tide Glow and consumes its pending Golden Morsel', async ({ page }) => {
  await page.addInitScript(() => {
    const now = Date.now();
    localStorage.setItem('lantern-tide-echo', JSON.stringify({
      focus: { status: 'idle', durationMinutes: 15, remainingSeconds: 900, endsAt: null, sessionId: null },
      tideGlow: 25,
      goldScale: false,
      pendingGoldenFeed: true,
      dailyFeedCount: 1,
      dailyFeedDay: new Date(now).toLocaleDateString('en-CA'),
    }));
  });
  await page.goto('/');
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('lantern-tide-echo') ?? '{}').pendingGoldenFeed)).toBe(false);
  await expect(page.locator('.tide-root')).toHaveAttribute('data-tide-glow', '25');
});
