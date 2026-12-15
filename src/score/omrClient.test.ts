import { afterEach, describe, expect, it, vi } from 'vitest';
import { OmrError, scanSheetMusic } from './omrClient.ts';

const png = () =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'Ave Verum.png', {
    type: 'image/png',
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('scanSheetMusic', () => {
  it('POSTs the file to <baseUrl>/convert and returns <stem>.mxl with the response bytes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal('fetch', fetchMock);
    const file = png();
    const result = await scanSheetMusic(file, 'http://omr.test/');
    const [url, init] = fetchMock.mock.lastCall!;
    expect(url).toBe('http://omr.test/convert');
    expect(init).toMatchObject({
      method: 'POST',
      body: file,
      headers: { 'Content-Type': 'image/png' },
    });
    expect(result.name).toBe('Ave Verum.mxl');
    expect([...new Uint8Array(await result.arrayBuffer())]).toEqual([1, 2, 3]);
  });

  it('throws OmrError with the JSON error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ error: 'No music.' }, { status: 422 })),
    );
    const promise = scanSheetMusic(png(), 'http://omr.test');
    await expect(promise).rejects.toBeInstanceOf(OmrError);
    await expect(promise).rejects.toThrow('No music.');
  });

  it('throws a generic message for a non-JSON failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad', { status: 502 })));
    await expect(scanSheetMusic(png(), 'http://omr.test')).rejects.toThrow(
      'Scanning failed (HTTP 502).',
    );
  });

  it('reports an unreachable service', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(scanSheetMusic(png(), 'http://omr.test')).rejects.toThrow(
      'The scanning service could not be reached.',
    );
  });

  it('rethrows an abort', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
    await expect(scanSheetMusic(png(), 'http://omr.test')).rejects.toBe(abort);
  });
});

describe('VC-015 AC: scanSheetMusic edge cases', () => {
  it.each([
    ['http://omr.test', 'http://omr.test/convert'],
    ['http://omr.test/', 'http://omr.test/convert'],
    ['http://omr.test///', 'http://omr.test/convert'],
    ['https://host.example/omr/', 'https://host.example/omr/convert'],
  ])('base URL %s → %s', async (base, expected) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1])));
    vi.stubGlobal('fetch', fetchMock);
    await scanSheetMusic(png(), base);
    expect(fetchMock.mock.lastCall![0]).toBe(expected);
  });

  it.each([
    ['score.pdf', 'score.mxl'],
    ['Choir.Part.1.jpeg', 'Choir.Part.1.mxl'],
    ['page', 'page.mxl'],
  ])('names the result after the original: %s → %s', async (name, expected) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array([1]))));
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], name, {
      type: 'application/pdf',
    });
    expect((await scanSheetMusic(file, 'http://omr.test')).name).toBe(expected);
  });

  it('sends a PDF with its own Content-Type and passes the abort signal through', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1])));
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['%PDF'], 'a.pdf', { type: 'application/pdf' });
    const controller = new AbortController();
    await scanSheetMusic(file, 'http://omr.test', controller.signal);
    const init = fetchMock.mock.lastCall![1] as RequestInit;
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/pdf');
    expect(init.signal).toBe(controller.signal);
  });

  it('an aborted request rejects with an AbortError, not an OmrError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) =>
            init.signal!.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            ),
          ),
      ),
    );
    const controller = new AbortController();
    const promise = scanSheetMusic(png(), 'http://omr.test', controller.signal);
    controller.abort();
    const error = await promise.catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(OmrError);
    expect((error as Error).name).toBe('AbortError');
  });

  it.each([
    ['JSON without an error field', Response.json({ message: 'x' }, { status: 500 }), 500],
    ['JSON with a non-string error', Response.json({ error: 42 }, { status: 503 }), 503],
    ['an empty body', new Response(null, { status: 504 }), 504],
    ['a 204', new Response(null, { status: 204 }), 204],
  ])('%s → generic "Scanning failed (HTTP n)."', async (_, response, status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    const promise = scanSheetMusic(png(), 'http://omr.test');
    await expect(promise).rejects.toBeInstanceOf(OmrError);
    await expect(promise).rejects.toThrow(`Scanning failed (HTTP ${status}).`);
  });

  it.each([
    ['413', 413, 'This file is too large to scan.'],
    ['415', 415, 'Only PDF, PNG and JPEG files can be scanned.'],
    ['503', 503, 'The scanner is busy. Try again in a minute.'],
    ['504', 504, 'Scanning took too long.'],
  ])('passes the service message through for a %s', async (_, status, message) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ error: message }, { status })),
    );
    await expect(scanSheetMusic(png(), 'http://omr.test')).rejects.toThrow(message);
  });

  it('a rejected fetch that is not an abort is an OmrError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    const promise = scanSheetMusic(png(), 'http://omr.test');
    await expect(promise).rejects.toBeInstanceOf(OmrError);
    await expect(promise).rejects.toThrow('The scanning service could not be reached.');
  });
});
