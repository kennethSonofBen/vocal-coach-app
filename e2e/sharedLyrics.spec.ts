import { expect, test, type Page } from '@playwright/test';

// VC-030: voices without words of their own borrow them. hymn-shared-lyrics has words on the
// Alto only (plus one stray Soprano syllable); the Tenor and Bass show them too.

const FIXTURE = 'e2e/fixtures/hymn-shared-lyrics.musicxml';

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
    'Sing we now Peace earth',
  );
  await expect(page.locator('.lyrics__line[data-line="next"]')).toHaveText(
    'Hear the bells ring out',
  );
});

test('Bass: a lyrics block is shown', async ({ page }) => {
  await openAndPick(page, 'Bass');
  await expect(page.locator('.lyrics')).toBeVisible();
});
