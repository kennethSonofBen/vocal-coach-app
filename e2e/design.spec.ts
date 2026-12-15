import { expect, test } from '@playwright/test';

// VC-021: the dark studio theme and layout. No screenshot baselines; computed styles and
// layout facts only.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('dark theme colours and the heading font', async ({ page }) => {
  const body = page.locator('body');
  await expect(body).toHaveCSS('background-color', 'rgb(15, 18, 32)');
  await expect(body).toHaveCSS('color', 'rgb(232, 234, 242)');
  await expect(page.getByRole('heading', { level: 1, name: 'Vocal Coach' })).toHaveCSS(
    'font-family',
    /^"Space Grotesk"/,
  );
});

test('before loading: the hero and two open cards', async ({ page }) => {
  await expect(page.locator('.hero')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What are you singing today?' })).toBeVisible();
  await expect(page.locator('.open-cards .open-card')).toHaveCount(2);
  await expect(page.locator('.open-card').first()).toBeVisible();
});

test.describe('with four-a4.musicxml loaded', () => {
  test.beforeEach(async ({ page }) => {
    await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
  });

  test('practice grid, transport and header chip', async ({ page }) => {
    await expect(page.locator('.hero')).toHaveCount(0);
    await expect(page.locator('.practice')).toBeVisible();
    await expect(page.locator('.transport')).toBeVisible();
    await expect(page.getByRole('banner').locator('.chip')).toBeVisible();
    await expect(page.getByRole('banner').locator('.chip')).toHaveText('Voice');
    await expect(
      page.locator('.practice__side').getByRole('region', { name: 'Scoring' }),
    ).toBeVisible();
  });

  test('the Play button shows a focus ring when focused with the keyboard', async ({ page }) => {
    const play = page.getByRole('button', { name: 'Play' });
    // The latency input precedes Play in the tab order (the progression switch is disabled for
    // a one-part score), so one Tab moves the keyboard focus onto Play.
    await page.getByLabel('Latency adjustment (ms)').focus();
    await page.keyboard.press('Tab');
    await expect(play).toBeFocused();
    await expect(play).not.toHaveCSS('outline-style', 'none');
  });
});

test('no horizontal scrolling at 360px with a part selected', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
  const { scrollWidth, innerWidth } = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { scrollWidth: number } };
      innerWidth: number;
    };
    return { scrollWidth: g.document.documentElement.scrollWidth, innerWidth: g.innerWidth };
  });
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});

// ---- Further acceptance checks (test-writer) ----

const AMBER = 'rgb(245, 184, 65)';
const MISS = 'rgb(224, 102, 58)';
const TEXT = 'rgb(232, 234, 242)';
const SURFACE = 'rgb(23, 27, 46)';
const TEXT_MUTED = 'rgb(154, 163, 191)';

const loadFourA4 = async (page: import('@playwright/test').Page) => {
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
};

test('tokens.css: the custom properties on :root and color-scheme dark', async ({ page }) => {
  const expected: Record<string, string> = {
    '--bg': '#0f1220',
    '--surface': '#171b2e',
    '--raised': '#20263d',
    '--border': '#262c47',
    '--border-strong': '#3a4266',
    '--text': '#e8eaf2',
    '--text-muted': '#9aa3bf',
    '--accent': '#f5b841',
    '--on-accent': '#1a1405',
    '--accent-tint': '#2a2210',
    '--pitch': '#5cc8ff',
    '--pitch-tint': '#13283a',
    '--pitch-text': '#8fd6ff',
    '--miss': '#e0663a',
  };
  const names = [...Object.keys(expected), '--font-body', '--font-heading'];
  const actual = await page.evaluate(`(() => {
    const cs = getComputedStyle(document.documentElement);
    return { scheme: cs.colorScheme, values: Object.fromEntries(
      ${JSON.stringify(names)}.map((n) => [n, cs.getPropertyValue(n).trim().toLowerCase()])) };
  })()`);
  const { scheme, values } = actual as { scheme: string; values: Record<string, string> };
  expect(scheme).toBe('dark');
  for (const [name, value] of Object.entries(expected)) expect(values[name], name).toBe(value);
  expect(values['--font-body']).toMatch(/^inter,.*sans-serif$/);
  expect(values['--font-heading']).toMatch(/^["']space grotesk["'],.*sans-serif$/);
});

test('no web-font request and no Google Fonts link in index.html', async ({ page, request }) => {
  const html = await (await request.get('/')).text();
  expect(html).not.toContain('fonts.googleapis.com');
  const fontRequests: string[] = [];
  page.on('request', (r) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(r.url()) || r.resourceType() === 'font') {
      fontRequests.push(r.url());
    }
  });
  await page.reload();
  await loadFourA4(page);
  expect(fontRequests).toEqual([]);
});

test('the practice grid: two columns at 1280px, one column below 720px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await loadFourA4(page);
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  let main = await box('.practice__main');
  let side = await box('.practice__side');
  let transport = await box('.transport');
  expect(side.x).toBeGreaterThanOrEqual(main.x + main.width - 1); // side is to the right
  expect(Math.abs(side.y - main.y)).toBeLessThan(2); // same row
  expect(transport.y).toBeGreaterThanOrEqual(
    Math.max(main.y + main.height, side.y + side.height) - 1,
  );
  expect(transport.x).toBeLessThanOrEqual(main.x + 1);
  expect(transport.x + transport.width).toBeGreaterThanOrEqual(side.x + side.width - 1);

  await page.setViewportSize({ width: 700, height: 900 });
  main = await box('.practice__main');
  side = await box('.practice__side');
  transport = await box('.transport');
  expect(side.y).toBeGreaterThanOrEqual(main.y + main.height - 1); // stacked
  expect(Math.abs(side.x - main.x)).toBeLessThan(2);
  expect(transport.y).toBeGreaterThanOrEqual(side.y + side.height - 1);
});

test('interactive targets are at least 44px tall', async ({ page }) => {
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/satb-two-staves.musicxml');
  const firstPart = page.locator('.part-card input:not([disabled])').first();
  await firstPart.check({ timeout: 5000 });
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
  const selector = [
    'button',
    '.part-card',
    '.voice-pills label',
    'label.switch',
    'input[type="range"]',
    'input[type="number"]',
    'input[type="text"]',
  ].join(', ');
  const targets = page.locator(selector);
  const count = await targets.count();
  expect(count).toBeGreaterThan(8);
  const short: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = targets.nth(i);
    if (!(await t.isVisible())) continue;
    const b = (await t.boundingBox())!;
    if (b.height < 44) {
      short.push(
        `${(await t.evaluate((e) => (e as { outerHTML: string }).outerHTML)).slice(0, 80)} → ${b.height}px`,
      );
    }
  }
  expect(short).toEqual([]);
});

test('the checked part card has an amber border and the accent-tint background', async ({
  page,
}) => {
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/satb-two-staves.musicxml');
  const radios = page.locator('.part-card input:not([disabled])');
  await expect(radios.nth(1)).toBeVisible({ timeout: 5000 });
  await radios.nth(1).check();
  const checked = page.locator('.part-card').filter({ has: page.locator('input:checked') });
  await expect(checked).toHaveCount(1);
  await expect(checked).toHaveCSS('border-top-color', AMBER);
  await expect(checked).toHaveCSS('background-color', 'rgb(42, 34, 16)');
  await expect(radios.nth(1)).toHaveCSS('accent-color', AMBER);
  await expect(radios.nth(1)).toBeVisible();
  const unchecked = page.locator('.part-card').filter({ has: page.locator('input:not(:checked)') });
  await expect(unchecked.first()).not.toHaveCSS('border-top-color', AMBER);
});

test('an open card shows a focus ring when its input has keyboard focus', async ({ page }) => {
  const card = page.locator('.open-card').first();
  await expect(card).toHaveCSS('outline-style', 'none');
  const input = page.getByLabel('Open score');
  for (
    let i = 0;
    i < 6 &&
    !(await input.evaluate(
      (e) => e === (e as { ownerDocument: { activeElement: unknown } }).ownerDocument.activeElement,
    ));
    i++
  ) {
    await page.keyboard.press('Tab');
  }
  await expect(input).toBeFocused();
  await expect(card).not.toHaveCSS('outline-style', 'none');
});

test('an alert has a miss-orange left border and --text on --surface', async ({ page }) => {
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/not-a-score.txt');
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible({ timeout: 5000 });
  await expect(alert).toHaveCSS('border-left-color', MISS);
  await expect(alert).toHaveCSS('color', TEXT);
  await expect(alert).toHaveCSS('background-color', SURFACE);
});

test('form-control borders use --text-muted', async ({ page }) => {
  await loadFourA4(page);
  await expect(page.getByLabel('Latency adjustment (ms)')).toHaveCSS(
    'border-top-color',
    TEXT_MUTED,
  );
  await expect(page.getByLabel('From bar')).toHaveCSS('border-top-color', TEXT_MUTED);
});

test('the scan bar animates, but not under prefers-reduced-motion', async ({ page }) => {
  await page.route('http://omr.invalid/convert', () => {
    // Never answer: the scan stays in progress.
  });
  const animation = () =>
    page.locator('.indeterminate').evaluate(
      (e) =>
        (
          globalThis as unknown as {
            getComputedStyle(el: unknown, pseudo: string): { animationName: string };
          }
        ).getComputedStyle(e, '::before').animationName,
    );
  await page.getByLabel('Scan sheet music').setInputFiles('e2e/fixtures/tiny-page.png');
  await expect(page.locator('.banner--info')).toBeVisible();
  expect(await animation()).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await animation()).toBe('none');
});

/** In-page check: every visible text element has at least 4.5:1 contrast against its composited
 * background. Returns the failures. */
const LOW_CONTRAST = `(() => {
  const parse = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const over = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  const background = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c.a > 0) layers.push(c);
      if (c.a >= 1) break;
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (const l of layers.reverse()) bg = over(l, bg);
    return bg;
  };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const failures = [];
  for (const el of document.body.querySelectorAll('*')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    if (el.closest('[disabled], :disabled, .part-card:has(input:disabled), .open-card:has(input:disabled)')) continue;
    const bg = background(el);
    const fg = over(parse(cs.color), bg);
    const value = ratio(fg, bg);
    if (value < 4.5) failures.push(el.tagName + ' "' + el.textContent.trim().slice(0, 40) + '" ' + value.toFixed(2) + ':1 (' + cs.color + ' on ' + JSON.stringify(bg) + ')');
  }
  return failures;
})()`;

test.describe('text contrast is at least 4.5:1', () => {
  test('before loading, after loading, with an alert', async ({ page }) => {
    expect(await page.evaluate(LOW_CONTRAST)).toEqual([]);
    await loadFourA4(page);
    expect(await page.evaluate(LOW_CONTRAST)).toEqual([]);
    await page.getByLabel('To bar').fill('99');
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await page.evaluate(LOW_CONTRAST)).toEqual([]);
  });

  test('the live pills (on and off) in the scoring card', async ({ page }) => {
    await loadFourA4(page);
    await page.evaluate(`(() => {
      const card = document.querySelector('.scoring-card');
      for (const [cls, text] of [['pill pill--on', 'On pitch'], ['pill pill--off', 'Off pitch']]) {
        const p = document.createElement('p');
        p.className = cls;
        p.textContent = text;
        card.appendChild(p);
      }
    })()`);
    expect(await page.evaluate(LOW_CONTRAST)).toEqual([]);
  });

  test('the scanning banner', async ({ page }) => {
    await page.route('http://omr.invalid/convert', () => {});
    await page.getByLabel('Scan sheet music').setInputFiles('e2e/fixtures/tiny-page.png');
    await expect(page.getByRole('status')).toBeVisible();
    expect(await page.evaluate(LOW_CONTRAST)).toEqual([]);
  });
});

/** getUserMedia returns a steady 440 Hz oscillator stream (as in pitch.spec.ts). */
function micPlays440() {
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

test('mic on: the big note is about 64px in the --pitch colour, text contrast holds', async ({
  page,
}) => {
  await page.addInitScript(micPlays440);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  const note = page.locator('.pitch-card__note');
  await expect(note).toHaveText('A4', { timeout: 5000 });
  await expect(note).toHaveCSS('color', 'rgb(92, 200, 255)');
  const size = parseFloat(
    await note.evaluate(
      (e) =>
        (
          globalThis as unknown as { getComputedStyle(el: unknown): { fontSize: string } }
        ).getComputedStyle(e).fontSize,
    ),
  );
  expect(size).toBeGreaterThanOrEqual(56);
  expect(size).toBeLessThanOrEqual(72);
  await expect(page.locator('.pill.pill--on')).toBeVisible();
  expect(await page.evaluate(LOW_CONTRAST)).toEqual([]);
});
