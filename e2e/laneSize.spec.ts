import { expect, test, type Page } from '@playwright/test';

// VC-038: the normal page's pitch lane has a fixed height (360px, 260px on phones), its svg is
// stretched to it with non-scaling strokes, and its labels stay inside. satb-two-staves,
// Soprano. Written against `globalThis` because the e2e tsconfig has no DOM types.

async function openSoprano(page: Page) {
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/satb-two-staves.musicxml');
  const soprano = page.getByRole('radio', { name: /^Soprano/ });
  await expect(soprano).toBeVisible({ timeout: 5000 });
  await soprano.check();
  await expect(page.locator('.pitch-lane')).toBeVisible();
}

const CASES = [
  { width: 1280, height: 800, lane: 360, label: 16 },
  { width: 1024, height: 768, lane: 360, label: 16 },
  { width: 720, height: 900, lane: 360, label: 16 },
  { width: 719, height: 900, lane: 260, label: 14 },
  { width: 360, height: 800, lane: 260, label: 14 },
  { width: 844, height: 390, lane: 260, label: 14 },
];

for (const c of CASES) {
  test(`at ${c.width}×${c.height} the lane is ${c.lane}px tall with ${c.label}px labels inside it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: c.width, height: c.height });
    await openSoprano(page);
    const lane = (await page.locator('.pitch-lane').boundingBox())!;
    expect(Math.abs(lane.height - c.lane)).toBeLessThanOrEqual(1);
    const svg = (await page.locator('.pitch-lane svg').boundingBox())!;
    expect(Math.abs(svg.height - lane.height)).toBeLessThanOrEqual(1);
    const labels = await page.locator('.pitch-lane__label').all();
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      await expect(label).toHaveCSS('font-size', `${c.label}px`);
      const box = (await label.boundingBox())!;
      // Bar labels past the lane's right edge are clipped (the lane scrolls); the rest are in.
      if (box.x >= lane.x + lane.width) continue;
      expect(box.x).toBeGreaterThanOrEqual(lane.x - 0.5);
      expect(box.y).toBeGreaterThanOrEqual(lane.y - 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(lane.y + lane.height + 0.5);
    }
  });
}

for (const [width, height, min] of [
  [1280, 800, 25],
  [360, 800, 18],
] as const) {
  test(`at ${width}×${height} the bars are at least ${min}px tall`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openSoprano(page);
    const box = (await page.locator('.pitch-lane__bar').first().boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(min);
  });
}

test('strokes do not scale: the playhead is 3px; svg keeps its viewBox', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSoprano(page);
  await expect(page.locator('.pitch-lane__playhead')).toHaveCSS('stroke-width', '3px');
  await expect(page.locator('.pitch-lane__playhead')).toHaveCSS(
    'vector-effect',
    'non-scaling-stroke',
  );
  const svg = page.locator('.pitch-lane svg');
  await expect(svg).toHaveAttribute('viewBox', '0 0 800 280');
  await expect(svg).toHaveAttribute('preserveAspectRatio', 'none');
});

test('lyrics at 1280×800: 28px / 20px in a 72px block', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSoprano(page);
  await expect(page.locator('.lyrics__line[data-line="current"]')).toHaveCSS('font-size', '28px');
  await expect(page.locator('.lyrics__line[data-line="next"]')).toHaveCSS('font-size', '20px');
  const box = (await page.locator('.lyrics').boundingBox())!;
  expect(Math.abs(box.height - 72)).toBeLessThanOrEqual(0.5);
});
