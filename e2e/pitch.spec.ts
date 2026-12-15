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

/** getUserMedia returns a steady 440 Hz oscillator stream instead of the fake device's beep. */
function micPlays440() {
  const g = globalThis as unknown as {
    AudioContext: new () => AudioContextLike;
    navigator: { mediaDevices: { getUserMedia(constraints: unknown): Promise<unknown> } };
  };
  g.navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new g.AudioContext();
    await ctx.resume();
    const osc = ctx.createOscillator();
    osc.frequency.value = 440;
    const destination = ctx.createMediaStreamDestination();
    osc.connect(destination);
    osc.start();
    return destination.stream;
  };
}

test('AC23: a 440 Hz mic shows A4 within ±5 cents and 438–442 Hz within 3 s', async ({ page }) => {
  await page.addInitScript(micPlays440);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Pitch' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Turn on microphone' }).click();

  const pitch = page.getByRole('region', { name: 'Pitch' });
  const note = pitch.getByText(/^[A-G]#?\d [-+]?\d+ cents$/);
  const hz = pitch.getByText(/^\d+\.\d Hz$/);
  await expect(note).toBeVisible({ timeout: 3000 });
  await expect(hz).toBeVisible();

  // Read a few successive values: every one must be A4 ±5 cents and 438–442 Hz.
  for (let i = 0; i < 5; i++) {
    const [noteName, cents] = (await note.textContent())!.split(' ');
    expect(noteName).toBe('A4');
    expect(Math.abs(Number(cents))).toBeLessThanOrEqual(5);
    const frequency = parseFloat((await hz.textContent())!);
    expect(frequency).toBeGreaterThanOrEqual(438);
    expect(frequency).toBeLessThanOrEqual(442);
    await page.waitForTimeout(100);
  }
  await expect(pitch).not.toContainText('No pitch detected');
});

test('AC24: turning the mic off removes the Pitch section', async ({ page }) => {
  await page.addInitScript(micPlays440);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  const pitch = page.getByRole('region', { name: 'Pitch' });
  await expect(pitch).toBeVisible({ timeout: 3000 });

  await page.getByRole('button', { name: 'Turn off microphone' }).click();
  await expect(pitch).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Turn on microphone' })).toBeVisible();
});
