import { expect, test } from '@playwright/test';

// Init script run in the page before the app. Written against `globalThis` because the e2e
// tsconfig has no DOM types.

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

const runWithMicAt = async (page: import('@playwright/test').Page, frequency: number) => {
  await page.addInitScript(micPlays, frequency);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await expect(page.getByRole('region', { name: 'Pitch' })).toBeVisible({ timeout: 3000 });
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
  const scoring = page.getByRole('region', { name: 'Scoring' });
  await expect(scoring).toContainText('Play with the microphone on to be scored.');
  await page.getByRole('button', { name: 'Play' }).click();
  return scoring;
};

test('a 440 Hz mic hits all four A4 notes', async ({ page }) => {
  const scoring = await runWithMicAt(page, 440);
  await expect(scoring).toContainText('Run complete: 4 of 4 notes hit (100%)', { timeout: 5000 });
});

test('a 466.16 Hz mic (A#4, +100 cents) misses all four A4 notes', async ({ page }) => {
  const scoring = await runWithMicAt(page, 466.16);
  await expect(scoring).toContainText('Run complete: 0 of 4 notes hit (0%)', { timeout: 5000 });
});
