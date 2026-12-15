import { expect, test, type Page } from '@playwright/test';

// Init scripts run in the page before the app. Written against `globalThis` because the e2e
// tsconfig has no DOM types.

interface TrackLike {
  readyState: string;
}
interface StreamLike {
  getAudioTracks(): TrackLike[];
}
interface MediaDevicesLike {
  getUserMedia(constraints: unknown): Promise<StreamLike>;
}

/** Keeps the stream returned by getUserMedia on `window.__micStream`. */
function keepMicStream() {
  const g = globalThis as unknown as {
    __micStream?: StreamLike;
    navigator: { mediaDevices: MediaDevicesLike };
  };
  const devices = g.navigator.mediaDevices;
  const original = devices.getUserMedia.bind(devices);
  devices.getUserMedia = async (constraints) => {
    const stream = await original(constraints);
    g.__micStream = stream;
    return stream;
  };
}

function denyMic() {
  const g = globalThis as unknown as {
    __micCalls?: number;
    navigator: { mediaDevices: MediaDevicesLike };
    DOMException: new (message: string, name: string) => unknown;
  };
  g.__micCalls = 0;
  g.navigator.mediaDevices.getUserMedia = () => {
    g.__micCalls = (g.__micCalls ?? 0) + 1;
    return Promise.reject(new g.DOMException('denied', 'NotAllowedError'));
  };
}

const micCalls = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __micCalls?: number }).__micCalls);

function removeMediaDevices() {
  const g = globalThis as unknown as { Navigator: { prototype: object } };
  delete (g.Navigator.prototype as { mediaDevices?: unknown }).mediaDevices;
}

const trackStates = (page: Page) =>
  page.evaluate(() => {
    const g = globalThis as unknown as { __micStream?: StreamLike };
    return g.__micStream?.getAudioTracks().map((t) => t.readyState);
  });

test('allow: turning the mic on gives a live track, turning it off ends it', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['microphone']);
  await page.addInitScript(keepMicStream);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await expect(page.getByText('Microphone on')).toBeVisible();
  expect(await trackStates(page)).toEqual(['live']);
  await page.getByRole('button', { name: 'Turn off microphone' }).click();
  await expect(page.getByRole('button', { name: 'Turn on microphone' })).toBeVisible();
  expect(await trackStates(page)).toEqual(['ended']);
});

test('deny: shows the blocked alert and Try again', async ({ page }) => {
  await page.addInitScript(denyMic);
  await page.goto('/');
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    "Microphone access was blocked. Allow it in your browser's site settings, then try again.",
  );
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('unsupported: shows the unsupported alert and no Turn on button', async ({ page }) => {
  await page.addInitScript(removeMediaDevices);
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText(
    "This browser can't use the microphone here. Use a recent Chrome, Edge, Firefox or Safari over https.",
  );
  await expect(page.getByRole('button', { name: 'Turn on microphone' })).toHaveCount(0);
});

test('deny: Try again asks for the mic again', async ({ page }) => {
  await page.addInitScript(denyMic);
  await page.goto('/');
  expect(await micCalls(page)).toBe(0);
  await page.getByRole('button', { name: 'Turn on microphone' }).click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect.poll(() => micCalls(page)).toBe(2);
});

test('the headphones notice is shown before the mic is turned on', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByText(
      'Wear headphones: the app plays your part while you sing, and speakers would leak into the microphone.',
    ),
  ).toBeVisible();
});
