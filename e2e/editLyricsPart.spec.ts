import { expect, test, type Locator, type Page } from '@playwright/test';

// VC-052: Edit lyrics opens on the practised part, under the app's part names, with syllables
// borrowed from another voice as grey placeholders. No assertion depends on text width
// (lessons rule 9: CI renders with a fallback font).

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const HARK = 'e2e/fixtures/hark-herald-scan.mxl';
const HARK_TITLE = 'Hark! The Herald Angels Sing';
const HYMN = 'e2e/fixtures/hymn-shared-lyrics.musicxml';
const FIRST = 'Bar 1, note 1, A3';
/** How far the document scrolls sideways (a string: the e2e tsconfig has no DOM types). */
const SIDEWAYS = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

async function scanHark(page: Page) {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: HARK }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: HARK_TITLE })).toBeVisible({ timeout: 5000 });
}

async function pickPart(page: Page, name: string) {
  const radio = page.getByRole('radio', { name: new RegExp(`^${name}`) });
  await expect(radio).toBeVisible({ timeout: 5000 });
  await radio.check();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
}

const editor = (page: Page, title: string) =>
  page.getByRole('dialog', { name: `Edit lyrics: ${title}` });
const partSelect = (dialog: Locator) => dialog.getByRole('combobox', { name: 'Part', exact: true });
const partOptions = (dialog: Locator) =>
  partSelect(dialog)
    .locator('option')
    .evaluateAll((options) => options.map((o) => o.textContent));
const currentLine = (page: Page) => page.locator('.lyrics__line[data-line="current"]');

test('Hark, Tenor: opens on Tenor with borrowed placeholders; a typed syllable round-trips', async ({
  page,
}) => {
  await page.goto('/');
  await scanHark(page);
  await pickPart(page, 'Tenor');
  await expect(currentLine(page)).toHaveText(/^Hark!/);

  await page.getByRole('button', { name: 'Edit lyrics' }).click();
  const dialog = editor(page, HARK_TITLE);
  await expect(dialog).toBeVisible();
  await expect(partSelect(dialog).locator('option:checked')).toHaveText('Tenor');
  expect(await partOptions(dialog)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  await expect(dialog.getByRole('combobox', { name: 'Voice', exact: true })).toHaveCount(0);

  const first = dialog.getByRole('textbox', { name: FIRST });
  await expect(first).toBeFocused();
  await expect(first).toHaveValue('');
  await expect(first).toHaveAttribute('placeholder', 'Hark!');
  await expect(first).toHaveAccessibleDescription('Borrowed from Alto');

  const body = dialog.locator('.dialog__body');
  await body.evaluate((el) => el.scrollTo(0, 0));
  await expect(dialog.locator('.lyric-editor__hint')).toBeVisible();
  await expect(dialog.locator('.lyric-editor__hint')).toHaveText(
    'Grey syllables are borrowed from Alto. Type to give Tenor its own.',
  );

  await first.fill('Hark!');
  await expect(first).toHaveAccessibleDescription('');
  await dialog.getByRole('button', { name: 'Save lyrics' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'Your lyric changes are saved.' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Edit lyrics' }).click();
  await expect(partSelect(dialog).locator('option:checked')).toHaveText('Tenor');
  await expect(dialog.getByRole('textbox', { name: FIRST })).toHaveValue('Hark!');
  await dialog.getByRole('button', { name: 'Close without saving' }).click();
  await expect(currentLine(page)).toHaveText(/^Hark!/);
});

test('hymn-shared, Tenor: the verse placeholders are the words the tracker shows', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles(HYMN);
  await pickPart(page, 'Tenor');
  await page.getByRole('button', { name: 'Edit lyrics' }).click();
  const dialog = page.getByRole('dialog', { name: /^Edit lyrics: / });
  await expect(dialog).toBeVisible();
  await expect(partSelect(dialog).locator('option:checked')).toHaveText('Tenor');
  const placeholders = () =>
    dialog
      .getByRole('textbox')
      .evaluateAll((inputs) => inputs.map((i) => i.getAttribute('placeholder')));
  expect(await placeholders()).toEqual(['Sing', 'we', 'now', 'Peace on', 'earth']);
  await dialog.getByRole('combobox', { name: 'Verse', exact: true }).selectOption('2');
  await expect.poll(placeholders).toEqual(['Hear', 'the', 'bells', 'ringing', 'out']);
});

for (const viewport of [
  { width: 320, height: 640 },
  { width: 375, height: 667 },
]) {
  test(`Hark, Tenor: the editor fits ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanHark(page);
    await pickPart(page, 'Tenor');
    await page.getByRole('button', { name: 'Edit lyrics' }).click();
    const dialog = editor(page, HARK_TITLE);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: FIRST })).toBeFocused();

    const body = dialog.locator('.dialog__body');
    expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);
    for (const name of ['Move earlier', 'Move later', 'Save lyrics', 'Close without saving']) {
      const box = (await dialog.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(box, name).not.toBeNull();
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height, name).toBeLessThanOrEqual(viewport.height);
    }
    const heights = await dialog
      .getByRole('textbox')
      .evaluateAll((inputs) => inputs.map((i) => i.getBoundingClientRect().height));
    expect(heights).toHaveLength(70);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  });
}
