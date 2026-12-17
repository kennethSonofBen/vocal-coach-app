import { expect, test, type Page } from '@playwright/test';

// VC-041: editing a scan's lyrics in Chromium with the real IndexedDB store: the round trip
// through Recent scans across a reload, the download, and a stable layout around the dialog.

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';
const HARK = 'e2e/fixtures/hark-herald-scan.mxl';
const HARK_TITLE = 'Hark! The Herald Angels Sing';
const JA = 'Bar 1, note 3, G5';

async function scanTinyPage(page: Page, result = MXL, title = 'Two Parts') {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: result }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 5000 });
}

const editor = (page: Page, title = 'Two Parts') =>
  page.getByRole('dialog', { name: `Edit lyrics: ${title}` });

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

// VC-050: the dialog has a fixed height and the Voice slot is always laid out, so changing the
// Part, Voice or Verse moves none of the dialog's controls.
const STABLE_VIEWPORTS = [
  { width: 320, height: 640, dialogHeight: 608 },
  { width: 375, height: 667, dialogHeight: 635 },
  { width: 844, height: 390, dialogHeight: 374 },
  { width: 1280, height: 800, dialogHeight: 640 },
];

/** The boxes of the dialog and its controls; `withVoice` adds the Voice select. */
async function dialogBoxes(page: Page, title: string, withVoice: boolean) {
  const dialog = editor(page, title);
  const combo = (name: string) => dialog.getByRole('combobox', { name, exact: true });
  const named = {
    dialog,
    part: combo('Part'),
    ...(withVoice ? { voice: combo('Voice') } : {}),
    verse: combo('Verse'),
    earlier: dialog.getByRole('button', { name: 'Move earlier' }),
    later: dialog.getByRole('button', { name: 'Move later' }),
    save: dialog.getByRole('button', { name: 'Save lyrics' }),
    close: dialog.getByRole('button', { name: 'Close without saving' }),
  };
  const out: Record<string, unknown> = {};
  for (const [key, locator] of Object.entries(named)) out[key] = await locator.boundingBox();
  return out;
}

for (const viewport of STABLE_VIEWPORTS) {
  test(`two-parts: Edit lyrics moves nothing across Part and Voice changes at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page);
    await page.getByRole('button', { name: 'Edit lyrics' }).click();
    const dialog = editor(page);
    await expect(dialog).toBeVisible();
    const part = dialog.getByRole('combobox', { name: 'Part', exact: true });
    const voice = dialog.getByRole('combobox', { name: 'Voice', exact: true });
    const verse = dialog.getByRole('combobox', { name: 'Verse', exact: true });
    await expect(voice).toHaveCount(0);
    expect((await dialog.boundingBox())!.height).toBe(viewport.dialogHeight);

    if (viewport.width === 320) {
      // The hidden Voice slot is out of the tab order.
      await part.focus();
      await page.keyboard.press('Tab');
      await expect(verse).toBeFocused();
    }

    const before = await dialogBoxes(page, 'Two Parts', false);
    const steps: [string, () => Promise<unknown>][] = [
      ['Tenor', () => part.selectOption({ label: 'Tenor' })],
      ['Voice 2', () => voice.selectOption('2')],
      ['Voice 1', () => voice.selectOption('1')],
      ['Soprano', () => part.selectOption({ label: 'Soprano' })],
    ];
    for (const [name, step] of steps) {
      await step();
      if (name === 'Soprano') await expect(voice).toHaveCount(0);
      else await expect(voice).toBeVisible();
      expect(await dialogBoxes(page, 'Two Parts', false), name).toEqual(before);
      expect((await dialog.boundingBox())!.height, name).toBe(viewport.dialogHeight);
    }
  });

  // VC-052: the Part select lists the app's parts (Soprano, Alto, Tenor, Bass); each is one
  // line, so there is no Voice select. No assertion depends on text width.
  test(`Hark: Edit lyrics moves nothing across Verse and Part changes at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page, HARK, HARK_TITLE);
    await page.getByRole('button', { name: 'Edit lyrics' }).click();
    const dialog = editor(page, HARK_TITLE);
    await expect(dialog).toBeVisible();
    const part = dialog.getByRole('combobox', { name: 'Part', exact: true });
    const voice = dialog.getByRole('combobox', { name: 'Voice', exact: true });
    const verse = dialog.getByRole('combobox', { name: 'Verse', exact: true });
    await expect(part).toHaveValue('0');
    await expect(part.locator('option:checked')).toHaveText('Soprano');
    await expect(voice).toHaveCount(0);
    expect((await dialog.boundingBox())!.height).toBe(viewport.dialogHeight);

    const before = await dialogBoxes(page, HARK_TITLE, false);
    const steps: [string, () => Promise<unknown>, string][] = [
      ['Verse 5', () => verse.selectOption('5'), '0'],
      ['Verse 1', () => verse.selectOption('1'), '0'],
      ['Tenor', () => part.selectOption({ label: 'Tenor' }), '2'],
      ['Bass', () => part.selectOption({ label: 'Bass' }), '3'],
      ['Soprano', () => part.selectOption({ label: 'Soprano' }), '0'],
    ];
    for (const [name, step, partValue] of steps) {
      await step();
      await expect(part, name).toHaveValue(partValue);
      await expect(voice, name).toHaveCount(0);
      expect(await dialogBoxes(page, HARK_TITLE, false), name).toEqual(before);
      expect((await dialog.boundingBox())!.height, name).toBe(viewport.dialogHeight);
    }
  });
}
