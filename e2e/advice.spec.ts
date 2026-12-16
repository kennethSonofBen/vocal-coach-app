import { expect, test, type Page } from '@playwright/test';

// VC-029: the Advice card after a run. The mic init script is the one in runSummary.spec.ts
// (not exported there), written against `globalThis` because the e2e tsconfig has no DOM types.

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

/** The `.advice-card` box in page coordinates (Play scrolls the page on small viewports). */
const adviceBox = (page: Page) =>
  page.locator('.advice-card').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const { scrollX, scrollY } = globalThis as unknown as { scrollX: number; scrollY: number };
    return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
  });

/** Mic at `frequency`, four-a4 loaded, idle advice shown. */
const loadWithMicAt = async (page: Page, frequency: number) => {
  await page.addInitScript(micPlays, frequency);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await expect(page.getByRole('region', { name: 'Pitch' })).toBeVisible({ timeout: 3000 });
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
  await expect(page.locator('.advice-card')).toContainText(
    'Advice on your singing appears here after a run.',
    { timeout: 5000 },
  );
};

/** Plays four-a4 to its end. */
const playRun = async (page: Page) => {
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('region', { name: 'Scoring' })).toContainText('Run complete', {
    timeout: 5000,
  });
};

test('a 440 Hz run shows the "clean" tip', async ({ page }) => {
  await loadWithMicAt(page, 440);
  await playRun(page);
  await expect(page.locator('[data-advice="clean"]')).toBeVisible();
});

test('a 450 Hz run (+39 cents, all hit) shows the "sharp" tip', async ({ page }) => {
  await loadWithMicAt(page, 450);
  await playRun(page);
  await expect(page.getByRole('region', { name: 'Scoring' })).toContainText(
    'Run complete: 4 of 4 notes hit',
  );
  await expect(page.locator('[data-advice="sharp"]')).toContainText('cents sharp');
});

for (const viewport of [
  { width: 360, height: 800 },
  { width: 1280, height: 900 },
]) {
  test(`at ${viewport.width}px the Advice card keeps its box and its body does not overflow`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await loadWithMicAt(page, 450);
    const before = await adviceBox(page);
    await playRun(page);
    await expect(page.locator('[data-advice]').first()).toBeVisible();
    expect(await adviceBox(page)).toEqual(before);
    const body = await page
      .locator('.advice-card__body')
      .evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(body.scroll).toBeLessThanOrEqual(body.client);
  });
}
