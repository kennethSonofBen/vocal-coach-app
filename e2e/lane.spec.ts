import { expect, test, type Page } from '@playwright/test';

// VC-022: the pitch lane. The mic init script follows e2e/scoring.spec.ts. Written against
// `globalThis` because the e2e tsconfig has no DOM types.

interface NodeLike {
  connect(destination: unknown): unknown;
}
interface OscillatorLike extends NodeLike {
  frequency: { value: number };
  start(): void;
}
interface AudioContextLike {
  resume(): Promise<void>;
  createOscillator(): OscillatorLike;
  createMediaStreamDestination(): NodeLike & { stream: unknown };
}

/** getUserMedia returns a steady oscillator stream at `frequency` Hz. */
function micPlays(frequency: number) {
  const g = globalThis as unknown as {
    AudioContext: new () => AudioContextLike;
    navigator: { mediaDevices: { getUserMedia(constraints: unknown): Promise<unknown> } };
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

const FIXTURE = 'e2e/fixtures/four-a4.musicxml';
const LANE_NAME = 'Pitch lane: the Voice line as bars, your sung pitch as a line over it';

/** Mic at `frequency`, four-a4 loaded, one run played to the end. Returns the Pitch region. */
const runWithMicAt = async (page: Page, frequency: number) => {
  await page.addInitScript(micPlays, frequency);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  const pitch = page.getByRole('region', { name: 'Pitch' });
  await expect(pitch).toBeVisible({ timeout: 3000 });
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  const scoring = page.getByRole('region', { name: 'Scoring' });
  await expect(scoring).toContainText('Play with the microphone on to be scored.', {
    timeout: 5000,
  });
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(scoring).toContainText('Run complete', { timeout: 5000 });
  return pitch;
};

test('after loading: the lane shows 4 upcoming bars and a "Bar 1" label', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  await expect(page.getByRole('img', { name: LANE_NAME })).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.pitch-lane__bar[data-status="upcoming"]')).toHaveCount(4);
  await expect(page.locator('.pitch-lane__label[data-label="Bar 1"]')).toHaveCount(1);
});

test('a 440 Hz mic: after the run, 4 hit bars and a trace inside the Pitch region', async ({
  page,
}) => {
  const pitch = await runWithMicAt(page, 440);
  await expect(pitch.getByRole('img', { name: LANE_NAME })).toBeVisible();
  await expect(pitch.locator('.pitch-lane__bar[data-status="hit"]')).toHaveCount(4);
  expect(await pitch.locator('.pitch-lane__trace').count()).toBeGreaterThanOrEqual(1);
});

test('a 220 Hz mic: after the run, 4 miss bars (octave errors are misses)', async ({ page }) => {
  const pitch = await runWithMicAt(page, 220);
  await expect(pitch.locator('.pitch-lane__bar[data-status="miss"]')).toHaveCount(4);
});

test('lane colours: accent playhead on the lane background', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  await expect(page.getByRole('img', { name: LANE_NAME })).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.pitch-lane__playhead')).toHaveCSS('stroke', 'rgb(245, 184, 65)');
  await expect(page.locator('.pitch-lane')).toHaveCSS('background-color', 'rgb(18, 22, 42)');
});

test('VC-034: Stop resets the lane to 4 upcoming bars, no trace, playhead as before Play', async ({
  page,
}) => {
  await page.addInitScript(micPlays, 440);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  const pitch = page.getByRole('region', { name: 'Pitch' });
  await expect(pitch).toBeVisible({ timeout: 3000 });
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  await expect(page.getByRole('region', { name: 'Scoring' })).toContainText(
    'Play with the microphone on to be scored.',
    { timeout: 5000 },
  );
  // Loop: Stop lands mid-pass or in a gap, and both must reset.
  await page.getByRole('checkbox', { name: 'Loop' }).check();
  const playhead = pitch.locator('.pitch-lane__playhead');
  const before = await playhead.getAttribute('x1');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(pitch.locator('.pitch-lane__bar[data-status="hit"]').first()).toBeVisible({
    timeout: 5000,
  });
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(pitch.locator('.pitch-lane__bar[data-status="upcoming"]')).toHaveCount(4);
  await expect(pitch.locator('.pitch-lane__bar')).toHaveCount(4);
  await expect(pitch.locator('.pitch-lane__trace')).toHaveCount(0);
  await expect(pitch.locator('.pitch-lane__dot')).toHaveCount(0);
  await expect(playhead).toHaveAttribute('x1', before!);
});

/** Mic at 440 Hz, four-a4 loaded and looping, so the dot shows while the test measures. */
const dotBox = async (page: Page, fullScreen: boolean) => {
  await page.addInitScript(micPlays, 440);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await expect(page.getByRole('region', { name: 'Pitch' })).toBeVisible({ timeout: 3000 });
  await page.getByLabel('Open score').setInputFiles(FIXTURE);
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
  await page.getByRole('checkbox', { name: 'Loop' }).check();
  if (fullScreen) {
    await page.getByRole('button', { name: 'Full screen' }).click();
    await expect(page.locator('.practice')).toHaveAttribute('data-fullscreen', 'api');
  }
  await page.getByRole('button', { name: 'Play' }).click();
  const dot = page.locator('.pitch-lane__dot');
  await expect(dot).toBeVisible({ timeout: 5000 });
  return (await dot.boundingBox())!;
};

test('VC-038: the dot is a 14px circle at 360×800', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const box = await dotBox(page, false);
  expect(Math.abs(box.width - 14)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(box.height - 14)).toBeLessThanOrEqual(0.5);
});

test('VC-038: the dot is a 14px circle in full screen at 1280×800', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const box = await dotBox(page, true);
  expect(Math.abs(box.width - 14)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(box.height - 14)).toBeLessThanOrEqual(0.5);
});
