import { expect, test, type Page } from '@playwright/test';

// VC-044: editing a scan's part names and tempo in Chromium with the real IndexedDB store: the
// round trip through Recent scans across a reload, the transport's BPM, and a stable layout
// around the dialog and the Download row.

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';

async function scanTinyPage(page: Page) {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: MXL }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
}

const editor = (page: Page) => page.getByRole('dialog', { name: 'Edit details: Two Parts' });

test('edited part name and tempo are saved to Recent scans and survive a reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await scanTinyPage(page);
  await page.getByRole('button', { name: 'Edit details' }).click();
  await expect(editor(page)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name of part 1' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Name of part 1' })).toHaveValue('Soprano');
  await expect(page.getByRole('textbox', { name: 'BPM from bar 0' })).toHaveValue('80');
  await page.getByRole('textbox', { name: 'Name of part 1' }).fill('Sopran');
  await expect(editor(page).locator('.details-editor__listed').first()).toHaveText(
    'Listed as Sopran',
  );
  await page.getByRole('textbox', { name: 'BPM from bar 0' }).fill('60');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(editor(page)).toHaveCount(0);
  const status = page
    .getByRole('status')
    .filter({ hasText: 'Your part name and tempo changes are saved.' });
  await expect(status).toBeVisible();
  // The message fits the fixed status slot even on a narrow phone.
  const statusBox = (await status.boundingBox())!;
  const slotBox = (await page.locator('.score-picker__status').boundingBox())!;
  expect(statusBox.y + statusBox.height).toBeLessThanOrEqual(slotBox.y + slotBox.height + 0.5);
  const card = page.getByRole('radio', { name: /^Sopran: / });
  await expect(card).toBeVisible();
  await card.check();
  await expect(page.getByText('Selected part: Sopran')).toBeVisible();
  await expect(page.getByText('(60 BPM)')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Open tiny-page' }).click();
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit details' }).click();
  await expect(page.getByRole('textbox', { name: 'Name of part 1' })).toHaveValue('Sopran');
  await expect(page.getByRole('textbox', { name: 'BPM from bar 0' })).toHaveValue('60');
  await page.getByRole('button', { name: 'Close without saving' }).click();
  await expect(editor(page)).toHaveCount(0);
});

test('an invalid tempo outlines the field without moving anything and disables Save', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await scanTinyPage(page);
  await page.getByRole('button', { name: 'Edit details' }).click();
  const bpm = page.getByRole('textbox', { name: 'BPM from bar 0' });
  const save = page.getByRole('button', { name: 'Save details' });
  const boxes = async () => ({
    bpm: await bpm.boundingBox(),
    save: await save.boundingBox(),
    listed: await editor(page).locator('.details-editor__listed').first().boundingBox(),
  });
  const valid = await boxes();
  // Nothing in the dialog is wider than it, so it never scrolls sideways.
  const body = editor(page).locator('.dialog__body');
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await bpm.fill('401');
  await expect(bpm).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();
  expect(await boxes()).toEqual(valid);
  // A long name stays on one line.
  await page
    .getByRole('textbox', { name: 'Name of part 1' })
    .fill('A very long part name that is far wider than the narrow dialog');
  expect(await boxes()).toEqual(valid);
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

/**
 * Page-relative boxes of every element under #root outside the dialog, keyed by position in
 * the tree. A string because the e2e tsconfig has no DOM types.
 */
const BOXES = `(() => {
  const out = {};
  const all = Array.from(document.querySelectorAll('#root *'));
  all.filter((el) => !el.closest('.dialog-backdrop')).forEach((el, i) => {
    const r = el.getBoundingClientRect();
    out[i + ':' + el.tagName] = [r.x + scrollX, r.y + scrollY, r.width, r.height].map((v) => Math.round(v * 2) / 2);
  });
  return out;
})()`;

for (const viewport of [
  { width: 375, height: 800 },
  { width: 1280, height: 900 },
]) {
  test(`Edit details fits the Download row and the dialog moves nothing at ${viewport.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page);
    const download = (await page.getByRole('button', { name: 'Download .mxl' }).boundingBox())!;
    const lyrics = (await page.getByRole('button', { name: 'Edit lyrics' }).boundingBox())!;
    const details = page.getByRole('button', { name: 'Edit details' });
    const detailsBox = (await details.boundingBox())!;
    // Download and Edit lyrics share a row; every button is inside the viewport.
    expect(Math.abs(lyrics.y - download.y)).toBeLessThan(1);
    for (const box of [download, lyrics, detailsBox]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    if (viewport.width >= 1280) {
      expect(Math.abs(detailsBox.y - download.y)).toBeLessThan(1);
      expect(detailsBox.x).toBeGreaterThan(lyrics.x + lyrics.width - 1);
    }

    const before = await page.evaluate(BOXES);
    await details.click();
    await expect(editor(page)).toBeVisible();
    const dialogBox = (await editor(page).boundingBox())!;
    expect(dialogBox.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox.y).toBeGreaterThanOrEqual(0);
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(viewport.width);
    expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(viewport.height);
    await expect(page.locator('.dialog-backdrop')).toHaveCSS('position', 'fixed');
    await expect(editor(page).locator('.dialog__body')).toHaveCSS('overflow-y', 'auto');
    expect(await page.evaluate(BOXES)).toEqual(before);
    await expect(page.getByRole('textbox', { name: 'Name of part 1' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(details).toBeFocused();
    expect(await page.evaluate(BOXES)).toEqual(before);
  });
}
