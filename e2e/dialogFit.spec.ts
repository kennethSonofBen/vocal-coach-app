import { expect, test, type Locator, type Page } from '@playwright/test';

// VC-049: every modal dialog fits short and narrow screens. The title, the fixed controls and
// the action buttons stay inside the viewport and only the body scrolls. Full-screen practice
// (VC-038) is the other full-viewport overlay and gets a regression check.

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';
const SATB = 'e2e/fixtures/satb-two-staves.musicxml';

async function scanTinyPage(page: Page) {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: MXL }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
}

type Viewport = { width: number; height: number };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** How far the document scrolls sideways. */
const SIDEWAYS = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

/** The locator's box lies fully inside the viewport. */
async function expectInViewport(locator: Locator, viewport: Viewport) {
  const box = (await locator.boundingBox())!;
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

/** The body has no sideways overflow, and neither does the document. */
async function expectNoSideways(page: Page, body: Locator) {
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect(await page.evaluate(SIDEWAYS)).toBe(0);
}

/** Scrolls the field into view and checks it then lies inside the body's box. */
async function expectReachableInBody(field: Locator, body: Locator) {
  await field.scrollIntoViewIfNeeded();
  const box = (await field.boundingBox())!;
  const bodyBox = (await body.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(bodyBox.y - 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(bodyBox.y + bodyBox.height + 0.5);
  expect(box.x).toBeGreaterThanOrEqual(bodyBox.x - 0.5);
  expect(box.x + box.width).toBeLessThanOrEqual(bodyBox.x + bodyBox.width + 0.5);
}

const heights = (body: Locator) =>
  body.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }));

const VIEWPORTS: Viewport[] = [
  { width: 320, height: 640 },
  { width: 375, height: 667 },
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
];

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}×${viewport.height}`;
  const desktop = viewport.width === 1280;

  test(`the three score dialogs fit the screen at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scanTinyPage(page);

    // Edit lyrics: the box, its four buttons and the last field are reachable.
    await button(page, 'Edit lyrics').click();
    const lyrics = page.getByRole('dialog', { name: 'Edit lyrics: Two Parts' });
    await expect(lyrics).toBeVisible();
    await expectInViewport(lyrics, viewport);
    for (const name of ['Close without saving', 'Save lyrics', 'Move earlier', 'Move later']) {
      await expectInViewport(button(page, name), viewport);
    }
    const lyricsBody = lyrics.locator('.dialog__body');
    await expectNoSideways(page, lyricsBody);
    const lyricsHeights = await heights(lyricsBody);
    if (desktop) {
      expect(lyricsHeights.scroll).toBe(lyricsHeights.client);
    } else if (viewport.width === 320 || viewport.width === 844) {
      expect(lyricsHeights.scroll).toBeGreaterThan(lyricsHeights.client);
    }
    if (viewport.width === 844) expect(lyricsHeights.client).toBeGreaterThanOrEqual(120);
    await expectReachableInBody(lyrics.locator('.lyric-field__input').last(), lyricsBody);
    await button(page, 'Close without saving').click();
    await expect(lyrics).toHaveCount(0);

    // Edit details: the box and its buttons are reachable; a normal click saves.
    await button(page, 'Edit details').click();
    const details = page.getByRole('dialog', { name: 'Edit details: Two Parts' });
    await expect(details).toBeVisible();
    await expectInViewport(details, viewport);
    for (const name of ['Close without saving', 'Save details']) {
      await expectInViewport(button(page, name), viewport);
    }
    const detailsBody = details.locator('.dialog__body');
    await expectNoSideways(page, detailsBody);
    const detailsHeights = await heights(detailsBody);
    if (desktop) {
      expect(detailsHeights.scroll).toBe(detailsHeights.client);
    } else {
      expect(detailsHeights.scroll).toBeGreaterThan(detailsHeights.client);
    }
    await expectReachableInBody(
      details.getByRole('textbox', { name: /^BPM from bar/ }).last(),
      detailsBody,
    );
    await page.getByRole('textbox', { name: 'BPM from bar 0' }).fill('60');
    await button(page, 'Save details').click();
    await expect(details).toHaveCount(0);
    await expect(
      page.getByRole('status').filter({ hasText: 'Your part name and tempo changes are saved.' }),
    ).toBeVisible();

    // Revert to scan, now enabled by the save: the box and both buttons are reachable.
    const revert = button(page, 'Revert to scan');
    await expect(revert).toBeEnabled();
    await revert.click();
    const confirm = page.getByRole('alertdialog', { name: 'Revert to the scan?' });
    await expect(confirm).toBeVisible();
    await expectInViewport(confirm, viewport);
    for (const name of ['Keep my edits', 'Discard edits']) {
      await expectInViewport(button(page, name), viewport);
    }
    await button(page, 'Keep my edits').click();
    await expect(confirm).toHaveCount(0);
  });

  test(`full-screen practice fits the screen at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.getByLabel('Open score').setInputFiles(SATB);
    const soprano = page.getByRole('radio', { name: /^Soprano/ });
    await expect(soprano).toBeVisible({ timeout: 5000 });
    await soprano.check();
    await button(page, 'Full screen').click();
    const practice = page.locator('.practice');
    await expect(practice).toHaveAttribute('data-fullscreen', /.+/);
    const overflow = await practice.evaluate((el) => ({
      x: el.scrollWidth - el.clientWidth,
      y: el.scrollHeight - el.clientHeight,
    }));
    expect(overflow).toEqual({ x: 0, y: 0 });
    await expectInViewport(button(page, 'Exit full screen (Esc)'), viewport);
    await expectInViewport(button(page, 'Play'), viewport);
  });
}
