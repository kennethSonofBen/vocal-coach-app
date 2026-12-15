import { expect, test, type Locator } from '@playwright/test';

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

/** One reading of the Pitch section, read in a single step so note and Hz come from the same
 * render. `undefined` while it shows "No pitch detected". */
const readPitch = async (pitch: Locator) => {
  const text = (await pitch.textContent({ timeout: 100 }).catch(() => null)) ?? '';
  const note = /([A-G]#?\d) ([-+]?\d+) cents/.exec(text);
  const hz = /(\d+\.\d) Hz/.exec(text);
  if (!note || !hz) return undefined;
  return { name: note[1], cents: Number(note[2]), frequency: parseFloat(hz[1]) };
};
const isA4Within5Cents = (r: Awaited<ReturnType<typeof readPitch>>) =>
  !!r && r.name === 'A4' && Math.abs(r.cents) <= 5 && r.frequency >= 438 && r.frequency <= 442;

test('AC23: a 440 Hz mic shows A4 within ±5 cents and 438–442 Hz within 3 s', async ({ page }) => {
  await page.addInitScript(micPlays440);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Pitch' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Turn on microphone' }).click();

  const pitch = page.getByRole('region', { name: 'Pitch' });
  // The first frames after the stream starts can hold a partly filled window (silence, then the
  // sine onset), which gives a transient reading. Within 3 s of the click the reading must settle
  // on A4 (the poll starts right after the click, so its timeout is the 3 s budget).
  await expect
    .poll(async () => isA4Within5Cents(await readPitch(pitch)), { timeout: 3000, intervals: [50] })
    .toBe(true);

  // Once settled it stays there: every one of 5 successive readings is A4 ±5 cents, 438–442 Hz.
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(100);
    // Like the old locator-based read: wait (up to 1 s) for a shown reading, then check it.
    let reading = await readPitch(pitch);
    for (let tries = 0; !reading && tries < 20; tries++) {
      await page.waitForTimeout(50);
      reading = await readPitch(pitch);
    }
    expect(reading, `reading ${i + 1}`).toBeDefined();
    expect(reading!.name).toBe('A4');
    expect(Math.abs(reading!.cents)).toBeLessThanOrEqual(5);
    expect(reading!.frequency).toBeGreaterThanOrEqual(438);
    expect(reading!.frequency).toBeLessThanOrEqual(442);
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
