import { expect, test, type Locator, type Page } from '@playwright/test';

// VC-039: where to breathe. breaths.musicxml: one part "Voice", 4/4 at 100 BPM (0.6 s a
// quarter). Breaths: punctuation after "on," (5.5–6, cue 4.5–6 = 2.7–3.6 s), mark after
// "breathe" (7.5–8, cue 6.5–8), rest after "deep" (10–12, cue 9–12), phrase after "on"
// (18.5–19, cue 17.5–19). The cue shows "Breathe next" (data-phase "next") during the beat
// before each breath and "Breathe" ("now") during the breath itself. The lyric lines are
// "Sing out and sing on," and "breathe deep".
// Written against `globalThis` because the e2e tsconfig has no DOM types.

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const FIXTURE = 'e2e/fixtures/breaths.musicxml';

async function openBreaths(page: Page) {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
}

const cue = (page: Page) => page.locator('.pitch-lane__breath-cue');

/** Records every data-phase the cue takes (some last only 0.3 s, too short for polling). */
async function recordPhases(page: Page) {
  await page.evaluate(() => {
    type El = { getAttribute(n: string): string | null };
    const g = globalThis as unknown as {
      phases: string[];
      document: { querySelector(s: string): El };
      MutationObserver: new (cb: () => void) => {
        observe(el: El, o: { attributes: boolean; attributeFilter: string[] }): void;
      };
    };
    const el = g.document.querySelector('.pitch-lane__breath-cue');
    g.phases = [el.getAttribute('data-phase') ?? ''];
    new g.MutationObserver(() => {
      const phase = el.getAttribute('data-phase') ?? '';
      if (g.phases.at(-1) !== phase) g.phases.push(phase);
    }).observe(el, { attributes: true, attributeFilter: ['data-phase'] });
  });
  return () => page.evaluate(() => (globalThis as unknown as { phases: string[] }).phases);
}
const marks = (page: Page) => page.locator('.pitch-lane__breath-mark');
const currentLine = (page: Page) => page.locator('.lyrics__line[data-line="current"]');
const syllable = (page: Page, text: string) =>
  page.locator('.lyrics__syllable').filter({ hasText: new RegExp(`^${text}$`) });

const fontSize = (locator: Locator) =>
  locator.evaluate(
    (el) =>
      (
        globalThis as unknown as { getComputedStyle(e: unknown): { fontSize: string } }
      ).getComputedStyle(el).fontSize,
  );

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('no box');
  return box;
}

const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 0.5 &&
  inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5;

const intersects = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('preview: the cue is in the lane and the lyric line marks on, (and breathe on the next)', async ({
  page,
}) => {
  await openBreaths(page);
  await expect(cue(page)).toHaveCount(1);
  await expect(cue(page)).toHaveAttribute('data-active', 'false');
  await expect(currentLine(page)).toHaveText('Sing out and sing on,');
  await expect(currentLine(page).locator('[data-breath="true"]')).toHaveText(['on,']);
  await expect(page.locator('.lyrics [data-breath="true"]')).toHaveText(['on,', 'breathe', 'deep']);
  await expect(page.locator('.lyrics__line[data-line="next"]')).toHaveText('breathe deep');
});

test('Play: the cue lights before "on,", goes off afterwards, and is off after Stop', async ({
  page,
}) => {
  await openBreaths(page);
  const phases = await recordPhases(page);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(cue(page)).toHaveAttribute('data-active', 'true', { timeout: 5000 });
  await expect(syllable(page, 'on,')).toHaveAttribute('data-cue', 'true');
  // While playing, the breaths are in the lane: a mark and the comma's tint.
  expect(await marks(page).count()).toBeGreaterThan(0);
  await expect(page.locator('.pitch-lane__breath[data-source="punctuation"]')).toHaveCount(1);
  await expect(page.locator('.pitch-lane__breath[data-cue="true"]')).toHaveCount(1);
  await expect(cue(page)).toHaveAttribute('data-active', 'false', { timeout: 10000 });
  await expect(page.locator('.lyrics [data-cue="true"]')).toHaveCount(0);
  // "Breathe next" first, then the solid "Breathe" during the breath, then off.
  expect((await phases()).slice(0, 4)).toEqual(['none', 'next', 'now', 'none']);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(cue(page)).toHaveAttribute('data-active', 'false');
  await expect(page.locator('.lyrics [data-cue="true"]')).toHaveCount(0);
});

test('layout stability: nothing moves when the cue lights', async ({ page }) => {
  await openBreaths(page);
  const selectors = [
    '.lyrics__word',
    '.lyrics',
    '.pitch-lane',
    '.pitch-lane__legend',
    '.transport',
  ];
  // Page coordinates, so scrolling Play into view doesn't count as a move.
  const boxes = () =>
    page.evaluate((list) => {
      const g = globalThis as unknown as {
        scrollX: number;
        scrollY: number;
        document: {
          querySelectorAll(s: string): Iterable<{ getBoundingClientRect(): Box }>;
        };
      };
      return list.flatMap((s) =>
        [...g.document.querySelectorAll(s)].map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x + g.scrollX, y: r.y + g.scrollY, width: r.width, height: r.height };
        }),
      );
    }, selectors);
  const before = await boxes();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(cue(page)).toHaveAttribute('data-active', 'true', { timeout: 5000 });
  const during = await boxes();
  expect(during).toHaveLength(before.length);
  during.forEach((box, i) => {
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(box[key] - before[i][key]), `box ${i} ${key}`).toBeLessThanOrEqual(0.5);
    }
  });
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 844, height: 390 },
]) {
  test(`full screen at ${viewport.width}×${viewport.height}: cue, bigger marks, nothing outside`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openBreaths(page);
    await page.getByRole('button', { name: 'Play' }).click();
    // On the normal page: the first breath's mark is in view once the cue lights.
    await expect(cue(page)).toHaveAttribute('data-active', 'true', { timeout: 5000 });
    const normalSize = parseFloat(await fontSize(marks(page).first()));

    await page.getByRole('button', { name: 'Full screen' }).click();
    await expect(page.locator('.practice')).toHaveAttribute('data-fullscreen', 'api');
    // The cue goes off and lights again for a later breath.
    await expect(cue(page)).toHaveAttribute('data-active', 'false', { timeout: 5000 });
    await expect(cue(page)).toHaveAttribute('data-active', 'true', { timeout: 10000 });
    await expect(cue(page)).toBeVisible();
    // The solid "Breathe" during a breath (the rest after "deep" lasts 1.2 s).
    await expect(cue(page)).toHaveAttribute('data-phase', 'now', { timeout: 10000 });
    await expect(cue(page)).toHaveCSS('opacity', '1', { timeout: 10000 });

    const lane = await boxOf(page.locator('.pitch-lane'));
    const cueBox = await boxOf(cue(page));
    expect(inside(cueBox, lane)).toBe(true);
    const overlay = await boxOf(page.locator('.placeholder__message'));
    expect(intersects(cueBox, overlay)).toBe(false);

    expect(await marks(page).count()).toBeGreaterThan(0);
    for (const mark of await marks(page).all()) {
      expect(parseFloat(await fontSize(mark))).toBeGreaterThan(normalSize);
    }

    // VC-038's check: no visible element outside the viewport (lane children clipped to it).
    const outside = await page.evaluate(() => {
      type El = {
        tagName: string;
        className: unknown;
        getBoundingClientRect(): Box;
        checkVisibility(): boolean;
        querySelectorAll(s: string): Iterable<El>;
        closest(s: string): El | null;
      };
      const g = globalThis as unknown as {
        innerWidth: number;
        innerHeight: number;
        document: { querySelector(s: string): El };
      };
      const root = g.document.querySelector('.practice');
      const laneRect = g.document.querySelector('.pitch-lane').getBoundingClientRect();
      const found: string[] = [];
      for (const el of root.querySelectorAll('*')) {
        if (!el.checkVisibility()) continue;
        let r = el.getBoundingClientRect();
        if (r.width <= 1 && r.height <= 1) continue;
        if (el.closest('.pitch-lane') && el.className !== 'pitch-lane') {
          const left = Math.max(r.x, laneRect.x);
          const top = Math.max(r.y, laneRect.y);
          const right = Math.min(r.x + r.width, laneRect.x + laneRect.width);
          const bottom = Math.min(r.y + r.height, laneRect.y + laneRect.height);
          if (right <= left || bottom <= top) continue;
          r = { x: left, y: top, width: right - left, height: bottom - top };
        }
        if (
          r.x < -0.5 ||
          r.y < -0.5 ||
          r.x + r.width > g.innerWidth + 0.5 ||
          r.y + r.height > g.innerHeight + 0.5
        ) {
          found.push(`${el.tagName}.${String(el.className)}`);
        }
      }
      return found;
    });
    expect(outside).toEqual([]);
  });
}
