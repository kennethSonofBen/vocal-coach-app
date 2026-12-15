// @vitest-environment node
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createOmrServer } from '../server.mjs';

const converter = fileURLToPath(new URL('./fake-converter.mjs', import.meta.url));
const fixture = await readFile(new URL('./fixtures/two-parts.mxl', import.meta.url));
const fake = (mode) => `${process.execPath} ${converter} ${mode} {out} {in}`;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = Buffer.from('%PDF-1.4 fake');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

let tempRoot;
let originalTmp;
let server;

beforeAll(async () => {
  // Point os.tmpdir() at an empty dir so we can check the service leaves nothing behind.
  tempRoot = await mkdtemp(join(tmpdir(), 'omr-test-'));
  originalTmp = process.env.TMPDIR;
  process.env.TMPDIR = tempRoot;
});

afterAll(async () => {
  if (originalTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = originalTmp;
  await rm(tempRoot, { recursive: true, force: true });
});

afterEach(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  server = undefined;
});

/** Starts a server on a free localhost port and returns its base URL. */
async function start(options) {
  server = createOmrServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

const post = (base, body) => fetch(`${base}/convert`, { method: 'POST', body });

describe('createOmrServer', () => {
  it('GET /health answers {"ok":true}', async () => {
    const base = await start({ command: fake('mxl') });
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it.each([
    ['PNG', PNG],
    ['PDF', PDF],
    ['JPEG', JPG],
  ])('converts a %s and returns the .mxl bytes', async (_, body) => {
    const base = await start({ command: fake('mxl'), allowOrigin: 'https://app.example' });
    const res = await post(base, body);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/vnd.recordare.musicxml');
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example');
    expect(Buffer.from(await res.arrayBuffer()).equals(fixture)).toBe(true);
    expect(await readdir(tempRoot)).toEqual([]);
  });

  it('rejects other file types with 415', async () => {
    const base = await start({ command: fake('mxl') });
    const res = await post(base, 'hello');
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ error: 'Only PDF, PNG and JPEG files can be scanned.' });
  });

  it('rejects a body over maxBytes with 413 without running the converter', async () => {
    const base = await start({ command: 'no-such-omr-command {in}', maxBytes: 100 });
    const res = await post(base, Buffer.concat([PNG, Buffer.alloc(1000)]));
    expect(res.status).toBe(413);
    expect(await readdir(tempRoot)).toEqual([]);
  });

  it.each(['empty', 'fail'])('answers 422 when the converter (%s) gives no music', async (mode) => {
    const base = await start({ command: fake(mode) });
    const res = await post(base, PNG);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'No music was recognised in this file.' });
    expect(await readdir(tempRoot)).toEqual([]);
  });

  it('kills a converter that runs past timeoutMs and answers 504', async () => {
    const base = await start({ command: fake('sleep'), timeoutMs: 200 });
    const res = await post(base, PNG);
    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({ error: 'Scanning took too long.' });
    expect(await readdir(tempRoot)).toEqual([]);
  });

  it('answers 500 when the command is not installed', async () => {
    const base = await start({ command: 'no-such-omr-command -o {out} {in}' });
    const res = await post(base, PNG);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'The scanning engine is not installed.' });
    expect(await readdir(tempRoot)).toEqual([]);
  });

  it('answers 503 to a second conversion while one runs', async () => {
    const base = await start({ command: fake('sleep'), timeoutMs: 500 });
    const first = post(base, PNG);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const second = await post(base, PNG);
    expect(second.status).toBe(503);
    expect(await second.json()).toEqual({ error: 'The scanner is busy. Try again in a minute.' });
    expect((await first).status).toBe(504);
  });

  it('answers OPTIONS /convert with CORS headers and unknown paths with 404', async () => {
    const base = await start({ command: fake('mxl'), allowOrigin: '*' });
    const options = await fetch(`${base}/convert`, { method: 'OPTIONS' });
    expect(options.status).toBe(204);
    expect(options.headers.get('access-control-allow-origin')).toBe('*');
    expect(options.headers.get('access-control-allow-methods')).toBe('POST');
    expect(options.headers.get('access-control-allow-headers')).toBe('Content-Type');
    const missing = await fetch(`${base}/nope`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('access-control-allow-origin')).toBe('*');
  });
});
