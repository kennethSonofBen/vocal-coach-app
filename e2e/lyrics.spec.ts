import { expect, test, type Page } from '@playwright/test';

// VC-027: lyrics under the pitch lane. satb-two-staves, Soprano: "Glo ry be to God on high"
// (bars 1-2, 24 characters) and "now". 2 bars at 240 BPM; the tempo is halved so a run lasts
// about 4 s. Written against `globalThis` because the e2e tsconfig has no DOM types.

const TEXT = 'rgb(232, 234, 242)';
const TEXT_MUTED = 'rgb(154, 163, 191)';
const ACCENT = 'rgb(245, 184, 65)';

const current = (page: Page) => page.locator('.lyrics__line[data-line="current"]');
const next = (page: Page) => page.locator('.lyrics__line[data-line="next"]');

async function openSoprano(page: Page) {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/satb-two-staves.musicxml');
  const soprano = page.getByRole('radio', { name: /^Soprano/ });
  await expect(soprano).toBeVisible({ timeout: 5000 });
  await soprano.check();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await page.getByLabel('Tempo').fill('50');
}

const boxes = (page: Page) =>
  Promise.all(
    ['.lyrics', '.pitch-lane__legend', '.transport'].map(async (s) => {
      const b = await page.locator(s).boundingBox();
      if (!b) throw new Error(`no box for ${s}`);
      return b;
    }),
  );

test('before Play: the first line and "now" as the next line', async ({ page }) => {
  await openSoprano(page);
  await expect(current(page)).toHaveText('Glo ry be to God on high');
  await expect(next(page)).toHaveText('now');
  await expect(page.locator('.lyrics__syllable[data-state="current"]')).toHaveCount(0);
});

test('during the run a syllable is current; later "now" is shown with an empty next line', async ({
  page,
}) => {
  await openSoprano(page);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.lyrics__syllable[data-state="current"]')).toHaveCount(1, {
    timeout: 5000,
  });
  await expect(current(page)).toHaveText('now', { timeout: 10_000 });
  await expect(next(page)).toHaveText('');
});

test('the lyrics, the legend and the transport do not move when the line changes', async ({
  page,
}) => {
  await openSoprano(page);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.lyrics__syllable[data-state="current"]')).toHaveCount(1, {
    timeout: 5000,
  });
  await expect(current(page)).toHaveText('Glo ry be to God on high');
  const first = await boxes(page);
  await expect(current(page)).toHaveText('now', { timeout: 10_000 });
  const second = await boxes(page);
  for (let i = 0; i < first.length; i++) {
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(second[i][key] - first[i][key])).toBeLessThanOrEqual(0.5);
    }
  }
  // VC-038: 72px on wide screens (60px below 720px).
  expect(first[0].height).toBeCloseTo(72, 0);
});

test('at 360px the lines fit without truncation and the page does not scroll sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openSoprano(page);
  const lines = page.locator('.lyrics__line');
  await expect(lines).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    const { scrollWidth, clientWidth } = await lines.nth(i).evaluate((e) => {
      const el = e as unknown as { scrollWidth: number; clientWidth: number };
      return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  }
  const { scrollWidth, innerWidth } = await page.evaluate(() => {
    const g = globalThis as unknown as {
      innerWidth: number;
      document: { documentElement: { scrollWidth: number } };
    };
    return { scrollWidth: g.document.documentElement.scrollWidth, innerWidth: g.innerWidth };
  });
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});

test('colours: upcoming --text, sung and the next line --text-muted, current --accent', async ({
  page,
}) => {
  await openSoprano(page);
  const upcoming = page.locator('.lyrics__syllable[data-state="upcoming"]').first();
  await expect(upcoming).toHaveCSS('color', TEXT);
  await expect(next(page)).toHaveCSS('color', TEXT_MUTED);
  await expect(page.locator('.lyrics__line[data-line="current"]')).toHaveCSS('font-weight', '500');

  await page.getByRole('button', { name: 'Play' }).click();
  // Read both colours in the same frame, while a syllable is current and an earlier one is sung.
  const handle = await page.waitForFunction(
    () => {
      const g = globalThis as unknown as {
        document: { querySelector(s: string): unknown };
        getComputedStyle(e: unknown): { color: string; textDecorationLine: string };
      };
      const cur = g.document.querySelector('.lyrics__syllable[data-state="current"]');
      const sung = g.document.querySelector('.lyrics__syllable[data-state="sung"]');
      if (!cur || !sung) return undefined;
      return {
        current: g.getComputedStyle(cur).color,
        underline: g.getComputedStyle(cur).textDecorationLine,
        sung: g.getComputedStyle(sung).color,
      };
    },
    undefined,
    { timeout: 10_000, polling: 'raf' },
  );
  expect(await handle.jsonValue()).toEqual({
    current: ACCENT,
    underline: 'underline',
    sung: TEXT_MUTED,
  });
});
