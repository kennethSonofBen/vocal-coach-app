import { expect, test, type Locator, type Page } from '@playwright/test';

// VC-043: correcting a scan's pitches in Chromium with the real IndexedDB store: the round trip
// through Recent scans across a reload and the download, the Download row with five buttons,
// and the dialog's fit on small and short screens (VC-049).

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';
const HARK = 'e2e/fixtures/hark-herald-scan.mxl';
const HARK_TITLE = 'Hark! The Herald Angels Sing';

async function scanTinyPage(page: Page, result = MXL, title = 'Two Parts') {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: result }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 5000 });
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const editor = (page: Page, title = 'Two Parts') =>
  page.getByRole('dialog', { name: `Edit notes: ${title}` });
/** A row by its exact name: "Voice 1, note 2" is a substring of "Voice 1, note 2, chord 2". */
const row = (page: Page, name: string) => page.getByRole('group', { name, exact: true });

type Viewport = { width: number; height: number };

test('a corrected pitch is saved to Recent scans, survives a reload and is downloaded', async ({
  page,
}) => {
  await page.goto('/');
  await scanTinyPage(page);
  await button(page, 'Edit notes').click();
  await expect(editor(page)).toBeVisible();
  await page.getByRole('combobox', { name: 'Bar', exact: true }).selectOption({ label: 'Bar 2' });
  const accidental = row(page, 'Voice 1, note 2').getByRole('combobox', { name: 'Accidental' });
  await expect(accidental).toHaveValue('1');
  await accidental.selectOption({ label: '♮' });
  await expect(row(page, 'Voice 1, note 2').locator('.pitch-row__was')).toHaveText('was F♯4');
  await expect(editor(page).locator('.pitch-editor__count')).toHaveText('1 note changed');
  await button(page, 'Save notes').click();
  await expect(editor(page)).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'Your note changes are saved.' }),
  ).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Soprano: 6 notes, F4–G5' })).toBeVisible();
  await expect(button(page, 'Revert to scan')).toBeEnabled();

  await page.reload();
  await page.getByRole('button', { name: 'Open tiny-page' }).click();
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible();
  await button(page, 'Edit notes').click();
  await page.getByRole('combobox', { name: 'Bar', exact: true }).selectOption({ label: 'Bar 2' });
  await expect(
    row(page, 'Voice 1, note 2').getByRole('combobox', { name: 'Accidental' }),
  ).toHaveValue('0');
  await button(page, 'Close without saving').click();
  await expect(editor(page)).toHaveCount(0);

  const downloading = page.waitForEvent('download');
  await button(page, 'Download .mxl').click();
  const download = await downloading;
  const chunks: Uint8Array[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Uint8Array);
  const downloaded = chunks.flatMap((chunk) => Array.from(chunk));
  const original = Array.from(await (await page.request.get(`/${MXL}`)).body());
  expect(downloaded).not.toEqual(original);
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

/** How far the document scrolls sideways. */
const SIDEWAYS = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

const ROW = ['Download .mxl', 'Edit lyrics', 'Edit details', 'Edit notes', 'Revert to scan'];

for (const viewport of [
  { width: 320, height: 640 },
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test(`the Download row holds Edit notes and the dialog moves nothing at ${viewport.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page);
    const boxes = [];
    for (const name of ROW) boxes.push((await button(page, name).boundingBox())!);
    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    expect(await page.evaluate(SIDEWAYS)).toBe(0);
    // Download .mxl and Edit lyrics share a line.
    expect(Math.abs(boxes[1].y - boxes[0].y)).toBeLessThan(1);
    if (viewport.width >= 1280) {
      for (let i = 1; i < boxes.length; i++) {
        expect(Math.abs(boxes[i].y - boxes[0].y)).toBeLessThan(1);
        expect(boxes[i].x).toBeGreaterThan(boxes[i - 1].x + boxes[i - 1].width - 1);
      }
    }

    const before = await page.evaluate(BOXES);
    await button(page, 'Edit notes').click();
    await expect(editor(page)).toBeVisible();
    await expect(page.locator('.dialog-backdrop')).toHaveCSS('position', 'fixed');
    await expect(
      row(page, 'Voice 1, note 1').getByRole('combobox', { name: 'Step' }),
    ).toBeFocused();
    expect(await page.evaluate(BOXES)).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(button(page, 'Edit notes')).toBeFocused();
    expect(await page.evaluate(BOXES)).toEqual(before);
  });
}

/** The locator's box lies fully inside the viewport. */
async function expectInViewport(locator: Locator, viewport: Viewport) {
  const box = (await locator.boundingBox())!;
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

for (const viewport of [
  { width: 320, height: 640 },
  { width: 375, height: 667 },
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
]) {
  const size = `${viewport.width}×${viewport.height}`;

  test(`Edit notes fits the screen at ${size} (Hark bar 15)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page, HARK, HARK_TITLE);
    await button(page, 'Edit notes').click();
    const dialog = editor(page, HARK_TITLE);
    await expect(dialog).toBeVisible();
    await page
      .getByRole('combobox', { name: 'Bar', exact: true })
      .selectOption({ label: 'Bar 15' });
    const rows = dialog.locator('.pitch-row');
    await expect(rows).toHaveCount(9);
    await expect(dialog.getByRole('heading', { name: 'Voice 2' })).toBeVisible();

    await expectInViewport(dialog, viewport);
    for (const name of ['Previous bar', 'Next bar', 'Close without saving', 'Save notes']) {
      await expectInViewport(button(page, name), viewport);
    }
    await expectInViewport(dialog.locator('.pitch-editor__count'), viewport);
    const body = dialog.locator('.dialog__body');
    expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);

    // The last row can be scrolled into the body's box.
    const last = rows.last();
    await last.scrollIntoViewIfNeeded();
    const lastBox = (await last.boundingBox())!;
    const bodyBox = (await body.boundingBox())!;
    expect(lastBox.y).toBeGreaterThanOrEqual(bodyBox.y - 0.5);
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(bodyBox.y + bodyBox.height + 0.5);
    expect(lastBox.x + lastBox.width).toBeLessThanOrEqual(bodyBox.x + bodyBox.width + 0.5);

    // The chord label is not clipped.
    const label = row(page, 'Voice 1, note 4, chord 2').locator('.pitch-row__label');
    await expect(label).toHaveText('Note 4, chord 2');
    expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

    // Below 560 px the selects sit under the label; from 560 px all on one line.
    const first = row(page, 'Voice 1, note 1');
    const labelBox = (await first.locator('.pitch-row__label').boundingBox())!;
    const stepBox = (await first.getByRole('combobox', { name: 'Step' }).boundingBox())!;
    const wasBox = (await first.locator('.pitch-row__was').boundingBox())!;
    if (viewport.width < 560) {
      expect(stepBox.y).toBeGreaterThanOrEqual(labelBox.y + labelBox.height - 0.5);
      expect(Math.abs(wasBox.y - labelBox.y)).toBeLessThan(1);
    } else {
      expect(stepBox.x).toBeGreaterThan(labelBox.x + labelBox.width - 0.5);
      expect(wasBox.x).toBeGreaterThan(stepBox.x);
      expect(stepBox.y).toBeLessThan(labelBox.y + labelBox.height);
    }

    // "was" appearing doesn't change the row's height.
    const height = (await first.boundingBox())!.height;
    await first.getByRole('combobox', { name: 'Octave' }).selectOption('5');
    await expect(first.locator('.pitch-row__was')).toHaveText('was E4');
    expect((await first.boundingBox())!.height).toBe(height);
  });
}

/** The boxes of the dialog's fixed controls, which must not move when the bar or part changes. */
const FIXED = ['Previous bar', 'Next bar', 'Save notes', 'Close without saving'];

for (const viewport of [
  { width: 320, height: 640 },
  { width: 1280, height: 800 },
]) {
  test(`changing the bar or part moves no fixed control at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page);
    await button(page, 'Edit notes').click();
    await expect(editor(page)).toBeVisible();
    const bar = page.getByRole('combobox', { name: 'Bar', exact: true });
    const part = page.getByRole('combobox', { name: 'Part', exact: true });
    const boxes = async () => {
      const out = [await bar.boundingBox(), await part.boundingBox()];
      for (const name of FIXED) out.push(await button(page, name).boundingBox());
      return out;
    };

    await expect(bar).toHaveValue('0');
    const first = await boxes();
    // Soprano bars 0 → 1 → 2 have 1, 4 and 2 rows.
    for (const index of ['1', '2']) {
      await bar.selectOption(index);
      await expect(editor(page).locator('.pitch-row').first()).toBeVisible();
      expect(await boxes()).toEqual(first);
    }
    // The Tenor (with a transpose line and two voices), then back to the Soprano.
    await part.selectOption({ label: 'Tenor' });
    await expect(editor(page).getByText(/sounds an octave lower/)).toBeVisible();
    expect(await boxes()).toEqual(first);
    await bar.selectOption('1');
    await expect(editor(page).getByRole('heading', { name: 'Voice 2' })).toBeVisible();
    expect(await boxes()).toEqual(first);
    await part.selectOption({ label: 'Soprano' });
    await bar.selectOption('0');
    await expect(editor(page).locator('.pitch-row')).toHaveCount(1);
    expect(await boxes()).toEqual(first);
  });
}

test('focus moves to the Bar select when Next bar disables itself, so Escape still closes', async ({
  page,
}) => {
  await page.goto('/');
  await scanTinyPage(page);
  await button(page, 'Edit notes').click();
  await expect(editor(page)).toBeVisible();
  await button(page, 'Next bar').click();
  await expect(button(page, 'Next bar')).toBeFocused();
  await button(page, 'Next bar').click();
  await expect(button(page, 'Next bar')).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Bar', exact: true })).toBeFocused();
  await button(page, 'Previous bar').click();
  await button(page, 'Previous bar').click();
  await expect(button(page, 'Previous bar')).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Bar', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect(button(page, 'Edit notes')).toBeFocused();
});
