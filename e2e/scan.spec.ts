import { expect, test } from '@playwright/test';

const CORS = { 'Access-Control-Allow-Origin': '*' };

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('a scanned page loads as a score with the scanned-score notice', async ({ page }) => {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({
      status: 200,
      headers: CORS,
      contentType: 'application/vnd.recordare.musicxml',
      path: 'e2e/fixtures/two-parts.mxl',
    }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles('e2e/fixtures/tiny-page.png');
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
  await expect(
    page.getByText('Scanned score: notes, rhythms and lyrics may be wrong.'),
  ).toBeVisible({ timeout: 5000 });
});

test('a scan with no music shows an alert', async ({ page }) => {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({
      status: 422,
      headers: CORS,
      json: { error: 'No music was recognised in this file.' },
    }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles('e2e/fixtures/tiny-page.png');
  await expect(page.getByRole('alert')).toContainText('No music was recognised', {
    timeout: 5000,
  });
});

test('the scan POSTs the picked image bytes to the OMR service', async ({ page }) => {
  let method: string | undefined;
  let bodyBytes: Uint8Array | null | undefined;
  await page.route('http://omr.invalid/convert', (route) => {
    method = route.request().method();
    bodyBytes = route.request().postDataBuffer();
    return route.fulfill({
      status: 200,
      headers: CORS,
      contentType: 'application/vnd.recordare.musicxml',
      path: 'e2e/fixtures/two-parts.mxl',
    });
  });
  await page.getByLabel('Scan sheet music').setInputFiles('e2e/fixtures/tiny-page.png');
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
  expect(method).toBe('POST');
  expect(Array.from(bodyBytes?.subarray(0, 4) ?? [])).toEqual([0x89, 0x50, 0x4e, 0x47]);
});

test('Cancel stops a running scan without an alert', async ({ page }) => {
  await page.route('http://omr.invalid/convert', () => {
    // Never answer: the scan stays in progress until cancelled.
  });
  await page.getByLabel('Scan sheet music').setInputFiles('e2e/fixtures/tiny-page.png');
  await expect(page.getByRole('status')).toHaveText('Scanning… this can take a minute.');
  await expect(page.getByLabel('Open score')).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Scan sheet music')).toBeEnabled();
});
