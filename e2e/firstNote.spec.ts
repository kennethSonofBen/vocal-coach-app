import { expect, test, type Page } from '@playwright/test';
import { recorded, spyOnOscillators } from './oscillatorSpy.ts';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(spyOnOscillators);
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles('src/score/fixtures/two-parts.musicxml');
  const tenor = page.getByRole('radio', { name: /^Tenor/ });
  await expect(tenor).toBeVisible({ timeout: 5000 }); // score loaded
  await tenor.check();
});

test('shows the first note and plays it alone', async ({ page }) => {
  await expect(page.getByText('First note: G3')).toBeVisible();
  await page.getByRole('button', { name: 'Hear first note' }).click();
  await expect
    .poll(async () =>
      (await recorded(page)).some(
        (o) => o.type === 'sawtooth' && Math.abs(o.frequency - 196.0) < 0.5,
      ),
    )
    .toBe(true);
  const oscs = await recorded(page);
  expect(oscs.filter((o) => o.type === 'triangle')).toHaveLength(0); // no accompaniment
  await expect(page.getByRole('button', { name: 'Play' })).toHaveCount(1);
});

/** Page-relative box of `selector` (independent of scrolling). */
const pageBox = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const g = globalThis as unknown as { scrollX: number; scrollY: number };
    return { x: r.x + g.scrollX, y: r.y + g.scrollY, width: r.width, height: r.height };
  });

/** The block's size and its height within the transport. While playing, the pre-existing
 * `Bar n` readouts (VC-025) push it sideways and the transport itself moves, so its absolute
 * position is compared only before Play and after Stop. */
const blockLayout = async (page: Page) => {
  const block = await pageBox(page, '.transport__first-note');
  const transport = await pageBox(page, '.transport');
  return { width: block.width, height: block.height, top: block.y - transport.y };
};

test('the first-note block does not move when playback starts and stops', async ({ page }) => {
  const before = await pageBox(page, '.transport__first-note');
  const layoutBefore = await blockLayout(page);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByText(/^Bar [01]$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hear first note' })).toBeDisabled();
  expect(await blockLayout(page)).toEqual(layoutBefore);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hear first note' })).toBeEnabled();
  expect(await pageBox(page, '.transport__first-note')).toEqual(before);
});

test('changing the note name or showing "–" does not resize the block', async ({ page }) => {
  const before = await pageBox(page, '.transport__first-note');
  await page.getByLabel('From bar').fill('2');
  await expect(page.getByText('First note: D4')).toBeVisible();
  expect(await pageBox(page, '.transport__first-note')).toEqual(before);
  await page.getByLabel('From bar').fill('9');
  await expect(page.getByText('First note: –')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hear first note' })).toBeDisabled();
  const box = await pageBox(page, '.transport__first-note');
  expect({ width: box.width, height: box.height }).toEqual({
    width: before.width,
    height: before.height,
  });
});
