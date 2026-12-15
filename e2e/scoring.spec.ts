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

const runWithMicAt = async (
  page: import('@playwright/test').Page,
  frequency: number,
  fixture = 'e2e/fixtures/four-a4.musicxml',
  part?: RegExp,
) => {
  await page.addInitScript(micPlays, frequency);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await expect(page.getByRole('region', { name: 'Pitch' })).toBeVisible({ timeout: 3000 });
  await page.getByLabel('Open score').setInputFiles(fixture);
  if (part) await page.getByRole('radio', { name: part }).check({ timeout: 5000 });
  const scoring = page.getByRole('region', { name: 'Scoring' });
  await expect(scoring).toContainText('Play with the microphone on to be scored.', {
    timeout: 5000,
  });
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

// VC-017: one part "Choir", voice 1 = four C5, voice 2 = four A4 on the same staff.
// VC-019: the part splits into "Choir (upper)" (C5) and "Choir (lower)" (A4).
test('VC-017: with voice 2 (A4) picked, a 440 Hz mic hits all four notes', async ({ page }) => {
  const scoring = await runWithMicAt(
    page,
    440,
    'e2e/fixtures/two-voices.musicxml',
    /^Choir \(lower\)/,
  );
  await expect(scoring).toContainText('Run complete: 4 of 4 notes hit (100%)', { timeout: 5000 });
});

test('VC-017: with voice 1 (C5) picked, a 440 Hz mic hits none', async ({ page }) => {
  const scoring = await runWithMicAt(
    page,
    440,
    'e2e/fixtures/two-voices.musicxml',
    /^Choir \(upper\)/,
  );
  await expect(scoring).toContainText('Run complete: 0 of 4 notes hit (0%)', { timeout: 5000 });
});

// VC-018: bars 1–2 (four A4 each) end with a backward repeat, so 16 notes are performed.
test('VC-018: repeats are played and scored in performed order', async ({ page }) => {
  const scoring = await runWithMicAt(page, 440, 'e2e/fixtures/repeat-a4.musicxml');
  await expect(page.getByText('Bar 2', { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(page.getByText('Bar 1', { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(scoring).toContainText('Run complete: 16 of 16 notes hit (100%)', {
    timeout: 10000,
  });
});

// VC-019: two "Voice" parts with two voices each split into Soprano (C5), Alto (A4, one quarter
// rest, so 7 notes), Tenor (E3) and Bass (C3); 2 bars at 240 BPM.
test('VC-019: SATB on two staves, "Alto" picked, a 440 Hz mic hits every Alto note', async ({
  page,
}) => {
  const scoring = await runWithMicAt(
    page,
    440,
    'e2e/fixtures/satb-two-staves.musicxml',
    /^Alto: 7 notes, A4–A4$/,
  );
  await expect(page.getByRole('radio', { name: /^Soprano: 8 notes/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Tenor: 8 notes/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Bass: 8 notes/ })).toBeVisible();
  await expect(scoring).toContainText('Run complete: 7 of 7 notes hit (100%)', { timeout: 6000 });
});
