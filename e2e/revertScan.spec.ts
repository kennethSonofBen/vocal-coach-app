import { expect, test, type Page } from '@playwright/test';

// VC-045: "Revert to scan" in Chromium with the real IndexedDB store: the original kept across
// reloads, the revert's round trip and download, and a stable layout around the row's fourth
// button and the confirm dialog at narrow and wide viewports.

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';
const REVERTED = 'Reverted to the original scan.';

async function scanTinyPage(page: Page) {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: MXL }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const confirmDialog = (page: Page) =>
  page.getByRole('alertdialog', { name: 'Revert to the scan?' });
const details = (page: Page) => page.getByRole('dialog', { name: 'Edit details: Two Parts' });

/** Fills the given Edit details fields and saves. */
async function saveDetails(page: Page, fields: Record<string, string>) {
  await button(page, 'Edit details').click();
  for (const [name, value] of Object.entries(fields)) {
    await page.getByRole('textbox', { name }).fill(value);
  }
  await button(page, 'Save details').click();
  await expect(details(page)).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'Your part name and tempo changes are saved.' }),
  ).toBeVisible();
}

async function downloadedBytes(page: Page) {
  const downloading = page.waitForEvent('download');
  await button(page, 'Download .mxl').click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('tiny-page.mxl');
  const chunks: Uint8Array[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Uint8Array);
  return chunks.flatMap((chunk) => Array.from(chunk));
}

test('an edit is reverted across reloads, and Download gives the scan back', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await scanTinyPage(page);
  const revert = button(page, 'Revert to scan');
  await expect(revert).toBeDisabled();

  await saveDetails(page, { 'Name of part 1': 'Sopran' });
  await expect(page.getByRole('radio', { name: /^Sopran: / })).toBeVisible();
  await expect(revert).toBeEnabled();

  // The original survives a reload in IndexedDB.
  await page.reload();
  await button(page, 'Open tiny-page').click();
  await expect(page.getByRole('radio', { name: /^Sopran: / })).toBeVisible();
  await expect(revert).toBeEnabled();

  await revert.click();
  await expect(confirmDialog(page)).toBeVisible();
  await expect(button(page, 'Keep my edits')).toBeFocused();
  await button(page, 'Discard edits').click();
  await expect(confirmDialog(page)).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: REVERTED })).toBeVisible();
  await expect(button(page, 'Edit details')).toBeFocused();
  await expect(page.getByRole('radio', { name: /^Soprano: / })).toBeVisible();
  await expect(revert).toBeDisabled();

  const fixture = Array.from(await (await page.request.get(`/${MXL}`)).body());
  expect(await downloadedBytes(page)).toEqual(fixture);

  await page.reload();
  await button(page, 'Open tiny-page').click();
  await expect(page.getByRole('radio', { name: /^Soprano: / })).toBeVisible();
  await expect(revert).toBeDisabled();
  await button(page, 'Edit details').click();
  await expect(page.getByRole('textbox', { name: 'Name of part 1' })).toHaveValue('Soprano');
  await expect(page.getByRole('textbox', { name: 'BPM from bar 0' })).toHaveValue('80');
});

test('the reverted message fits the fixed status slot at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await scanTinyPage(page);
  await saveDetails(page, { 'BPM from bar 0': '60' });
  await button(page, 'Revert to scan').click();
  await button(page, 'Discard edits').click();
  const status = page.getByRole('status').filter({ hasText: REVERTED });
  await expect(status).toBeVisible();
  const statusBox = (await status.boundingBox())!;
  const slotBox = (await page.locator('.score-picker__status').boundingBox())!;
  expect(statusBox.y).toBeGreaterThanOrEqual(slotBox.y - 0.5);
  expect(statusBox.y + statusBox.height).toBeLessThanOrEqual(slotBox.y + slotBox.height + 0.5);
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

/** Page-relative boxes of the Download row, the score title and the part grid. */
const AROUND = `(() => ['.score-picker__file-actions', '.score-title', '.part-grid'].map((sel) => {
  const r = document.querySelector(sel).getBoundingClientRect();
  return [r.x + scrollX, r.y + scrollY, r.width, r.height].map((v) => Math.round(v * 2) / 2);
}))()`;

/** How far the document scrolls sideways. */
const SIDEWAYS = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

const ROW = ['Download .mxl', 'Edit lyrics', 'Edit details', 'Revert to scan'];

for (const viewport of [
  { width: 320, height: 640 },
  { width: 375, height: 800 },
  { width: 1280, height: 900 },
]) {
  test(`the row, its states and the confirm dialog move nothing at ${viewport.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page);

    const rowBoxes = async () => {
      const boxes = [];
      for (const name of ROW) boxes.push((await button(page, name).boundingBox())!);
      return boxes;
    };
    const [download, lyrics, , revertBox] = await rowBoxes();
    for (const box of await rowBoxes()) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    expect(await page.evaluate(SIDEWAYS)).toBe(0);
    expect(Math.abs(lyrics.y - download.y)).toBeLessThan(1);
    if (viewport.width >= 1280) {
      for (const box of await rowBoxes()) expect(Math.abs(box.y - download.y)).toBeLessThan(1);
      expect(revertBox.x).toBeGreaterThan(lyrics.x);
    }

    // Enabling Revert (by a save) moves nothing.
    const disabled = await page.evaluate(AROUND);
    await saveDetails(page, { 'BPM from bar 0': '60' });
    const revert = button(page, 'Revert to scan');
    await expect(revert).toBeEnabled();
    expect(await page.evaluate(AROUND)).toEqual(disabled);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);

    // Opening and closing the dialog moves nothing; the dialog fits the viewport.
    const before = await page.evaluate(BOXES);
    await revert.click();
    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(page.locator('.dialog-backdrop')).toHaveCSS('position', 'fixed');
    const dialogBox = (await dialog.boundingBox())!;
    expect(dialogBox.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox.y).toBeGreaterThanOrEqual(0);
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(viewport.width);
    expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(viewport.height);
    const body = dialog.locator('.dialog__body');
    expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    for (const name of ['Keep my edits', 'Discard edits']) {
      const box = (await button(page, name).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    }
    expect(await page.evaluate(BOXES)).toEqual(before);
    await expect(button(page, 'Keep my edits')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(revert).toBeFocused();
    expect(await page.evaluate(BOXES)).toEqual(before);

    // Disabling Revert (by the revert) moves nothing either.
    await revert.click();
    await button(page, 'Discard edits').click();
    await expect(page.getByRole('status').filter({ hasText: REVERTED })).toBeVisible();
    await expect(revert).toBeDisabled();
    expect(await page.evaluate(AROUND)).toEqual(disabled);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);
  });
}
