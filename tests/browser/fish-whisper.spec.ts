import { expect, test } from '@playwright/test';

async function installEvening(page: import('@playwright/test').Page, settings: Record<string, unknown>) {
  await page.clock.install({ time: new Date('2026-12-25T19:05:00') });
  await page.addInitScript(value => {
    localStorage.setItem('lantern-tide-settings', JSON.stringify(value));
    localStorage.removeItem('lantern-tide-daily-fish');
  }, settings);
}

test('local fish inner voice appears with an attention motion when the model is off', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { const host = new URL(request.url()).hostname; if (!['127.0.0.1', 'localhost'].includes(host)) requests.push(request.url()); });
  await installEvening(page, { fishWhisper: true, fishWhisperModel: false, tankScale: 1 });
  await page.goto('/?runMinutes=12');
  const bubble = page.locator('.fish-whisper');
  await page.waitForTimeout(250);
  await page.clock.runFor(5_200);
  await expect(bubble).toBeVisible({ timeout: 8000 });
  await expect(bubble).toHaveAttribute('data-source', 'local');
  await expect(bubble).toHaveClass(/show/);
  await expect(bubble.locator('.fish-whisper-copy')).not.toBeEmpty();
  const bubbleBox = (await bubble.boundingBox())!;
  const aquariumBox = (await page.locator('.aquarium canvas:not(.pixi-atmosphere)').boundingBox())!;
  expect(bubbleBox.y).toBeGreaterThanOrEqual(aquariumBox.y);
  expect(bubbleBox.y + bubbleBox.height).toBeLessThanOrEqual(aquariumBox.y + aquariumBox.height);
  expect(await bubble.locator('.fish-whisper-icon').evaluate(el => getComputedStyle(el).animationName)).toBe('whisperFish');
  expect(requests).toEqual([]);
});

test('fish inner voice setting controls model polish and falls back to local while unavailable', async ({ page }) => {
  await page.goto('/?view=settings');
  const main = page.getByRole('switch', { name: '鱼鱼的内心戏' });
  const model = page.getByRole('switch', { name: '允许海螺模型润色' });
  await expect(main).toBeChecked();
  await expect(model).not.toBeChecked();
  await main.uncheck();
  await expect(model).toBeDisabled();
  await main.check();
  await expect(model).toBeEnabled();
  await expect(page.locator('.interface-card, .set-card').filter({ hasText: '允许海螺模型润色' })).toContainText('不发送剪贴板、文件名、路径、窗口名、进程名或聊天内容');
});

test('enabled model path falls back to the local state machine without a request when unavailable', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { const host = new URL(request.url()).hostname; if (!['127.0.0.1', 'localhost'].includes(host)) requests.push(request.url()); });
  await installEvening(page, { fishWhisper: true, fishWhisperModel: true, tankScale: 1 });
  await page.goto('/?runMinutes=12&conchDemo=1');
  await page.waitForTimeout(250);
  await page.clock.runFor(5_200);
  const bubble = page.locator('.fish-whisper');
  await expect(bubble).toBeVisible({ timeout: 8000 });
  await expect(bubble).toHaveAttribute('data-source', 'local');
  await expect(bubble).toContainText(/水|鱼|潮|今晚|礁石/);
  expect(requests).toEqual([]);
});
