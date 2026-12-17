import { expect, test, type Locator, type Page } from '@playwright/test';

// VC-046: editing notes in the pitch lane, in Chromium. Nothing on the page moves when "Edit in
// lane" shows, edit mode starts, notes are stepped and moved and editing stops; the edit bar's
// buttons fit and never wrap; its height doesn't follow its text; the transport is locked
// during playback; focus; tapping a note bar; and the round trip through Recent scans.
// Layout assertions use heights and boxes, never text widths (CI renders a fallback font).

const HYMN = 'e2e/fixtures/hymn-shared-lyrics.musicxml';
const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';

type Viewport = { width: number; height: number };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const editBar = (page: Page) => page.getByRole('group', { name: 'Edit notes in the lane' });
const info = (page: Page) => page.locator('.lane-edit__note');
const count = (page: Page) => page.locator('.lane-edit__count');
const selectedBar = (page: Page) => page.locator('.pitch-lane__bar[data-selected="true"]');

async function openHymnSoprano(page: Page) {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles(HYMN);
  const radio = page.getByRole('radio', { name: /^Soprano/ });
  await expect(radio).toBeVisible({ timeout: 5000 });
  await radio.check();
  await expect(button(page, 'Edit in lane')).toBeVisible();
}

async function scanTwoParts(page: Page) {
  await page.route('http://omr.invalid/convert', (route) =>
    route.fulfill({ status: 200, headers: CORS, path: MXL }),
  );
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({ timeout: 5000 });
}

/**
 * Page-relative boxes of the lane, lyrics, legend, Advice card, side column and transport, and
 * of everything inside the side column and the transport. A string because the e2e tsconfig has
 * no DOM types.
 */
const BOXES = `(() => {
  const out = {};
  const selectors = ['.pitch-lane', '.pitch-lane svg', '.lyrics', '.lyrics__line',
    '.pitch-lane__legend', '.pitch-lane__legend li', '.advice-card', '.practice__side',
    '.practice__side *', '.transport', '.transport *', '.score-picker'];
  for (const selector of selectors) {
    document.querySelectorAll(selector).forEach((el, i) => {
      const r = el.getBoundingClientRect();
      out[selector + ' ' + i] = [r.x + scrollX, r.y + scrollY, r.width, r.height].map(
        (v) => Math.round(v * 2) / 2,
      );
    });
  }
  return out;
})()`;

/** How far the document scrolls sideways. */
const SIDEWAYS = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

/** The locator's box lies fully inside the viewport. */
async function expectInViewport(locator: Locator, viewport: Viewport) {
  const box = (await locator.boundingBox())!;
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(-0.5);
  expect(box.y).toBeGreaterThanOrEqual(-0.5);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5);
}

const BAR_BUTTONS = [
  'Previous note',
  'Next note',
  'Semitone down',
  'Semitone up',
  'Save changes',
  'Stop editing',
];

const VIEWPORTS: Viewport[] = [
  { width: 320, height: 640 },
  { width: 375, height: 667 },
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
];

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}×${viewport.height}`;

  test(`editing in the lane moves nothing at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openHymnSoprano(page);
    // "Edit in lane" is laid over the lane and takes no space.
    const edit = button(page, 'Edit in lane');
    await expect(edit).toHaveCSS('position', 'absolute');
    expect((await edit.boundingBox())!.height).toBe(44);
    const laneBox = (await page.locator('.pitch-lane').boundingBox())!;
    const editBox = (await edit.boundingBox())!;
    expect(editBox.y).toBeGreaterThanOrEqual(laneBox.y);
    expect(editBox.x + editBox.width).toBeLessThanOrEqual(laneBox.x + laneBox.width);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);

    const before = await page.evaluate(BOXES);
    await edit.click();
    await expect(editBar(page)).toBeFocused();
    await expect(info(page)).toHaveText(/^Bar \d+: /);
    expect(await page.evaluate(BOXES)).toEqual(before);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);

    for (let i = 0; i < 3; i++) await button(page, 'Next note').click();
    expect(await page.evaluate(BOXES)).toEqual(before);
    await button(page, 'Semitone up').click();
    await expect(count(page)).toHaveText('1 note changed');
    expect(await page.evaluate(BOXES)).toEqual(before);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);

    // The bar is an opaque overlay above the content under the lane.
    const save = button(page, 'Save changes');
    await save.scrollIntoViewIfNeeded();
    const saveBox = (await save.boundingBox())!;
    const [x, y] = [saveBox.x + saveBox.width / 2, saveBox.y + saveBox.height / 2];
    const topmost = await page.evaluate(
      `document.elementFromPoint(${x}, ${y})?.closest('.lane-edit') != null`,
    );
    expect(topmost).toBe(true);

    await button(page, 'Stop editing').click();
    await expect(editBar(page)).toHaveCount(0);
    await expect(edit).toBeFocused();
    expect(await page.evaluate(BOXES)).toEqual(before);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);
  });

  test(`the edit bar's buttons fit and don't wrap at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openHymnSoprano(page);
    await button(page, 'Edit in lane').click();
    const bar = editBar(page);
    await expect(bar).toBeFocused();
    // Entering scrolled the bar into view at the bottom, not to the centre.
    await expectInViewport(bar, viewport);
    await bar.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    for (const name of BAR_BUTTONS) {
      const b = button(page, name);
      await expectInViewport(b, viewport);
      // A wrapped label would make the button taller than 44 px.
      expect((await b.boundingBox())!.height).toBe(44);
    }
    if (viewport.width === 844) await expectInViewport(selectedBar(page), viewport);
    // Below 560 px the actions stack; from 560 px they share a row under the moves.
    const save = (await button(page, 'Save changes').boundingBox())!;
    const stop = (await button(page, 'Stop editing').boundingBox())!;
    const up = (await button(page, 'Semitone up').boundingBox())!;
    expect(save.y).toBeGreaterThan(up.y + up.height - 0.5);
    if (viewport.width < 560) expect(stop.y).toBeGreaterThan(save.y + save.height - 0.5);
    else expect(Math.abs(stop.y - save.y)).toBeLessThan(1);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);
  });

  test(`the bar's height doesn't follow the info line at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openHymnSoprano(page);
    await button(page, 'Edit in lane').click();
    const bar = editBar(page);
    const height = async () => (await bar.boundingBox())!.height;
    const first = await height();
    // Real states: "was" shown and not, counts 0 to 7 (the hymn's seven written Soprano notes;
    // the second pass of the repeat shows the same notes again).
    await expect(count(page)).toHaveText('No notes changed');
    for (let i = 1; i <= 7; i++) {
      await button(page, 'Semitone up').click();
      await expect(count(page)).toHaveText(i === 1 ? '1 note changed' : `${i} notes changed`);
      await expect(info(page)).toContainText(', was ');
      expect(await height()).toBe(first);
      await button(page, 'Next note').click();
      if (i < 7) await expect(info(page)).not.toContainText(', was ');
      expect(await height()).toBe(first);
    }
    // Count 12 and text longer than any fixture has: a long bar number, double accidentals.
    await count(page).evaluate((el) => (el.textContent = '12 notes changed'));
    expect(await height()).toBe(first);
    // Longer text than any fixture has: a long bar number, double accidentals, a long count.
    await info(page).evaluate(
      (el) => (el.textContent = 'Bar 123a: G♯♯4 written, was G♭♭4 written'),
    );
    await count(page).evaluate((el) => (el.textContent = '1234 notes changed'));
    expect(await height()).toBe(first);
    expect(await page.evaluate(SIDEWAYS)).toBe(0);
  });
}

test('the transport is locked while editing, and a run stops first', async ({ page }) => {
  await openHymnSoprano(page);
  await button(page, 'Play').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.waitForTimeout(600);
  const playhead = page.locator('.pitch-lane__playhead');
  await button(page, 'Edit in lane').click();
  await expect(editBar(page)).toBeFocused();
  // Stopped (Play again), and every control disabled.
  await expect(button(page, 'Play')).toBeDisabled();
  for (const name of ['Stop', 'Full screen', 'Hear first note']) {
    await expect(
      page.getByRole('region', { name: 'Playback' }).getByRole('button', { name }),
    ).toBeDisabled();
  }
  for (const name of ['From bar', 'To bar']) {
    await expect(page.getByRole('textbox', { name })).toBeDisabled();
  }
  await expect(page.getByRole('checkbox', { name: 'Loop' })).toBeDisabled();
  await expect(page.getByRole('slider', { name: 'Tempo' })).toBeDisabled();
  for (const slider of await page.locator('.mix-grid input').all())
    await expect(slider).toBeDisabled();
  // The lane doesn't scroll under the singer: the playhead and the selected note stay put.
  const x = await playhead.getAttribute('x1');
  const bar = await selectedBar(page).boundingBox();
  await page.waitForTimeout(500);
  expect(await playhead.getAttribute('x1')).toBe(x);
  expect(await selectedBar(page).boundingBox()).toEqual(bar);
  await expect(page.locator('.pitch-lane__trace')).toHaveCount(0);

  await button(page, 'Stop editing').click();
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(page.getByRole('slider', { name: 'Tempo' })).toBeEnabled();
});

test('focus: on the bar on entry, kept by buttons at the ends, back on Edit in lane', async ({
  page,
}) => {
  await openHymnSoprano(page);
  await button(page, 'Edit in lane').click();
  await expect(editBar(page)).toBeFocused();
  const first = await info(page).textContent();
  await page.keyboard.press('ArrowRight');
  await expect(info(page)).not.toHaveText(first!);
  await page.keyboard.press('ArrowLeft');
  await expect(info(page)).toHaveText(first!);
  // Previous on the first note keeps focus and does nothing.
  const previous = button(page, 'Previous note');
  await expect(previous).toHaveAttribute('aria-disabled', 'true');
  // A real click (Playwright's actionability check treats aria-disabled as disabled).
  await previous.click({ force: true });
  await expect(previous).toBeFocused();
  await expect(info(page)).toHaveText(first!);
  // Arrows still work with focus on a button; ArrowUp then ArrowDown changes nothing.
  const scroll = await page.evaluate('scrollY');
  await page.keyboard.press('ArrowUp');
  await expect(count(page)).toHaveText('1 note changed');
  await page.keyboard.press('Escape');
  await expect(editBar(page)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(count(page)).toHaveText('No notes changed');
  expect(await page.evaluate('scrollY')).toBe(scroll);
  // Next note all the way to the last note: focus stays on it.
  const next = button(page, 'Next note');
  await next.focus();
  for (let i = 0; i < 100 && (await next.getAttribute('aria-disabled')) !== 'true'; i++) {
    await page.keyboard.press('Enter');
  }
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(next).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editBar(page)).toHaveCount(0);
  await expect(button(page, 'Edit in lane')).toBeFocused();
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });

  test('tapping a note bar selects it', async ({ page }) => {
    await openHymnSoprano(page);
    await button(page, 'Edit in lane').click();
    await expect(editBar(page)).toBeFocused();
    const before = await info(page).textContent();
    // The bar right after the selected one, at its centre.
    const target = page.locator('.pitch-lane__bar:not([data-selected])').nth(1);
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(info(page)).not.toHaveText(before!);
    await expect(selectedBar(page)).toHaveCount(1);
    // Arrows work after a tap (focus is in the lane block).
    const tapped = await info(page).textContent();
    await page.keyboard.press('ArrowLeft');
    await expect(info(page)).not.toHaveText(tapped!);
  });
});

test('round trip: a lane edit is saved to Recent scans and survives a reload', async ({ page }) => {
  await page.goto('/');
  await scanTwoParts(page);
  await page.getByRole('radio', { name: /^Soprano/ }).check();
  await button(page, 'Edit in lane').click();
  for (let i = 0; i < 10 && (await info(page).textContent()) !== 'Bar 2: F♯4'; i++) {
    await button(page, 'Next note').click();
  }
  await expect(info(page)).toHaveText('Bar 2: F♯4');
  await button(page, 'Semitone down').click();
  await expect(info(page)).toHaveText('Bar 2: F4, was F♯4');
  await button(page, 'Save changes').click();
  await expect(editBar(page)).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'Your note changes are saved.' }),
  ).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Soprano: 6 notes, F4–G5' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Soprano: 6 notes, F4–G5' })).toBeChecked();
  await expect(button(page, 'Play')).toBeEnabled();

  await page.reload();
  await page.getByRole('button', { name: 'Open tiny-page' }).click();
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible();
  await button(page, 'Edit notes').click();
  await page.getByRole('combobox', { name: 'Bar', exact: true }).selectOption({ label: 'Bar 2' });
  await expect(
    page
      .getByRole('group', { name: 'Voice 1, note 2', exact: true })
      .getByRole('combobox', { name: 'Accidental' }),
  ).toHaveValue('0');
});
