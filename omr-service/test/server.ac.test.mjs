// @vitest-environment node
// VC-015 acceptance-criteria tests for the OMR service: security (no shell, no request data on
// the command line), temp cleanup on every path, busy handling, streaming size limit, output
// selection, CORS on every response, and the env vars read when server.mjs runs directly.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { request, createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createOmrServer } from '../server.mjs';

const converter = fileURLToPath(new URL('./fake-converter.mjs', import.meta.url));
const serverScript = fileURLToPath(new URL('../server.mjs', import.meta.url));
const fixture = await readFile(new URL('./fixtures/two-parts.mxl', import.meta.url));
const fake = (mode, ...extra) =>
  [process.execPath, converter, mode, '{out}', '{in}', ...extra].join(' ');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = Buffer.from('%PDF-1.4 fake');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const ORIGIN = 'https://app.example';

let tempRoot;
let originalTmp;
let server;
/** Scratch dir for pid files; outside TMPDIR so it does not count as a leftover. */
let scratch;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'omr-scratch-'));
  tempRoot = await mkdtemp(join(tmpdir(), 'omr-ac-'));
  originalTmp = process.env.TMPDIR;
  process.env.TMPDIR = tempRoot;
});

afterAll(async () => {
  if (originalTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = originalTmp;
  await rm(tempRoot, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
});

afterEach(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  server = undefined;
});

async function start(options) {
  server = createOmrServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

const post = (base, body, init = {}) =>
  fetch(`${base}/convert${init.query ?? ''}`, { method: 'POST', body, headers: init.headers });
const leftovers = () => readdir(tempRoot);

describe('no shell, and request data never reaches the command line', () => {
  it('passes only the generated {out} and {in} paths, with the body written to input.<ext>', async () => {
    const base = await start({ command: fake('args') });
    const body = Buffer.concat([
      PNG,
      Buffer.from(' {in} {out} $(touch pwned); rm -rf / `id` | && '),
    ]);
    const res = await post(base, body, {
      query: '?in=/etc/passwd&out=/tmp/evil&command=rm',
      headers: {
        'Content-Type': 'image/png; name="$(id).png"',
        'Content-Disposition': 'attachment; filename="; rm -rf ~;.png"',
        'X-Filename': '../../etc/passwd',
      },
    });
    expect(res.status).toBe(200);
    const { argv, input } = JSON.parse(await res.text());
    const [mode, outPath, inPath, ...rest] = argv;
    expect(mode).toBe('args');
    expect(rest).toEqual([]);
    expect(basename(inPath)).toBe('input.png');
    expect(dirname(dirname(inPath))).toBe(tempRoot);
    expect(outPath).toBe(join(dirname(inPath), 'out'));
    // The temp directory has a random name (e.g. "omr-ac-KUUrmF"), so leave it out of the check.
    expect(argv.join(' ').replaceAll(dirname(inPath), '<tmp>')).not.toMatch(
      /passwd|evil|pwned|rm|\$\(/,
    );
    expect(Buffer.from(input, 'base64').equals(body)).toBe(true);
    expect(await leftovers()).toEqual([]);
  });

  it.each([
    ['PDF', PDF, 'input.pdf'],
    ['JPEG', JPG, 'input.jpg'],
  ])(
    'names a %s input from its bytes (%s), ignoring the Content-Type header',
    async (_, body, name) => {
      const base = await start({ command: fake('args') });
      const res = await post(base, body, { headers: { 'Content-Type': 'image/png' } });
      const { argv } = JSON.parse(await res.text());
      expect(basename(argv[2])).toBe(name);
    },
  );

  it('runs the command without a shell: metacharacters stay literal arguments', async () => {
    const base = await start({ command: `${fake('args')} $HOME ;echo |cat *` });
    const res = await post(base, PNG);
    expect(res.status).toBe(200);
    const { argv } = JSON.parse(await res.text());
    expect(argv.slice(3)).toEqual(['$HOME', ';echo', '|cat', '*']);
  });
});

describe('output selection', () => {
  it('returns the first .mxl by sorted path even when .xml/.musicxml files sort earlier', async () => {
    const base = await start({ command: fake('multi') });
    const res = await post(base, PNG);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/vnd.recordare.musicxml');
    expect(await res.text()).toBe('A-MXL');
  });

  it('falls back to the first .musicxml/.xml by sorted path, as musicxml+xml', async () => {
    const base = await start({ command: fake('xmlonly') });
    const res = await post(base, PNG);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/vnd.recordare.musicxml+xml');
    expect(await res.text()).toBe('A-XML');
  });

  it('ignores output from a converter that exits non-zero (422) and cleans up', async () => {
    const base = await start({ command: fake('mxl-fail') });
    const res = await post(base, PNG);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'No music was recognised in this file.' });
    expect(await leftovers()).toEqual([]);
  });
});

describe('temp files and the converter process on error paths', () => {
  it('on timeout kills the converter and removes its partial output', async () => {
    const pidFile = join(scratch, 'pid');
    const base = await start({ command: fake('partial-sleep', pidFile), timeoutMs: 300 });
    const res = await post(base, PNG);
    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({ error: 'Scanning took too long.' });
    expect(await leftovers()).toEqual([]);
    const pid = Number(await readFile(pidFile, 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }));
  });

  it.each([
    ['empty body', Buffer.alloc(0)],
    ['text', Buffer.from('hello')],
    ['truncated magic', Buffer.from('%PD')],
    ['PNG magic at an offset', Buffer.concat([Buffer.from('x'), PNG])],
  ])('rejects %s with 415 and leaves no temp files', async (_, body) => {
    const base = await start({ command: fake('args') });
    const res = await post(base, body);
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ error: 'Only PDF, PNG and JPEG files can be scanned.' });
    expect(await leftovers()).toEqual([]);
  });
});

/** Opens a chunked POST /convert without Content-Length; resolves the request and response. */
function streamingPost(base, headers = {}) {
  const url = new URL(`${base}/convert`);
  const req = request({
    host: url.hostname,
    port: url.port,
    path: url.pathname,
    method: 'POST',
    headers,
  });
  req.on('error', () => {}); // the server may drop the socket after answering 413
  const response = new Promise((resolve) => req.on('response', resolve));
  return { req, response };
}

const readBytes = (res) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => resolve(Buffer.concat(chunks)));
    res.on('error', reject);
  });

describe('size limit', () => {
  it('answers 413 while a chunked upload is still streaming, without running the converter', async () => {
    const base = await start({ command: fake('args'), maxBytes: 1000, allowOrigin: ORIGIN });
    const { req, response } = streamingPost(base, { 'Content-Type': 'image/png' });
    req.write(PNG);
    let answered = false;
    response.then(() => (answered = true));
    // Keep sending past the limit but never end the request.
    for (let i = 0; i < 40 && !answered; i++) {
      req.write(Buffer.alloc(100));
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const res = await response;
    expect(res.statusCode).toBe(413);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(req.writableEnded).toBe(false);
    req.destroy();
    expect(await leftovers()).toEqual([]);
  });

  it('answers 413 from a declared Content-Length over the limit before the body arrives', async () => {
    const base = await start({ command: fake('args'), maxBytes: 1000 });
    const { req, response } = streamingPost(base, { 'Content-Length': '5000000' });
    req.write(PNG);
    const res = await response;
    expect(res.statusCode).toBe(413);
    req.destroy();
    expect(await leftovers()).toEqual([]);
  });

  it('accepts a body of exactly maxBytes', async () => {
    const body = Buffer.concat([PNG, Buffer.alloc(1000 - PNG.length)]);
    const base = await start({ command: fake('args'), maxBytes: 1000 });
    const res = await post(base, body);
    expect(res.status).toBe(200);
  });

  it('frees the scanner after a 413', async () => {
    const base = await start({ command: fake('mxl'), maxBytes: 100 });
    expect((await post(base, Buffer.concat([PNG, Buffer.alloc(500)]))).status).toBe(413);
    expect((await post(base, PNG)).status).toBe(200);
  });
});

describe('one conversion at a time', () => {
  it('answers 503 while an upload is still being received, and serves health meanwhile', async () => {
    const base = await start({ command: fake('mxl'), allowOrigin: ORIGIN });
    const { req, response } = streamingPost(base);
    req.write(PNG);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const busy = await post(base, PNG);
    expect(busy.status).toBe(503);
    expect(busy.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(await busy.json()).toEqual({ error: 'The scanner is busy. Try again in a minute.' });
    expect((await fetch(`${base}/health`)).status).toBe(200);
    req.end();
    const first = await response;
    expect(first.statusCode).toBe(200);
    expect((await readBytes(first)).equals(fixture)).toBe(true);
  });

  it.each([
    ['415', 'mxl', Buffer.from('nope'), 415, {}],
    ['422', 'fail', PNG, 422, {}],
    ['500', null, PNG, 500, {}],
    ['504', 'sleep', PNG, 504, { timeoutMs: 200 }],
  ])('accepts the next conversion after a %s', async (_, mode, body, status, extra) => {
    const command = mode ? fake(mode) : 'no-such-omr-command {out} {in}';
    const base = await start({ command, ...extra });
    expect((await post(base, body)).status).toBe(status);
    const next = await post(base, Buffer.from('still-not-an-image'));
    expect(next.status).toBe(415);
  });
});

describe('CORS on every response', () => {
  it.each([
    ['GET /health', 'mxl', (b) => fetch(`${b}/health`), 200],
    ['200 convert', 'mxl', (b) => post(b, PNG), 200],
    ['415', 'mxl', (b) => post(b, 'x'), 415],
    ['422', 'empty', (b) => post(b, PNG), 422],
    ['500', null, (b) => post(b, PNG), 500],
    ['404', 'mxl', (b) => fetch(`${b}/nope`, { method: 'POST' }), 404],
  ])('%s carries Access-Control-Allow-Origin', async (_, mode, call, status) => {
    const base = await start({
      command: mode ? fake(mode) : 'no-such-omr-command {in}',
      allowOrigin: ORIGIN,
    });
    const res = await call(base);
    expect(res.status).toBe(status);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('OPTIONS /convert uses the configured origin', async () => {
    const base = await start({ command: fake('mxl'), allowOrigin: ORIGIN });
    const res = await fetch(`${base}/convert`, { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(res.headers.get('access-control-allow-methods')).toBe('POST');
    expect(res.headers.get('access-control-allow-headers')).toBe('Content-Type');
  });
});

describe('createOmrServer defaults', () => {
  it('returns a node:http Server; defaults to origin * and the audiveris command', async () => {
    const created = createOmrServer();
    expect(created).toBeInstanceOf((await import('node:http')).Server);
    server = created;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const originalPath = process.env.PATH;
    process.env.PATH = scratch; // no audiveris here
    try {
      const res = await post(base, PNG);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'The scanning engine is not installed.' });
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
    } finally {
      process.env.PATH = originalPath;
    }
    expect(await leftovers()).toEqual([]);
  });

  it('defaults to a 20 MB limit', async () => {
    const base = await start({ command: fake('args') });
    const limit = 20 * 1024 * 1024;
    const over = Buffer.concat([PNG, Buffer.alloc(limit + 1 - PNG.length)]);
    expect((await post(base, over)).status).toBe(413);
    const exact = Buffer.concat([PNG, Buffer.alloc(limit - PNG.length)]);
    expect((await post(base, exact)).status).toBe(200);
  }, 30_000);
});

/** A port that was free a moment ago. */
async function freePort() {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Runs server.mjs directly with `env` and waits for it to listen. */
async function runMain(env) {
  const child = spawn(process.execPath, [serverScript], {
    env: { PATH: process.env.PATH, TMPDIR: tempRoot, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('listening')) resolve();
    });
    child.on('exit', (code) => reject(new Error(`server.mjs exited with ${code}`)));
  });
  return child;
}

describe('server.mjs run directly', () => {
  const children = [];
  afterEach(() => {
    for (const child of children.splice(0)) child.kill('SIGKILL');
  });

  it('reads PORT, OMR_COMMAND, OMR_MAX_MB and OMR_ALLOW_ORIGIN', async () => {
    const port = await freePort();
    children.push(
      await runMain({
        PORT: String(port),
        OMR_COMMAND: fake('mxl'),
        OMR_MAX_MB: '0.001', // 1048 bytes
        OMR_ALLOW_ORIGIN: ORIGIN,
      }),
    );
    const base = `http://127.0.0.1:${port}`;
    const health = await fetch(`${base}/health`);
    expect(await health.json()).toEqual({ ok: true });
    expect(health.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    const ok = await post(base, PNG);
    expect(ok.status).toBe(200);
    expect(Buffer.from(await ok.arrayBuffer()).equals(fixture)).toBe(true);
    expect((await post(base, Buffer.concat([PNG, Buffer.alloc(2000)]))).status).toBe(413);
  });

  it('reads OMR_TIMEOUT_SEC', async () => {
    const port = await freePort();
    children.push(
      await runMain({ PORT: String(port), OMR_COMMAND: fake('sleep'), OMR_TIMEOUT_SEC: '0.3' }),
    );
    const res = await post(`http://127.0.0.1:${port}`, PNG);
    expect(res.status).toBe(504);
    expect(await leftovers()).toEqual([]);
  });

  it('defaults to port 4319, origin * and the audiveris command', async (ctx) => {
    const probe = createServer();
    const free = await new Promise((resolve) => {
      probe.once('error', () => resolve(false));
      probe.listen(4319, () => probe.close(() => resolve(true)));
    });
    if (!free) ctx.skip();
    children.push(await runMain({ PATH: scratch }));
    const res = await post('http://127.0.0.1:4319', PNG);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'The scanning engine is not installed.' });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
});
