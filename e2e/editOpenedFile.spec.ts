import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

// VC-048: editing a score opened with "Open score" in Chromium. Plain and zip round trips
// through a real download (name, bytes, re-opening the file), and a stable, font-independent
// layout: no check depends on which buttons share a line (lessons rule 9).

const PLAIN = 'src/score/fixtures/two-parts.musicxml';
const MXL = 'e2e/fixtures/two-parts.mxl';
const APPLIED = 'Changes applied. Use Download score to keep the edited file.';
const ROW = ['Download score', 'Edit lyrics', 'Edit details', 'Edit notes'];

type Viewport = { width: number; height: number };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const row = (page: Page) => page.locator('.score-picker__file-actions');
const applied = (page: Page) => page.getByRole('status').filter({ hasText: APPLIED });

async function openScore(page: Page, path: string) {
  await page.getByLabel('Open score').setInputFiles(path);
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
}

async function renameAndSave(page: Page, name: string) {
  await button(page, 'Edit details').click();
  const dialog = page.getByRole('dialog', { name: 'Edit details: Two Parts' });
  await expect(dialog).toBeVisible();
  await page.getByRole('textbox', { name: 'Name of part 1' }).fill(name);
  await button(page, 'Save details').click();
  await expect(dialog).toHaveCount(0);
  await expect(applied(page)).toBeVisible();
}

async function bytesOf(download: Download): Promise<Uint8Array> {
  const chunks: number[] = [];
  for await (const chunk of await download.createReadStream()) {
    chunks.push(...Array.from(chunk as Uint8Array));
  }
  return new Uint8Array(chunks);
}

async function downloadScore(page: Page) {
  const downloading = page.waitForEvent('download');
  await button(page, 'Download score').click();
  return downloading;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

test('plain: an edited .musicxml downloads under its name as plain XML and re-opens', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await openScore(page, PLAIN);
  const tenor = page.getByRole('radio', { name: /^Tenor/ });
  await tenor.check();
  await renameAndSave(page, 'Sopran');
  await expect(page.getByRole('radio', { name: /^Sopran: / })).toBeVisible();
  await expect(tenor).toBeChecked();
  await expect(button(page, 'Edit details')).toBeFocused();

  const download = await downloadScore(page);
  expect(download.suggestedFilename()).toBe('two-parts.musicxml');
  const bytes = await bytesOf(download);
  expect(Array.from(bytes.slice(0, 4))).not.toEqual(ZIP_MAGIC);
  const text = strFromU8(bytes);
  expect(text.startsWith('<?xml')).toBe(true);
  expect(text).toContain('<part-name>Sopran</part-name>');

  const saved = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(saved);
  await page.reload();
  await openScore(page, saved);
  await expect(page.getByRole('radio', { name: /^Sopran: / })).toBeVisible();
});

test('zip: an edited .mxl downloads under its name as a zip with every entry and re-opens', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await openScore(page, MXL);
  await renameAndSave(page, 'Sopran');

  const download = await downloadScore(page);
  expect(download.suggestedFilename()).toBe('two-parts.mxl');
  const bytes = await bytesOf(download);
  expect(Array.from(bytes.slice(0, 4))).toEqual(ZIP_MAGIC);
  const original = unzipSync(new Uint8Array(await (await page.request.get(`/${MXL}`)).body()));
  const entries = unzipSync(bytes);
  expect(Object.keys(entries)).toEqual(Object.keys(original));
  const score = Object.keys(entries).find((name) => !name.startsWith('META-INF/'))!;
  expect(strFromU8(entries[score])).toContain('<part-name>Sopran</part-name>');

  const saved = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(saved);
  await page.reload();
  await openScore(page, saved);
  await expect(page.getByRole('radio', { name: /^Sopran: / })).toBeVisible();
});

test('before any edit, Download score gives the opened bytes under the opened name', async ({
  page,
}) => {
  await page.goto('/');
  await openScore(page, MXL);
  const download = await downloadScore(page);
  expect(download.suggestedFilename()).toBe('two-parts.mxl');
  const original = new Uint8Array(await (await page.request.get(`/${MXL}`)).body());
  expect(Array.from(await bytesOf(download))).toEqual(Array.from(original));
});

test('a file opened as name.xml downloads as name.xml, before and after an edit', async ({
  page,
}) => {
  await page.goto('/');
  const xml = await (await page.request.get(`/${PLAIN}`)).body();
  await page
    .getByLabel('Open score')
    .setInputFiles({ name: 'Hymn.xml', mimeType: 'application/xml', buffer: xml });
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
  const before = await downloadScore(page);
  expect(before.suggestedFilename()).toBe('Hymn.xml');
  expect(Array.from(await bytesOf(before))).toEqual(Array.from(new Uint8Array(xml)));
  await renameAndSave(page, 'Sopran');
  const after = await downloadScore(page);
  expect(after.suggestedFilename()).toBe('Hymn.xml');
  expect(strFromU8(await bytesOf(after))).toContain('<part-name>Sopran</part-name>');
});

/** How far the document scrolls sideways. */
const SIDEWAYS = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

/** The locator's box lies fully inside the viewport. */
async function expectInViewport(locator: Locator, viewport: Viewport) {
  const box = (await locator.boundingBox())!;
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

/** Page-relative boxes of the row, the title, the parts and the status slot. */
async function pageBoxes(page: Page) {
  return page.evaluate(`(() => {
    const out = {};
    for (const sel of ['.score-picker__file-actions', '.score-title', '.part-grid', '.score-picker__status']) {
      const r = document.querySelector(sel).getBoundingClientRect();
      out[sel] = [r.x + scrollX, r.y + scrollY, r.width, r.height];
    }
    return out;
  })()`) as Promise<Record<string, number[]>>;
}

function expectSameBoxes(after: Record<string, number[]>, before: Record<string, number[]>) {
  for (const [sel, box] of Object.entries(before)) {
    box.forEach((v, i) => expect(Math.abs(after[sel][i] - v), sel).toBeLessThanOrEqual(0.5));
  }
}

const EDITORS = [
  { opener: 'Edit lyrics', dialog: 'Edit lyrics: Two Parts', save: 'Save lyrics' },
  { opener: 'Edit details', dialog: 'Edit details: Two Parts', save: 'Save details' },
  { opener: 'Edit notes', dialog: 'Edit notes: Two Parts', save: 'Save notes' },
];

for (const viewport of [
  { width: 320, height: 640 },
  { width: 375, height: 800 },
  { width: 1280, height: 800 },
]) {
  const size = `${viewport.width}x${viewport.height}`;

  test(`the row fits, and editing moves nothing, at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await openScore(page, PLAIN);
    expect(
      await row(page)
        .getByRole('button')
        .evaluateAll((els) => els.map((el) => el.textContent)),
    ).toEqual(ROW);
    // At 320x640 the row starts below the fold (the header, cards and status slot fill the first
    // screen, as for scans), so the row is scrolled into view first; then every button fits.
    await row(page).scrollIntoViewIfNeeded();
    for (const name of ROW) await expectInViewport(button(page, name), viewport);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);

    const loaded = await pageBoxes(page);
    for (const editor of EDITORS) {
      await button(page, editor.opener).click();
      const dialog = page.getByRole('dialog', { name: editor.dialog });
      await expect(dialog).toBeVisible();
      if (viewport.width === 320) {
        for (const name of ['Close without saving', editor.save]) {
          await expectInViewport(button(page, name), viewport);
        }
        const body = dialog.locator('.dialog__body');
        expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        expect(await page.evaluate(SIDEWAYS)).toBe(0);
      }
      await button(page, 'Close without saving').click();
      await expect(dialog).toHaveCount(0);
      await expect(button(page, editor.opener)).toBeFocused();
      expectSameBoxes(await pageBoxes(page), loaded);
    }

    await renameAndSave(page, 'Sopran');
    expectSameBoxes(await pageBoxes(page), loaded);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);
  });
}

test('the applied note fits the fixed status slot at 360x800', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await openScore(page, PLAIN);
  const slot = page.locator('.score-picker__status');
  const empty = (await slot.boundingBox())!;
  await renameAndSave(page, 'Sopran');
  expect(await slot.boundingBox()).toEqual(empty);
  expect(await slot.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  const status = (await applied(page).boundingBox())!;
  expect(status.y).toBeGreaterThanOrEqual(empty.y - 0.5);
  expect(status.y + status.height).toBeLessThanOrEqual(empty.y + empty.height + 0.5);
  expect(status.x + status.width).toBeLessThanOrEqual(empty.x + empty.width + 0.5);
});
