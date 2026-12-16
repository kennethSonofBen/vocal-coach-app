import { expect, test, type Page } from '@playwright/test';

// VC-041: editing a scan's lyrics in Chromium with the real IndexedDB store: the round trip
// through Recent scans across a reload, the download, and a stable layout around the dialog.

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';
const JA = 'Bar 1, note 3, G5';

async function scanTinyPage(page: Page) {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: MXL }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
}

const editor = (page: Page) => page.getByRole('dialog', { name: 'Edit lyrics: Two Parts' });

test('an edited lyric is saved to Recent scans, survives a reload and is downloaded', async ({
  page,
}) => {
  await page.goto('/');
  await scanTinyPage(page);
  await page.getByRole('button', { name: 'Edit lyrics' }).click();
  await expect(editor(page)).toBeVisible();
  await expect(page.getByRole('textbox', { name: JA })).toHaveValue('ja');
  await page.getByRole('textbox', { name: JA }).fill('jah');
  await page.getByRole('button', { name: 'Save lyrics' }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'Your lyric changes are saved.' }),
  ).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Open tiny-page' }).click();
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit lyrics' }).click();
  await expect(page.getByRole('textbox', { name: JA })).toHaveValue('jah');
  await page.getByRole('button', { name: 'Close without saving' }).click();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .mxl' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('tiny-page.mxl');
  const chunks: Uint8Array[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Uint8Array);
  const downloaded = chunks.flatMap((chunk) => Array.from(chunk));
  const original = Array.from(await (await page.request.get(`/${MXL}`)).body());
  expect(downloaded).not.toEqual(original);
  // A zip, like the scan.
  expect(downloaded.slice(0, 4)).toEqual([0x50, 0x4b, 0x03, 0x04]);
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
  test(`Edit lyrics fits the Download row and the dialog moves nothing at ${viewport.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page);
    const download = await page.getByRole('button', { name: 'Download .mxl' }).boundingBox();
    const edit = page.getByRole('button', { name: 'Edit lyrics' });
    const editBox = await edit.boundingBox();
    expect(download && editBox).toBeTruthy();
    // One row: same top, Edit to the right of Download, inside the viewport.
    expect(Math.abs(editBox!.y - download!.y)).toBeLessThan(1);
    expect(editBox!.x).toBeGreaterThan(download!.x + download!.width - 1);
    expect(editBox!.x + editBox!.width).toBeLessThanOrEqual(viewport.width);

    const before = await page.evaluate(BOXES);
    await edit.click();
    await expect(editor(page)).toBeVisible();
    // Laid over the page, inside the viewport.
    const dialogBox = await editor(page).boundingBox();
    expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(viewport.width);
    expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(viewport.height);
    await expect(page.locator('.dialog-backdrop')).toHaveCSS('position', 'fixed');
    expect(await page.evaluate(BOXES)).toEqual(before);
    await expect(page.getByRole('textbox', { name: 'Bar 0, note 1, G4' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(edit).toBeFocused();
    expect(await page.evaluate(BOXES)).toEqual(before);
  });
}

// VC-042: moving a verse's syllables one note later, saved through Recent scans.
const FIVE = [
  ['Bar 0, note 1, G4', 'Hal-'],
  ['Bar 1, note 1, C5', ''],
  ['Bar 1, note 2, E5', 'le-'],
  ['Bar 1, note 3, G5', 'lu'],
  ['Bar 2, note 1, F♯4', 'ja'],
];

test('Move later shifts the syllables from C5, keeps the move bar in place, and saves', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await scanTinyPage(page);
  await page.getByRole('button', { name: 'Edit lyrics' }).click();
  await expect(editor(page)).toBeVisible();

  const move = editor(page).locator('.lyric-editor__move');
  const later = page.getByRole('button', { name: 'Move later' });
  const earlier = page.getByRole('button', { name: 'Move earlier' });
  await page.getByRole('textbox', { name: 'Bar 1, note 1, C5' }).focus();
  await expect(move).toContainText('From Bar 1, note 1, C5');
  const before = await move.boundingBox();
  const dialogBox = (await editor(page).boundingBox())!;
  for (const b of [later, earlier]) {
    const box = (await b.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(dialogBox.x);
    expect(box.x + box.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width);
  }

  await later.click();
  for (const [name, value] of FIVE) {
    await expect(page.getByRole('textbox', { name })).toHaveValue(value);
  }
  await expect(
    page.locator('.lyric-field', { has: page.getByRole('textbox', { name: 'Bar 1, note 2, E5' }) }),
  ).toHaveClass(/lyric-field--selected/);
  await expect(move).toContainText('From Bar 1, note 2, E5');
  await expect(later).toBeDisabled();
  await expect(earlier).toBeEnabled();
  await expect(page.getByRole('textbox', { name: 'Bar 1, note 2, E5' })).toBeFocused();
  expect(await move.boundingBox()).toEqual(before);

  await page.getByRole('button', { name: 'Save lyrics' }).click();
  await expect(editor(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit lyrics' }).click();
  await expect(page.getByRole('textbox', { name: 'Bar 2, note 1, F♯4' })).toHaveValue('ja');
});
