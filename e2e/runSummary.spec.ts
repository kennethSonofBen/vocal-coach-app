import { expect, test, type Page } from '@playwright/test';

// VC-023: the run summary in the "This run" card. The mic init script is the one in
// scoring.spec.ts (not exported there), written against `globalThis` because the e2e tsconfig
// has no DOM types.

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

/** The `.scoring-card` box in page coordinates (Play scrolls the page on small viewports). */
const cardBox = (page: Page) =>
  page.locator('.scoring-card').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const { scrollX, scrollY } = globalThis as unknown as { scrollX: number; scrollY: number };
    return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
  });

/** Mic at `frequency`, four-a4 loaded; returns the Scoring region and its box before Play. */
const loadWithMicAt = async (page: Page, frequency: number) => {
  await page.addInitScript(micPlays, frequency);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await expect(page.getByRole('region', { name: 'Pitch' })).toBeVisible({ timeout: 3000 });
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
  const scoring = page.getByRole('region', { name: 'Scoring' });
  await expect(scoring).toContainText('Play with the microphone on to be scored.', {
    timeout: 5000,
  });
  return scoring;
};

test('a 440 Hz run shows "100% hit", four hit cells and "No missed bars"', async ({ page }) => {
  const scoring = await loadWithMicAt(page, 440);
  const before = await cardBox(page);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(scoring).toContainText('Run complete: 4 of 4 notes hit (100%)', { timeout: 5000 });
  await expect(scoring.locator('.run-summary__percent')).toHaveText('100% hit');
  await expect(scoring.locator('.run-strip__note[data-status="hit"]')).toHaveCount(4);
  await expect(scoring.getByText('No missed bars')).toBeVisible();
  // The card keeps its box from before Play to the summary (VC-025).
  expect(await cardBox(page)).toEqual(before);
});

test('a 466.16 Hz run: four miss cells, then "Loop bar 1" sets up the loop', async ({ page }) => {
  const scoring = await loadWithMicAt(page, 466.16);
  const before = await cardBox(page);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(scoring).toContainText('Run complete: 0 of 4 notes hit (0%)', { timeout: 5000 });
  await expect(scoring.locator('.run-summary__percent')).toHaveText('0% hit');
  await expect(scoring.locator('.run-strip__note[data-status="miss"]')).toHaveCount(4);
  await expect(scoring.getByRole('img', { name: 'Note by note: 0 hit, 4 missed' })).toBeVisible();
  expect(await cardBox(page)).toEqual(before);

  await scoring.getByRole('button', { name: 'Loop bar 1' }).click();
  await expect(page.getByLabel('From bar')).toHaveValue('1');
  await expect(page.getByLabel('To bar')).toHaveValue('1');
  await expect(page.getByRole('checkbox', { name: 'Loop' })).toBeChecked();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeFocused();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeDisabled();
  await play.click();
  await expect(page.getByText('Loop 1', { exact: true })).toBeVisible({ timeout: 3000 });
});
