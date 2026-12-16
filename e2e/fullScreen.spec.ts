import { expect, test, type Locator, type Page } from '@playwright/test';
import { buildTempoMap } from '../src/audio/tempoMap.ts';
import { formatClock, rangeTimes } from '../src/features/playback/transportTime.ts';

// VC-038: full-screen practice mode. satb-two-staves, Soprano: two 4/4 bars at 240 BPM, lyrics
// "Glo ry be to God on high" and "now". Written against `globalThis` because the e2e tsconfig
// has no DOM types.

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const FIXTURE = 'e2e/fixtures/satb-two-staves.musicxml';

/** Installed before the app: getUserMedia returns a steady oscillator stream at `frequency`. */
function micPlays(frequency: number) {
  const g = globalThis as unknown as {
    AudioContext: new () => {
      resume(): Promise<void>;
      createOscillator(): {
        frequency: { value: number };
        connect(d: unknown): unknown;
        start(): void;
      };
      createMediaStreamDestination(): { stream: unknown };
    };
    navigator: { mediaDevices: { getUserMedia(c: unknown): Promise<unknown> } };
  };
  g.navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new g.AudioContext();
    await ctx.resume();
    const osc = ctx.createOscillator();
    osc.frequency.value = frequency;
    const destination = ctx.createMediaStreamDestination();
    osc.connect(destination);
    osc.start();
    return destination.stream;
  };
}

/** Installed before the app: no Fullscreen API, as on iPhone Safari. */
function removeFullscreenApi() {
  const g = globalThis as unknown as { Element: { prototype: Record<string, unknown> } };
  delete g.Element.prototype.requestFullscreen;
}

async function openSoprano(page: Page, { mic }: { mic?: number } = {}) {
  if (mic !== undefined) await page.addInitScript(micPlays, mic);
  await page.goto('/');
  if (mic !== undefined) {
    await page.getByRole('button', { name: 'Turn on microphone' }).click();
    await expect(page.getByRole('region', { name: 'Pitch' })).toBeVisible({ timeout: 3000 });
  }
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  const soprano = page.getByRole('radio', { name: /^Soprano/ });
  await expect(soprano).toBeVisible({ timeout: 5000 });
  await soprano.check();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
}

const practice = (page: Page) => page.locator('.practice');
const fullScreenButton = (page: Page) => page.getByRole('button', { name: 'Full screen' });
const exitButton = (page: Page) => page.getByRole('button', { name: 'Exit full screen (Esc)' });

const scrollY = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { scrollY: number }).scrollY);

/** Scrolls so Play sits in the middle of the viewport; returns the scroll position. */
async function scrollToPlay(page: Page) {
  await page.getByRole('button', { name: 'Play' }).evaluate((el) => {
    (el as unknown as { scrollIntoView(o: unknown): void }).scrollIntoView({ block: 'center' });
  });
  const y = await scrollY(page);
  expect(y).toBeGreaterThan(100);
  return y;
}

const isFullscreenElement = (page: Page) =>
  page.evaluate(() => {
    const d = (globalThis as unknown as { document: { fullscreenElement: unknown } }).document;
    const el = d.fullscreenElement as { classList?: { contains(c: string): boolean } } | null;
    return !!el?.classList?.contains('practice');
  });

const isLocked = (page: Page) =>
  page.evaluate(() =>
    (
      globalThis as unknown as {
        document: { documentElement: { classList: { contains(c: string): boolean } } };
      }
    ).document.documentElement.classList.contains('fullscreen-lock'),
  );

async function expectBox(locator: Locator, expected: Box) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(box![key] - expected[key])).toBeLessThanOrEqual(0.5);
  }
}

/** Back on the normal page: no attribute or class, scroll restored, "Full screen" focused. */
async function expectLeft(page: Page, savedY: number) {
  await expect(practice(page)).not.toHaveAttribute('data-fullscreen');
  expect(await isLocked(page)).toBe(false);
  await expect.poll(() => scrollY(page)).toBeGreaterThanOrEqual(savedY - 1);
  await expect.poll(() => scrollY(page)).toBeLessThanOrEqual(savedY + 1);
  await expect(fullScreenButton(page)).toBeFocused();
}

test.describe('entering and leaving', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('API mode: .practice fills the screen; the Exit button leaves it', async ({ page }) => {
    await openSoprano(page);
    const savedY = await scrollToPlay(page);
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'api');
    expect(await isFullscreenElement(page)).toBe(true);
    await expectBox(practice(page), { x: 0, y: 0, width: 1280, height: 800 });
    await expect(page.getByRole('button', { name: 'Play' })).toBeFocused();
    await exitButton(page).click();
    await expect.poll(() => isFullscreenElement(page)).toBe(false);
    await expectLeft(page, savedY);
  });

  test('API mode: leaving from outside the app returns to the page', async ({ page }) => {
    await openSoprano(page);
    const savedY = await scrollToPlay(page);
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'api');
    await page.evaluate(() =>
      (
        globalThis as unknown as { document: { exitFullscreen(): Promise<void> } }
      ).document.exitFullscreen(),
    );
    await expectLeft(page, savedY);
  });

  test('fallback: covers the viewport, the page does not scroll; Exit leaves', async ({ page }) => {
    await page.addInitScript(removeFullscreenApi);
    await openSoprano(page);
    const savedY = await scrollToPlay(page);
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'css');
    expect(await isLocked(page)).toBe(true);
    await expectBox(practice(page), { x: 0, y: 0, width: 1280, height: 800 });
    const { scrollHeight, innerHeight } = await page.evaluate(() => {
      const g = globalThis as unknown as {
        innerHeight: number;
        document: { scrollingElement: { scrollHeight: number } };
      };
      return { scrollHeight: g.document.scrollingElement.scrollHeight, innerHeight: g.innerHeight };
    });
    expect(scrollHeight).toBeLessThanOrEqual(innerHeight);
    await expect(page.getByRole('button', { name: 'Play' })).toBeFocused();
    await exitButton(page).click();
    await expectLeft(page, savedY);
  });

  test('fallback: Esc leaves', async ({ page }) => {
    await page.addInitScript(removeFullscreenApi);
    await openSoprano(page);
    const savedY = await scrollToPlay(page);
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'css');
    await page.keyboard.press('Escape');
    await expectLeft(page, savedY);
  });

  test('playback carries on: "Bar n" keeps advancing after entering', async ({ page }) => {
    await openSoprano(page);
    await page.getByLabel('Tempo').fill('50');
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.getByText('Bar 1', { exact: true })).toBeVisible({ timeout: 3000 });
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'api');
    await expect(page.getByRole('button', { name: 'Pause' })).toBeFocused();
    await expect(page.locator('.fs-top__bar')).toHaveText('Bar 2 of 2', { timeout: 5000 });
  });

  test('times: the total from rangeTimes; elapsed reaches 0:01 after Play', async ({ page }) => {
    await openSoprano(page);
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'api');
    // satb: 8 quarters at 240 BPM, tempo 100%, no bars.
    const map = buildTempoMap([{ startQuarter: 0, bpm: 240 }]);
    const total = formatClock(rangeTimes(map, 1, 0, 8, undefined).totalSec);
    await expect(page.locator('[data-time="total"]')).toHaveText(total);
    await expect(page.locator('[data-time="elapsed"]')).toHaveText('0:00');
    await expect(page.locator('.transport__fs')).toContainText('Tempo 100%');
    await expect(page.locator('.transport__fs')).toContainText('Loop off');
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.locator('[data-time="elapsed"]')).toHaveText('0:01', { timeout: 2500 });
  });

  test('lyrics at 1280×800: 48px and 30px, the first line is not truncated', async ({ page }) => {
    await openSoprano(page);
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'api');
    const current = page.locator('.lyrics__line[data-line="current"]');
    await expect(current).toHaveText('Glo ry be to God on high');
    await expect(current).toHaveCSS('font-size', '48px');
    await expect(page.locator('.lyrics__line[data-line="next"]')).toHaveCSS('font-size', '30px');
    const { scrollWidth, clientWidth } = await current.evaluate((e) => {
      const el = e as unknown as { scrollWidth: number; clientWidth: number };
      return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
});

const SIZES = [
  { width: 1280, height: 800, lane: 522, label: 18, current: 48, next: 30 },
  { width: 1920, height: 1080, lane: 696, label: 22, current: 72, next: 44 },
  { width: 844, height: 390, lane: 204, label: 13, current: 28, next: 18 },
  { width: 360, height: 800, lane: 614, label: 13, current: 28, next: 18 },
];

for (const size of SIZES) {
  test(`sizes at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await openSoprano(page);
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'api');
    const lane = await page.locator('.pitch-lane').boundingBox();
    expect(Math.abs(lane!.height - size.lane)).toBeLessThanOrEqual(2);
    for (const label of await page.locator('.pitch-lane__label').all()) {
      await expect(label).toHaveCSS('font-size', `${size.label}px`);
    }
    await expect(page.locator('.lyrics__line[data-line="current"]')).toHaveCSS(
      'font-size',
      `${size.current}px`,
    );
    await expect(page.locator('.lyrics__line[data-line="next"]')).toHaveCSS(
      'font-size',
      `${size.next}px`,
    );

    const report = await page.evaluate(() => {
      type El = {
        tagName: string;
        className: unknown;
        scrollWidth: number;
        clientWidth: number;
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
      const lane = g.document.querySelector('.pitch-lane').getBoundingClientRect();
      const outside: string[] = [];
      for (const el of root.querySelectorAll('*')) {
        if (!el.checkVisibility()) continue;
        let r = el.getBoundingClientRect();
        // Visually hidden text (1px, clipped) is skipped.
        if (r.width <= 1 && r.height <= 1) continue;
        // The lane clips its scrolling content (overflow: hidden): only the part inside counts.
        if (el.closest('.pitch-lane') && el.className !== 'pitch-lane') {
          const left = Math.max(r.x, lane.x);
          const top = Math.max(r.y, lane.y);
          const right = Math.min(r.x + r.width, lane.x + lane.width);
          const bottom = Math.min(r.y + r.height, lane.y + lane.height);
          if (right <= left || bottom <= top) continue;
          r = { x: left, y: top, width: right - left, height: bottom - top };
        }
        if (
          r.x < -0.5 ||
          r.y < -0.5 ||
          r.x + r.width > g.innerWidth + 0.5 ||
          r.y + r.height > g.innerHeight + 0.5
        ) {
          outside.push(`${el.tagName}.${String(el.className)}`);
        }
      }
      const fits = (s: string) => {
        const el = g.document.querySelector(s);
        return el.scrollWidth <= el.clientWidth;
      };
      const buttons = [...root.querySelectorAll('button')]
        .filter((b) => b.checkVisibility())
        .map((b) => b.getBoundingClientRect().height);
      return { outside, top: fits('.fs-top'), status: fits('.transport__fs'), buttons };
    });
    expect(report.outside).toEqual([]);
    expect(report.top).toBe(true);
    expect(report.status).toBe(true);
    expect(report.buttons.length).toBeGreaterThanOrEqual(3);
    for (const height of report.buttons) expect(height).toBeGreaterThanOrEqual(44);
  });
}

const STABLE = [
  '.fs-top',
  '.fs-top__bar-value',
  '.fs-top__hit-value',
  '.pitch-lane',
  '.pitch-card__readout',
  '.lyrics',
  '.transport__buttons',
  '.transport__fs',
];

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 844, height: 390 },
]) {
  test(`layout stability in full screen at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openSoprano(page, { mic: 440 });
    // Half tempo (4 s a pass) and Loop, so Pause still applies after the last line.
    await page.getByLabel('Tempo').fill('50');
    await page.getByRole('checkbox', { name: 'Loop' }).check();
    await fullScreenButton(page).click();
    await expect(practice(page)).toHaveAttribute('data-fullscreen', 'api');
    const boxes = () =>
      Promise.all(
        STABLE.map(async (s) => {
          const box = await page.locator(s).boundingBox();
          if (!box) throw new Error(`no box for ${s}`);
          return box;
        }),
      );
    const before = await boxes();
    const current = page.locator('.lyrics__line[data-line="current"]');
    const bar = page.locator('.fs-top__bar-value');

    await page.getByRole('button', { name: 'Play' }).click();
    await expect(bar).toHaveText('1', { timeout: 3000 });
    await expect(current).toHaveText('Glo ry be to God on high');
    const first = await boxes();
    await expect(bar).toHaveText('2', { timeout: 5000 });
    await expect(current).toHaveText('now', { timeout: 5000 });
    const second = await boxes();
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    const paused = await boxes();

    for (const state of [first, second, paused]) {
      state.forEach((box, i) => {
        for (const key of ['x', 'y', 'width', 'height'] as const) {
          expect(Math.abs(box[key] - before[i][key]), `${STABLE[i]} ${key}`).toBeLessThanOrEqual(
            0.5,
          );
        }
      });
    }
  });
}
