import { expect, test } from '@playwright/test';

// VC-032: a scanned hymn whose staves are written as chords (Audiveris shared stems) opens as
// Soprano, Alto, Tenor and Bass, each a single line.

const FIXTURE = 'e2e/fixtures/hark-herald-scan.mxl';

test('hark-herald-scan lists Soprano, Alto, Tenor, Bass; Tenor has no voice picker', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  const radios = page.getByRole('group', { name: 'Parts' }).getByRole('radio');
  await expect(radios).toHaveCount(4, { timeout: 5000 });
  const labels = [
    'Soprano: 75 notes, C4–D5',
    'Alto: 72 notes, A3–A#4',
    'Tenor: 70 notes, E3–D4',
    'Bass: 72 notes, F2–C4',
  ];
  for (const [i, label] of labels.entries()) {
    await expect(radios.nth(i)).toHaveAccessibleName(label);
  }
  await page.getByRole('radio', { name: labels[2] }).check();
  await expect(page.getByText('Selected part: Tenor')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Voices' })).toHaveCount(0);
});
