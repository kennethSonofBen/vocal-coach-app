import { expect, test, type Page } from '@playwright/test';

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';

/** Answers the OMR service with the fixture (or `status`); returns a request counter. */
async function routeOmr(page: Page, status = 200) {
  const counter = { requests: 0 };
  await page.route('http://omr.invalid/convert', (route) => {
    counter.requests++;
    return status === 200
      ? route.fulfill({ status, headers: CORS, path: MXL })
      : route.fulfill({ status, headers: CORS, json: { error: 'Service down.' } });
  });
  return counter;
}

async function scanTinyPage(page: Page) {
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('"Download .mxl" saves the scanned bytes as tiny-page.mxl', async ({ page }) => {
  await routeOmr(page);
  await scanTinyPage(page);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .mxl' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('tiny-page.mxl');
  const chunks: Uint8Array[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Uint8Array);
  const downloaded = chunks.flatMap((chunk) => Array.from(chunk));
  // The dev server serves the fixture, so it can be read without Node's fs types.
  const expected = await (await page.request.get(`/${MXL}`)).body();
  expect(downloaded).toEqual(Array.from(expected));
});

test('a saved scan survives a reload and is reused without the service', async ({ page }) => {
  await routeOmr(page);
  await scanTinyPage(page);
  await expect(page.getByRole('button', { name: 'Open tiny-page' })).toBeVisible();

  await page.reload();
  await page.unroute('http://omr.invalid/convert');
  const failing = await routeOmr(page, 500);
  await expect(page.getByRole('heading', { name: 'Recent scans' })).toBeVisible();
  await expect(page.getByText('tiny-page', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open tiny-page' }).click();
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible();

  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByText('Opened your saved scan of this file.')).toBeVisible();
  expect(failing.requests).toBe(0);
});
