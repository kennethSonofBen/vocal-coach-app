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

/**
 * The number of scans in the app's IndexedDB store, read in the page. A string, because the e2e
 * tsconfig has no DOM types.
 */
const savedScanCount = `new Promise((resolve, reject) => {
  const open = indexedDB.open('vocal-coach');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result;
    const count = db.transaction('scans').objectStore('scans').count();
    count.onsuccess = () => {
      resolve(count.result);
      db.close();
    };
    count.onerror = () => reject(count.error);
  };
})`;

// VC-020 acceptance extras: the real IndexedDB adapter in Chromium (the unit tests only cover
// the memory store and a failing fake), and Remove persisting across a reload.

test('Remove persists across a reload, and the same PNG then goes to the service again', async ({
  page,
}) => {
  await routeOmr(page);
  await scanTinyPage(page);
  await page.getByRole('button', { name: 'Remove tiny-page' }).click();
  await expect(page.getByRole('heading', { name: 'Recent scans' })).toHaveCount(0);
  // The loaded score stays.
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible();
  // The list hides at once, but the IndexedDB delete commits a moment later. Reloading before
  // it commits aborts it, so wait until the store is empty.
  await expect.poll(() => page.evaluate(savedScanCount)).toBe(0);

  await page.reload();
  await page.unroute('http://omr.invalid/convert');
  const counter = await routeOmr(page);
  await expect(page.getByLabel('Scan sheet music')).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Recent scans' })).toHaveCount(0);
  await scanTinyPage(page);
  expect(counter.requests).toBe(1);
  await expect(page.getByText('Opened your saved scan of this file.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open tiny-page' })).toBeVisible();
});

test('the IndexedDB store follows the store contract in Chromium', async ({ page }) => {
  const result = await page.evaluate(async () => {
    // Loaded from the Vite dev server, so this is the app's own module.
    const path = '/src/score/scanStore.ts';
    // Minimal local types: the e2e project has no DOM lib, so the module's own types can't be used.
    interface Info {
      id: string;
      savedAt: number;
    }
    interface Store {
      list(): Promise<Info[]>;
      get(id: string): Promise<(Info & { bytes: ArrayBuffer }) | undefined>;
      put(scan: Info & { name: string; bytes: ArrayBuffer }): Promise<void>;
      remove(id: string): Promise<void>;
    }
    const { openIndexedDbScanStore } = (await import(/* @vite-ignore */ path)) as {
      openIndexedDbScanStore: (factory: unknown) => Store | null;
    };
    const store = openIndexedDbScanStore((globalThis as { indexedDB?: unknown }).indexedDB)!;
    const scan = (id: string, savedAt: number, bytes = [1, 2, 3]) => ({
      id,
      name: `name-${id}`,
      savedAt,
      bytes: new Uint8Array(bytes).buffer,
    });
    for (let i = 0; i < 10; i++) await store.put(scan(`s${i}`, 100 + i));
    const afterTen = (await store.list()).map((info) => info.id);
    await store.put(scan('s11', 500));
    const afterEleven = await store.list();
    await store.put(scan('s5', 900, [9, 8, 7]));
    const afterReplace = await store.list();
    const got = await store.get('s5');
    await store.remove('unknown');
    await store.remove('s5');
    const afterRemove = (await store.list()).map((info) => info.id);
    return {
      afterTen,
      afterEleven: afterEleven.map((info) => info.id),
      elevenHasBytes: afterEleven.some((info) => 'bytes' in info),
      afterReplace: afterReplace.map((info) => [info.id, info.savedAt]),
      gotBytes: got ? Array.from(new Uint8Array(got.bytes)) : null,
      missing: (await store.get('s0')) === undefined,
      afterRemove,
    };
  });
  expect(result.afterTen).toHaveLength(10);
  expect(result.afterEleven).toHaveLength(10);
  expect(result.afterEleven[0]).toBe('s11');
  expect(result.afterEleven).not.toContain('s0');
  expect(result.elevenHasBytes).toBe(false);
  expect(result.afterReplace).toHaveLength(10);
  expect(result.afterReplace[0]).toEqual(['s5', 900]);
  expect(result.gotBytes).toEqual([9, 8, 7]);
  expect(result.missing).toBe(true);
  expect(result.afterRemove).toHaveLength(9);
  expect(result.afterRemove).not.toContain('s5');
});
