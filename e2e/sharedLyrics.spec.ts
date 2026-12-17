import { expect, test, type Page } from '@playwright/test';

// VC-030: voices without words of their own borrow them. hymn-shared-lyrics has words on the
// Alto only (plus one stray Soprano syllable); the Tenor and Bass show them too.

const FIXTURE = 'e2e/fixtures/hymn-shared-lyrics.musicxml';
const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const HARK = 'e2e/fixtures/hark-herald-scan.mxl';
const HARK_TITLE = 'Hark! The Herald Angels Sing';

async function openAndPick(page: Page, name: string) {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  const radio = page.getByRole('radio', { name: new RegExp(`^${name}`) });
  await expect(radio).toBeVisible({ timeout: 5000 });
  await radio.check();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
}

test('Tenor: before Play, the borrowed words show as the current and next line', async ({
  page,
}) => {
  await openAndPick(page, 'Tenor');
  await expect(page.locator('.lyrics__line[data-line="current"]')).toHaveText(
    'Sing we now Peace on',
  );
  await expect(page.locator('.lyrics__line[data-line="next"]')).toHaveText('earth Hear the bells');
});

test('Bass: a lyrics block is shown', async ({ page }) => {
  await openAndPick(page, 'Bass');
  await expect(page.locator('.lyrics')).toBeVisible();
});

// VC-053: a donor syllable with no receiver note starting under it joins the note sounding
// then, so Hark's Bass shows "herald" where it showed "her" (Hark loaded as editLyricsPart does).
test('Hark, Bass: the first line has every borrowed word', async ({ page }) => {
  await page.goto('/');
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: HARK }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: HARK_TITLE })).toBeVisible({ timeout: 5000 });
  const radio = page.getByRole('radio', { name: /^Bass/ });
  await expect(radio).toBeVisible({ timeout: 5000 });
  await radio.check();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.locator('.lyrics__line[data-line="current"]')).toHaveText(
    'Hark! The herald angels',
  );
});
