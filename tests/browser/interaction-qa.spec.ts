import { expect, test, type Page } from '@playwright/test';

/**
 * Interaction QA matrix (M8). Generates screenshots under `.qa/interaction/` (gitignored) for manual review:
 * times of day, weather preview channels, pointer/greeting/feeding scenes and reduced motion.
 */
const shot = async (page: Page, name: string): Promise<void> => {
  await page.screenshot({ path: `.qa/interaction/${name}.png` });
};

const openAt = async (page: Page, hour: number, minute: number, query = '', storage?: Record<string, unknown>): Promise<string[]> => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.clock.setFixedTime(new Date(2026, 11, 31, hour, minute, 0));
  if (storage) await page.addInitScript(value => {
    localStorage.setItem('lantern-tide-settings', JSON.stringify(value));
  }, storage);
  await page.goto(`/${query}`);
  await expect(page.locator('.aquarium canvas:not(.pixi-atmosphere)')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(350);
  return errors;
};

test('QA: seven times of day render without errors', async ({ page }) => {
  const times: [string, number, number][] = [
    ['0700-dawn', 7, 0], ['1200-day', 12, 0], ['1800-dusk', 18, 0], ['2130-evening', 21, 30],
    ['2330-night', 23, 30], ['0230-deep-night', 2, 30], ['0530-predawn', 5, 30],
  ];
  for (const [name, hour, minute] of times) {
    const errors = await openAt(page, hour, minute);
    await shot(page, `time-${name}`);
    expect(errors.filter(error => !/reading 'render'/.test(error)), name).toEqual([]);
  }
});

test('QA: weather preview channels render clear/rain/snow/storm', async ({ page }) => {
  for (const kind of ['clear', 'rain', 'snow', 'storm']) {
    const errors = await openAt(page, 18, 0, `?weather=${kind}`);
    await page.waitForTimeout(500);
    await shot(page, `weather-${kind}`);
    expect(errors.filter(error => !/reading 'render'/.test(error)), kind).toEqual([]);
  }
});

test('QA: pointer curiosity, greeting and feeding scenes at noon', async ({ page }) => {
  const errors = await openAt(page, 12, 0);
  const box = await page.locator('.aquarium canvas:not(.pixi-atmosphere)').boundingBox();
  const x = box!.x + box!.width * 0.5, y = box!.y + box!.height * 0.55;
  for (let i = 0; i < 14; i++) { await page.mouse.move(x + (i % 2), y); await page.waitForTimeout(120); }
  await shot(page, 'scene-pointer-curious');
  const tag = page.locator('.weather-tag');
  if (!(await tag.textContent() ?? '').includes('抬头看水')) {
    await tag.click();
    await page.waitForTimeout(250);
    await shot(page, 'scene-greet');
  }
  await page.keyboard.press('f');
  await page.waitForTimeout(600);
  await shot(page, 'scene-feeding');
  expect(errors.filter(error => !/reading 'render'/.test(error))).toEqual([]);
});

test('QA: reduced motion and quiet interaction at deep night', async ({ page }) => {
  const errors = await openAt(page, 2, 30, '', { reducedMotion: true, interactionIntensity: 'quiet', nightLamp: true });
  await shot(page, 'scene-reduced-quiet-deep-night');
  expect(errors.filter(error => !/reading 'render'/.test(error))).toEqual([]);
});

test('QA: long-unfed gather at the surface via preview hook', async ({ page }) => {
  const errors = await openAt(page, 12, 0, '?fedAgeDemo=6100');
  await page.waitForTimeout(2200);
  await shot(page, 'scene-feeding-beg');
  expect(errors.filter(error => !/reading 'render'/.test(error))).toEqual([]);
});
