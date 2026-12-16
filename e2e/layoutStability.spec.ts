import { expect, test, type Page } from '@playwright/test';

// VC-025: nothing on the page moves when status, feedback or warnings appear, disappear or
// change length. Every scenario runs at 1280×900 and 360×800. A box is the element's
// page-relative box; "unchanged" means x, y, width and height are equal within 0.5px.

/* In-page helpers, installed before the app. Plain JS in a string because the e2e tsconfig has
 * no DOM types.
 * - A fake getUserMedia: an oscillator → GainNode → MediaStreamDestination stream whose
 *   frequency and level can be set at any time. In 'hold' mode the request stays pending until
 *   the test grants or denies it; in 'deny' mode it fails with NotAllowedError.
 * - snapshot(selectors): page-relative boxes.
 * - record(selectors, stateSelector, silenceOn): a box snapshot after every DOM change, with the
 *   text of `stateSelector` and the dateTime of every Recent scans entry; the mic is silenced
 *   once when that text first contains `silenceOn`.
 * - If window.__layoutRecordOnLoad holds record()'s arguments (set by a later init script),
 *   recording starts on DOMContentLoaded. */
const IN_PAGE = `(() => {
  let mode = 'grant';
  let pending = null;
  let osc = null;
  let gain = null;
  const settings = { freq: 440, level: 1 };
  const makeStream = () => {
    const ctx = new AudioContext();
    void ctx.resume();
    osc = ctx.createOscillator();
    gain = ctx.createGain();
    osc.frequency.value = settings.freq;
    gain.gain.value = settings.level;
    const destination = ctx.createMediaStreamDestination();
    osc.connect(gain);
    gain.connect(destination);
    osc.start();
    return destination.stream;
  };
  const denied = () => new DOMException('denied', 'NotAllowedError');
  navigator.mediaDevices.getUserMedia = () => {
    if (mode === 'deny') return Promise.reject(denied());
    if (mode === 'hold') return new Promise((resolve, reject) => { pending = { resolve, reject }; });
    return Promise.resolve(makeStream());
  };
  const box = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
  };
  const snapshot = (selectors) => Object.fromEntries(selectors.map((s) => [s, box(s)]));
  const mic = (freq, level) => {
    settings.freq = freq;
    settings.level = level;
    if (osc) {
      osc.frequency.value = freq;
      gain.gain.value = level;
    }
  };
  let observer = null;
  let samples = [];
  window.__layout = {
    setMode: (m) => { mode = m; },
    grant: () => { const p = pending; pending = null; p.resolve(makeStream()); },
    deny: () => { const p = pending; pending = null; p.reject(denied()); },
    hasPending: () => pending !== null,
    mic,
    snapshot,
    record: (selectors, stateSelector, silenceOn) => {
      samples = [];
      let silenced = false;
      const sample = () => {
        const state = document.querySelector(stateSelector)?.textContent ?? '';
        if (silenceOn && !silenced && state.includes(silenceOn)) {
          silenced = true;
          mic(settings.freq, 0);
        }
        const times = [...document.querySelectorAll('.recent-grid time')].map((t) => t.dateTime);
        samples.push({ state, times, boxes: snapshot(selectors) });
      };
      sample();
      observer = new MutationObserver(sample);
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    },
    stop: () => { observer?.disconnect(); observer = null; return samples; },
  };
  document.addEventListener('DOMContentLoaded', () => {
    const args = window.__layoutRecordOnLoad;
    if (args) window.__layout.record(...args);
  });
})()`;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
type Snapshot = Record<string, Box | null>;
interface Sample {
  state: string;
  /** dateTime of every Recent scans entry, in list order. */
  times: string[];
  boxes: Snapshot;
}

const call = <T>(page: Page, expression: string) =>
  page.evaluate<T>(`window.__layout.${expression}`);
const snapshot = (page: Page, selectors: string[]) =>
  call<Snapshot>(page, `snapshot(${JSON.stringify(selectors)})`);
const setMic = (page: Page, frequency: number, level: number) =>
  call<void>(page, `mic(${frequency}, ${level})`);

/** Each box in `actual` equals the one in `expected` within 0.5px. */
function expectUnchanged(actual: Snapshot, expected: Snapshot, label = '') {
  for (const [selector, box] of Object.entries(expected)) {
    const now = actual[selector];
    expect(box, `${selector} exists ${label}`).not.toBeNull();
    expect(now, `${selector} exists ${label}`).not.toBeNull();
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(
        Math.abs(now![key] - box![key]),
        `${selector} ${key} ${label}: ${now![key]} vs ${box![key]}`,
      ).toBeLessThanOrEqual(0.5);
    }
  }
}

const startRecording = (page: Page, selectors: string[], stateSelector: string, silenceOn = '') =>
  call<void>(
    page,
    `record(${JSON.stringify(selectors)}, ${JSON.stringify(stateSelector)}, ${JSON.stringify(silenceOn)})`,
  );
const stopRecording = (page: Page) => call<Sample[]>(page, 'stop()');

/** Every recorded sample has the boxes of the first one. */
function expectAllUnchanged(samples: Sample[]) {
  expect(samples.length).toBeGreaterThan(1);
  for (const s of samples) expectUnchanged(s.boxes, samples[0].boxes, `in "${s.state}"`);
}

/** Replaces the text of `selector` in the page (to try the longest realistic text). */
const putText = (page: Page, selector: string, text: string) =>
  page.evaluate(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.textContent = ${JSON.stringify(text)}; })()`,
  );

/** True when the element's content is clipped or clamped (it needs more room than it has). */
const overflows = (page: Page, selector: string) =>
  page.evaluate<boolean>(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el.scrollHeight > el.clientHeight + 0.5 || el.scrollWidth > el.clientWidth + 0.5; })()`,
  );

const loadScore = async (page: Page, fixture = 'e2e/fixtures/four-a4.musicxml', part?: RegExp) => {
  await page.getByLabel('Open score').setInputFiles(fixture);
  if (part) await page.getByRole('radio', { name: part }).check({ timeout: 5000 });
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
};

const turnMicOn = async (page: Page) => {
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await expect(page.getByRole('region', { name: 'Pitch' })).toBeVisible({ timeout: 3000 });
};

// VC-033: the score picker's status slot, Recent scans and notices.

// Only Node global used here; declared locally so the project needs no @types/node.
declare const Buffer: { from(bytes: number[]): unknown };

const OMR = 'http://omr.invalid/convert';
const CORS = { 'Access-Control-Allow-Origin': '*' };
const PNG = 'e2e/fixtures/tiny-page.png';
const MXL = 'e2e/fixtures/two-parts.mxl';
const HINT = 'Convert your PDF or photo to .mxl with Audiveris or MuseScore and open it above.';

/**
 * Answers the OMR service with two-parts.mxl, or with `status` and `{ error }`. A held route
 * answers only after `release()`; from then on it answers at once.
 */
async function routeOmr(page: Page, { status = 200, error = '', held = false } = {}) {
  let release = () => {};
  const gate = held ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
  await page.route(OMR, async (route) => {
    await gate;
    // A cancelled request can no longer be answered.
    await (
      status === 200
        ? route.fulfill({ status, headers: CORS, path: MXL })
        : route.fulfill({ status, headers: CORS, json: error ? { error } : {} })
    ).catch(() => {});
  });
  return { release: () => release() };
}

/** Starts the recorder from the init script on DOMContentLoaded of the next load. */
const recordOnNextLoad = (page: Page, selectors: string[], stateSelector: string) =>
  page.addInitScript({
    content: `window.__layoutRecordOnLoad = ${JSON.stringify([selectors, stateSelector, ''])};`,
  });

/** Scans tiny-page.png with the service answering two-parts.mxl, then reloads. */
async function scanOnceAndReload(page: Page) {
  await routeOmr(page);
  await page.getByLabel('Scan sheet music').setInputFiles(PNG);
  await expect(page.getByRole('button', { name: 'Open tiny-page' })).toBeVisible({
    timeout: 5000,
  });
  await page.reload();
}

/** True when the Recent scans section is the last element child of `.score-picker`. */
const recentIsLast = (page: Page) =>
  page.evaluate<boolean>(
    `(() => { const section = document.querySelector('.recent-grid').parentElement; return section.parentElement.matches('.score-picker') && section.parentElement.lastElementChild === section; })()`,
  );

/** Every ScoreParseError message in src/score/ (the unknown step with a one-letter step). */
const PARSE_ERRORS = [
  'The score has an unknown note step "H".',
  'The score has a note without an octave.',
  'This file is not a valid MusicXML file.',
  'Cannot open this score: timewise MusicXML is not supported.',
  'Cannot open this file: it is not a MusicXML score.',
  'This score contains no parts.',
  'This file is not a valid .mxl file.',
  'This .mxl file contains no MusicXML score.',
];
/** The MESSAGES texts of omr-service/server.mjs. */
const SERVICE_MESSAGES = [
  'Only PDF, PNG and JPEG files can be scanned.',
  'This file is too large to scan.',
  'No music was recognised in this file.',
  'Scanning took too long.',
  'The scanning engine is not installed.',
  'The scanner is busy. Try again in a minute.',
  'Scanning failed.',
  'Not found.',
];
const FIXED_ERRORS = [
  ...PARSE_ERRORS,
  ...PARSE_ERRORS.map((m) => `${m} ${HINT}`),
  'This file could not be opened.',
  `This file could not be scanned. ${HINT}`,
  `The scanning service could not be reached. ${HINT}`,
  `Scanning failed (HTTP 503). ${HINT}`,
  ...SERVICE_MESSAGES.map((m) => `${m} ${HINT}`),
];

const slotSelectors = ['.open-cards', '.score-picker__status'];

const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 360, height: 800 },
];

for (const viewport of VIEWPORTS) {
  test.describe(`at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript({ content: IN_PAGE });
      await page.goto('/');
    });

    test('pitch card: silent, 440 Hz and silent again keep every box', async ({ page }) => {
      await setMic(page, 440, 0);
      await turnMicOn(page);
      await loadScore(page);
      const selectors = ['.pitch-card', '.pitch-lane', '.transport'];
      const card = page.locator('.pitch-card');
      await expect(card).toContainText('No pitch detected');
      const silent = await snapshot(page, selectors);
      await setMic(page, 440, 1);
      await expect(card.locator('.pitch-card__note')).toHaveText('A4', { timeout: 3000 });
      await expect(card.locator('.pitch-card__cents')).toContainText('cents');
      await expect(card.locator('.pitch-card__hz')).toContainText('Hz');
      expectUnchanged(await snapshot(page, selectors), silent, 'with A4');

      await setMic(page, 440, 0);
      await expect(card).toContainText('No pitch detected', { timeout: 3000 });
      expectUnchanged(await snapshot(page, selectors), silent, 'silent again');
    });

    test('pitch card: the widest readout lines fit without changing the card', async ({ page }) => {
      await turnMicOn(page);
      await loadScore(page);
      const card = page.locator('.pitch-card');
      await expect(card.locator('.pitch-card__note')).toHaveText('A4', { timeout: 3000 });
      // A steady tone: the text is only re-rendered when it changes, so the text put in below
      // stays while it is measured.
      const before = await snapshot(page, ['.pitch-card']);
      await page.evaluate(
        `(() => { const s = document.querySelector('.pitch-card__cents'); const h = document.querySelector('.pitch-card__hz'); s.textContent = 'A4 +49 cents'; h.textContent = '1046.5 Hz'; })()`,
      );
      expectUnchanged(await snapshot(page, ['.pitch-card']), before, 'with the widest text');
      const fits = await page.evaluate<boolean>(
        `(() => { const card = document.querySelector('.pitch-card').getBoundingClientRect(); return ['.pitch-card__cents', '.pitch-card__hz'].every((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.left >= card.left && r.right <= card.right && r.height < 40; }); })()`,
      );
      expect(fits).toBe(true);
    });

    test('placeholder → Pitch card → placeholder keeps the lane, side and transport', async ({
      page,
    }) => {
      await setMic(page, 440, 0);
      await loadScore(page);
      const selectors = ['.pitch-lane', '.practice__side', '.transport'];
      await expect(page.locator('.placeholder')).toBeVisible();
      const off = await snapshot(page, selectors);
      await turnMicOn(page);
      expectUnchanged(await snapshot(page, selectors), off, 'mic on');
      await page.getByRole('button', { name: 'Turn off microphone' }).click();
      await expect(page.locator('.placeholder')).toBeVisible();
      expectUnchanged(await snapshot(page, selectors), off, 'mic off again');
    });

    const runSelectors = ['.scoring-card', '.practice__side', '.transport'];

    test('scoring card: a 440 Hz run, silenced mid-run, keeps every box', async ({ page }) => {
      await setMic(page, 440, 1);
      await turnMicOn(page);
      await loadScore(page);
      const scoring = page.getByRole('region', { name: 'Scoring' });
      await expect(scoring).toContainText('Play with the microphone on to be scored.');
      // The pill is cleared between notes, so "On pitch" and "Last note: Hit" show together
      // during the second note; the mic is silenced once that note has been judged.
      await startRecording(page, runSelectors, '.scoring-card', 'Hits: 2 of 2');
      await page.getByRole('button', { name: 'Play' }).click();
      await expect(scoring).toContainText(/Run complete: \d of 4 notes hit/, { timeout: 5000 });
      const samples = await stopRecording(page);
      const states = samples.map((s) => s.state);
      expect(states.some((s) => s.includes('Play with the microphone on'))).toBe(true);
      expect(states.some((s) => s.includes('Hits: 0 of 0') && !s.includes('Last note'))).toBe(true);
      expect(states.some((s) => s.includes('On pitch') && s.includes('Last note: Hit'))).toBe(true);
      // After silencing: misses with no pill.
      expect(states.some((s) => s.includes('Last note: Miss') && !s.includes('pitch'))).toBe(true);
      expectAllUnchanged(samples);
    });

    test('scoring card: a 466.16 Hz run (Off pitch, Miss, 0 of 4) keeps every box', async ({
      page,
    }) => {
      await setMic(page, 466.16, 1);
      await turnMicOn(page);
      await loadScore(page);
      const scoring = page.getByRole('region', { name: 'Scoring' });
      await expect(scoring).toContainText('Play with the microphone on to be scored.');
      await startRecording(page, runSelectors, '.scoring-card');
      await page.getByRole('button', { name: 'Play' }).click();
      await expect(scoring).toContainText('Run complete: 0 of 4 notes hit (0%)', {
        timeout: 5000,
      });
      const samples = await stopRecording(page);
      const states = samples.map((s) => s.state);
      expect(states.some((s) => s.includes('Hits: 0 of 0') && !s.includes('Last note'))).toBe(true);
      expect(states.some((s) => s.includes('Off pitch') && s.includes('Last note: Miss'))).toBe(
        true,
      );
      expectAllUnchanged(samples);
    });

    test('scoring card: the longest summaries fit the run line', async ({ page }) => {
      await setMic(page, 440, 1);
      await turnMicOn(page);
      await loadScore(page);
      const scoring = page.getByRole('region', { name: 'Scoring' });
      await page.getByRole('button', { name: 'Play' }).click();
      await expect(scoring).toContainText('Run complete: 4 of 4 notes hit (100%)', {
        timeout: 5000,
      });
      const before = await snapshot(page, ['.scoring-card']);
      for (const text of [
        'Run complete: 100 of 100 notes hit (100%)',
        'No notes scored. Was the microphone on?',
      ]) {
        await putText(page, '.scoring-card [aria-live] p', text);
        expectUnchanged(await snapshot(page, ['.scoring-card']), before, text);
      }
    });

    test('latency calibration: idle, measuring, Cancel and a too-few run keep every box', async ({
      page,
    }) => {
      test.setTimeout(40000);
      await setMic(page, 440, 0);
      await turnMicOn(page);
      await loadScore(page);
      const status = page.locator('.calibration__status');
      await expect(status).toHaveText('Wear headphones. Sing "ta" on each click.');
      // The button keeps one width across its two labels.
      const selectors = [...runSelectors, '.calibration__button'];
      await startRecording(page, selectors, '.calibration');
      await page.getByRole('button', { name: 'Measure latency' }).click();
      await expect(status).toHaveText('Listen…');
      await expect(status).toHaveText(/ of 8$/, { timeout: 5000 });
      await page.getByRole('button', { name: 'Cancel measuring' }).click();
      await expect(status).toHaveText('Wear headphones. Sing "ta" on each click.');
      await page.getByRole('button', { name: 'Measure latency' }).click();
      await expect(status).toHaveText('Too few clicks heard. Try again.', { timeout: 15000 });
      const samples = await stopRecording(page);
      const states = samples.map((s) => s.state);
      expect(states.some((s) => s.includes('Listen…'))).toBe(true);
      expect(states.some((s) => s.includes('Cancel measuring') && s.includes(' of 8'))).toBe(true);
      expect(states.some((s) => s.includes('Measure latencyWear headphones'))).toBe(true);
      expect(states.at(-1)).toContain('Too few clicks heard. Try again.');
      expectAllUnchanged(samples);

      // The longest status texts fit the reserved slot.
      const before = await snapshot(page, selectors);
      for (const text of [
        'Measured -1000 ms. Adjustment set to -200 ms.',
        'Wear headphones. Sing "ta" on each click.',
        'Sing "ta" on each click: 8 of 8',
        'Timing was uneven. Try again.',
        'Turn the mic on to measure.',
      ]) {
        await putText(page, '.calibration__status', text);
        expect(await overflows(page, '.calibration__status'), text).toBe(false);
        expectUnchanged(await snapshot(page, selectors), before, text);
      }
    });

    test('progression card: the last-run line appears without moving anything', async ({
      page,
    }) => {
      await setMic(page, 1000, 1); // far from every tenor note: a completed run at 0%
      await turnMicOn(page);
      await loadScore(page, 'src/score/fixtures/two-parts.musicxml', /^Tenor/);
      await page.getByLabel('From bar').fill('1');
      await page.getByLabel('To bar').fill('1');
      await page.getByRole('checkbox', { name: 'Progressive accompaniment' }).check();
      const progression = page.getByRole('region', { name: 'Progression' });
      await expect(progression).toContainText('Stage 1 of 5');
      await expect(progression).not.toContainText('Last run');
      const selectors = ['.progression-card', '.practice__side', '.transport'];
      const before = await snapshot(page, selectors);
      await page.getByRole('button', { name: 'Play' }).click();
      await expect(progression).toContainText('Last run: 0% (need 80%)', { timeout: 10000 });
      expectUnchanged(await snapshot(page, selectors), before, 'after the run');

      // The longest stage and next-step texts fit the reserved lines.
      await putText(
        page,
        '.progression-card__stage',
        'Stage 5 of 5: accompaniment 100%, your part muted',
      );
      await putText(
        page,
        '.progression-card__next',
        'Hit at least 80% of your notes in a complete run to raise the accompaniment to 100%.',
      );
      expectUnchanged(await snapshot(page, selectors), before, 'with the longest texts');
    });

    const transportSelectors = [
      '.transport',
      '.transport__first-note',
      '.transport__tempo',
      '.transport__bars',
      '.mix-grid',
    ];

    test('transport: looping one bar and stopping keeps every block', async ({ page }) => {
      await loadScore(page);
      await page.getByLabel('From bar').fill('1');
      await page.getByLabel('To bar').fill('1');
      await page.getByRole('checkbox', { name: 'Loop' }).check();
      await startRecording(page, transportSelectors, '.transport__readouts');
      await page.getByRole('button', { name: 'Play' }).click();
      await expect(page.getByText('Loop 2', { exact: true })).toBeVisible({ timeout: 5000 });
      await page.getByRole('button', { name: 'Stop' }).click();
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
      const samples = await stopRecording(page);
      const states = samples.map((s) => s.state);
      expect(states).toContain('Bar 1Loop 1');
      expect(states).toContain('Bar 1Loop 2');
      expect(states.at(-1)).toBe('');
      expectAllUnchanged(samples);
      // The widest realistic readouts stay inside the reservation.
      const before = await snapshot(page, transportSelectors);
      await page.evaluate(
        `(() => { const r = document.querySelector('.transport__readouts'); r.innerHTML = '<p>Bar 12</p><p>Loop 10</p>'; })()`,
      );
      expect(await overflows(page, '.transport__readouts')).toBe(false);
      expectUnchanged(await snapshot(page, transportSelectors), before, 'with Bar 12 Loop 10');
    });

    test('transport: the range error comes and goes without moving the mix', async ({ page }) => {
      await loadScore(page);
      const selectors = ['.transport', '.mix-grid'];
      const before = await snapshot(page, selectors);
      await page.getByLabel('To bar').fill('99');
      await expect(page.locator('.transport').getByRole('alert')).toBeVisible();
      expectUnchanged(await snapshot(page, selectors), before, 'with the error');
      await putText(
        page,
        '.transport__bars-message .alert',
        'Bar 999 does not come after bar 999.',
      );
      expectUnchanged(await snapshot(page, selectors), before, 'with the longest error');
      expect(await overflows(page, '.transport__bars-message')).toBe(false);
      await page.getByLabel('To bar').fill('');
      await expect(page.locator('.transport').getByRole('alert')).toHaveCount(0);
      expectUnchanged(await snapshot(page, selectors), before, 'after clearing');
    });

    // With a part selected, so the practice area is already shown (its appearing is a user
    // action) and only the header's own changes are measured.
    const headerSelectors = ['.app-header', '.app-main'];

    test('header: idle → requesting → on → off keeps the header and main', async ({ page }) => {
      await call(page, "setMode('hold')");
      await setMic(page, 440, 0);
      await loadScore(page);
      const idle = await snapshot(page, headerSelectors);
      await page.getByRole('button', { name: 'Turn on microphone' }).click();
      await expect(page.getByRole('button', { name: 'Waiting for permission…' })).toBeVisible();
      expect(await call<boolean>(page, 'hasPending()')).toBe(true);
      expectUnchanged(await snapshot(page, headerSelectors), idle, 'requesting');
      await call(page, 'grant()');
      await expect(page.getByText('Microphone on', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Turn off microphone' })).toBeVisible();
      expectUnchanged(await snapshot(page, headerSelectors), idle, 'on');
      await page.getByRole('button', { name: 'Turn off microphone' }).click();
      await expect(page.getByRole('button', { name: 'Turn on microphone' })).toBeVisible();
      expectUnchanged(await snapshot(page, headerSelectors), idle, 'off');
    });

    test('header: idle → denied → Try again → denied keeps the header and main', async ({
      page,
    }) => {
      await call(page, "setMode('deny')");
      await loadScore(page);
      const idle = await snapshot(page, headerSelectors);
      await page.getByRole('button', { name: 'Turn on microphone' }).click();
      await expect(page.getByRole('alert')).toContainText('Microphone access was blocked.');
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
      expectUnchanged(await snapshot(page, headerSelectors), idle, 'denied');
      await call(page, "setMode('hold')");
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByRole('button', { name: 'Waiting for permission…' })).toBeVisible();
      expectUnchanged(await snapshot(page, headerSelectors), idle, 'requesting again');
      await call(page, 'deny()');
      await expect(page.getByRole('alert')).toContainText('Microphone access was blocked.');
      expectUnchanged(await snapshot(page, headerSelectors), idle, 'denied again');
    });

    test('header: every fixed alert fits the message row; a long error is clamped', async ({
      page,
    }) => {
      await call(page, "setMode('deny')");
      await loadScore(page);
      const idle = await snapshot(page, headerSelectors);
      await page.getByRole('button', { name: 'Turn on microphone' }).click();
      const alert = page.getByRole('alert');
      await expect(alert).toBeVisible();
      for (const text of [
        "Microphone access was blocked. Allow it in your browser's site settings, then try again.",
        'No microphone found. Connect one and try again.',
        'The microphone is in use by another app. Close it and try again.',
        'The microphone was disconnected.',
        "This browser can't use the microphone here. Use a recent Chrome, Edge, Firefox or Safari over https.",
      ]) {
        await putText(page, '.mic__alert', text);
        expect(await overflows(page, '.mic__alert'), text).toBe(false);
        expectUnchanged(await snapshot(page, headerSelectors), idle, text);
      }
      const long = `Could not turn on the microphone: ${'a very long browser message '.repeat(12)}`;
      await putText(page, '.mic__alert', long);
      expectUnchanged(await snapshot(page, headerSelectors), idle, 'long error');
      await expect(alert).toHaveText(long);
    });

    test('status slot: idle → scanning → 422 alert, and idle → scanning → Cancel', async ({
      page,
    }) => {
      const omr = await routeOmr(page, {
        status: 422,
        error: 'No music was recognised in this file.',
        held: true,
      });
      await startRecording(page, slotSelectors, '.score-picker__status');
      await page.getByLabel('Scan sheet music').setInputFiles(PNG);
      await expect(page.getByRole('status')).toHaveText('Scanning… this can take a minute.');
      omr.release();
      const alert = page.getByRole('alert');
      await expect(alert).toContainText('No music was recognised in this file.', {
        timeout: 5000,
      });
      await expect(alert).toContainText(HINT);
      let samples = await stopRecording(page);
      expect(samples.some((s) => s.state.includes('Scanning…'))).toBe(true);
      expectAllUnchanged(samples);

      await page.reload();
      await page.unroute(OMR);
      await routeOmr(page, { held: true });
      await startRecording(page, slotSelectors, '.score-picker__status');
      await page.getByLabel('Scan sheet music').setInputFiles(PNG);
      await expect(page.getByRole('status')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('status')).toHaveCount(0);
      samples = await stopRecording(page);
      expect(samples.some((s) => s.state.includes('Scanning…'))).toBe(true);
      expect(samples.at(-1)!.state).toBe('');
      expectAllUnchanged(samples);
    });

    test('status slot: a failed scan and a bad file keep the title, parts and practice', async ({
      page,
    }) => {
      const omr = await routeOmr(page, { status: 500, error: 'Scanning failed.', held: true });
      await loadScore(page);
      await startRecording(
        page,
        ['.score-title', '.part-grid', '.practice', '.transport'],
        '.score-picker__status',
      );
      await page.getByLabel('Scan sheet music').setInputFiles(PNG);
      await expect(page.getByRole('status')).toBeVisible();
      omr.release();
      await expect(page.getByRole('alert')).toContainText('Scanning failed.', { timeout: 5000 });
      await page.getByLabel('Open score').setInputFiles('e2e/fixtures/not-a-score.txt');
      await expect(page.getByRole('alert')).toContainText('not a valid MusicXML file');
      const samples = await stopRecording(page);
      expect(samples.some((s) => s.state.includes('Scanning…'))).toBe(true);
      expectAllUnchanged(samples);
    });

    test('status slot: every fixed error text fits; a long service message is clamped', async ({
      page,
    }) => {
      const before = await snapshot(page, ['.score-picker__status']);
      const long = 'x'.repeat(19) + ' '; // 20 characters
      const message = long.repeat(20).trimEnd() + '.'; // 400 characters
      expect(message).toHaveLength(400);
      await routeOmr(page, { status: 503, error: message });
      await page.getByLabel('Scan sheet music').setInputFiles(PNG);
      const alert = page.getByRole('alert');
      await expect(alert).toContainText(message, { timeout: 5000 });
      expectUnchanged(await snapshot(page, ['.score-picker__status']), before, 'long message');
      for (const text of FIXED_ERRORS) {
        await putText(page, '.score-picker__alert', text);
        expect(await overflows(page, '.score-picker__alert'), text).toBe(false);
        expectUnchanged(await snapshot(page, ['.score-picker__status']), before, text);
      }
    });

    test('status slot: the scanning banner fits', async ({ page }) => {
      const before = await snapshot(page, ['.score-picker__status']);
      await routeOmr(page, { held: true });
      await page.getByLabel('Scan sheet music').setInputFiles(PNG);
      await expect(page.getByRole('status')).toBeVisible();
      expect(await overflows(page, '.score-picker__status')).toBe(false);
      // The slot's overflow ignores the banner's padding, so check its content too.
      const bannerFits = await page.evaluate<boolean>(
        `(() => { const b = document.querySelector('.score-picker__status > .banner'); const bar = b.querySelector('.indeterminate').getBoundingClientRect(); return bar.bottom + parseFloat(getComputedStyle(b).paddingBottom) <= b.getBoundingClientRect().bottom + 0.5; })()`,
      );
      expect(bannerFits).toBe(true);
      expectUnchanged(await snapshot(page, ['.score-picker__status']), before, 'scanning');
      await page.getByRole('button', { name: 'Cancel' }).click();
    });

    test('Recent scans: appearing after first paint moves nothing and comes last', async ({
      page,
    }) => {
      await scanOnceAndReload(page);
      await recordOnNextLoad(page, slotSelectors, '.score-picker');
      await page.reload();
      await expect(page.getByRole('button', { name: 'Open tiny-page' })).toBeVisible();
      const samples = (await stopRecording(page)).filter((s) =>
        slotSelectors.every((selector) => s.boxes[selector]),
      );
      // The list came in after the cards and the slot were first shown.
      expect(samples[0].state).not.toContain('Recent scans');
      expect(samples.at(-1)!.state).toContain('Recent scans');
      expectAllUnchanged(samples);
      expect(await recentIsLast(page)).toBe(true);
    });

    const scoreSelectors = ['.score-title', '.part-grid'];

    test('first scan: the score shows with Recent scans, the notice and Download', async ({
      page,
    }) => {
      await routeOmr(page);
      await startRecording(page, scoreSelectors, '.score-picker');
      await page.getByLabel('Scan sheet music').setInputFiles(PNG);
      await expect(page.getByRole('button', { name: 'Open tiny-page' })).toBeVisible({
        timeout: 5000,
      });
      const shown = (await stopRecording(page)).filter((s) => s.boxes['.score-title']);
      expect(shown[0].state).toContain('Recent scans');
      expect(shown[0].state).toContain('Scanned score:');
      expect(shown[0].state).toContain('Download .mxl');
      for (const s of shown) expectUnchanged(s.boxes, shown[0].boxes, `in "${s.state}"`);
    });

    test('a second scan: the new entry is listed when the new score shows', async ({ page }) => {
      await routeOmr(page);
      await page.getByLabel('Scan sheet music').setInputFiles(PNG);
      await expect(page.getByRole('button', { name: 'Open tiny-page' })).toBeVisible({
        timeout: 5000,
      });
      // Picking a part shows when the new score replaces this one: the part line resets.
      await page.getByRole('radio', { name: /^Tenor/ }).check();
      await expect(page.getByText('Pick your part')).toHaveCount(0);
      const png = await (await page.request.get(`/${PNG}`)).body();
      await startRecording(page, scoreSelectors, '.score-picker');
      await page.getByLabel('Scan sheet music').setInputFiles({
        name: 'other-page.png',
        mimeType: 'image/png',
        buffer: Buffer.from([...png, 0]) as never,
      });
      await expect(page.getByRole('button', { name: 'Open other-page' })).toBeVisible({
        timeout: 5000,
      });
      const samples = await stopRecording(page);
      const first = samples.findIndex((s) => s.state.includes('Pick your part'));
      expect(first).toBeGreaterThan(0);
      expect(samples.slice(0, first).every((s) => !s.state.includes('other-page'))).toBe(true);
      expect(samples[first].state).toContain('other-page');
      for (const s of samples.slice(first)) {
        expectUnchanged(s.boxes, samples[first].boxes, `in "${s.state}"`);
      }
    });

    for (const how of ['reuse', 'Open'] as const) {
      test(`after a reload, ${how}: the title shows with the re-stamped list`, async ({ page }) => {
        await scanOnceAndReload(page);
        await expect(page.getByRole('button', { name: 'Open tiny-page' })).toBeVisible();
        await startRecording(page, scoreSelectors, '.score-picker');
        if (how === 'reuse') await page.getByLabel('Scan sheet music').setInputFiles(PNG);
        else await page.getByRole('button', { name: 'Open tiny-page' }).click();
        await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible({
          timeout: 5000,
        });
        const samples = await stopRecording(page);
        const before = samples[0].times;
        expect(before).toHaveLength(1);
        const shown = samples.filter((s) => s.boxes['.score-title']);
        expect(shown[0].times).toHaveLength(1);
        expect(shown[0].times).not.toEqual(before);
        const reuseNotice = shown[0].state.includes('Opened your saved scan of this file.');
        expect(reuseNotice).toBe(how === 'reuse');
        for (const s of shown) expectUnchanged(s.boxes, shown[0].boxes, `in "${s.state}"`);
      });
    }
  });
}
