// Optical music recognition (OMR) service: turns a PDF, PNG or JPEG of printed sheet music into
// MusicXML by running an external converter (Audiveris by default) as a separate process.
// Node built-ins only. See README.md.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_COMMAND = 'audiveris -batch -export -output {out} {in}';

const MESSAGES = {
  type: 'Only PDF, PNG and JPEG files can be scanned.',
  tooLarge: 'This file is too large to scan.',
  noMusic: 'No music was recognised in this file.',
  timeout: 'Scanning took too long.',
  notInstalled: 'The scanning engine is not installed.',
  busy: 'The scanner is busy. Try again in a minute.',
  failed: 'Scanning failed.',
  notFound: 'Not found.',
};

/** File extension for the bytes, or undefined if they are not a PDF, PNG or JPEG. */
export function detectExtension(bytes) {
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString('latin1') === '%PDF') return '.pdf';
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes.subarray(1, 4).toString() === 'PNG') {
    return '.png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return '.jpg';
  }
  return undefined;
}

/** Splits the command on spaces and fills in the generated input and output paths. */
export function buildArgs(command, inPath, outPath) {
  return command
    .split(' ')
    .filter((part) => part !== '')
    .map((part) => part.replaceAll('{in}', inPath).replaceAll('{out}', outPath));
}

/** Path of the first `.mxl` under `dir` (sorted by path), else the first `.musicxml`/`.xml`. */
export async function findOutput(dir) {
  const entries = (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  return (
    entries.find((path) => path.toLowerCase().endsWith('.mxl')) ??
    entries.find((path) => /\.(musicxml|xml)$/i.test(path))
  );
}

/** Runs the converter without a shell; resolves with how it ended. */
function runConverter(args, timeoutMs) {
  return new Promise((resolve) => {
    let timedOut = false;
    let spawnError;
    const child = spawn(args[0], args.slice(1), { stdio: 'ignore', shell: false });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (error) => {
      spawnError = error;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut, spawnError });
    });
  });
}

/** Reads the request body, or returns undefined once it grows past `maxBytes`. */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > maxBytes) {
      resolve(undefined);
      return;
    }
    const chunks = [];
    let size = 0;
    const onData = (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.off('data', onData);
        req.pause();
        resolve(undefined);
        return;
      }
      chunks.push(chunk);
    };
    req.on('data', onData);
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * Creates the OMR HTTP server (not yet listening).
 * @param {{ command?: string, maxBytes?: number, timeoutMs?: number, allowOrigin?: string }} options
 */
export function createOmrServer({
  command = DEFAULT_COMMAND,
  maxBytes = 20 * 1024 * 1024,
  timeoutMs = 180_000,
  allowOrigin = '*',
} = {}) {
  let busy = false;

  const sendJson = (res, status, body, extraHeaders = {}) => {
    res.writeHead(status, {
      'Access-Control-Allow-Origin': allowOrigin,
      'Content-Type': 'application/json',
      ...extraHeaders,
    });
    res.end(JSON.stringify(body));
  };
  const sendError = (res, status, message, extraHeaders) =>
    sendJson(res, status, { error: message }, extraHeaders);

  const convert = async (req, res) => {
    const body = await readBody(req, maxBytes);
    if (body === undefined) {
      // Stop reading: answer, then drop the connection once the answer is sent.
      res.on('finish', () => req.destroy());
      sendError(res, 413, MESSAGES.tooLarge, { Connection: 'close' });
      return;
    }
    const ext = detectExtension(body);
    if (!ext) {
      sendError(res, 415, MESSAGES.type);
      return;
    }
    const result = await convertInTempDir(body, ext);
    if (result.error) {
      sendError(res, result.status, result.error);
      return;
    }
    res.writeHead(200, {
      'Access-Control-Allow-Origin': allowOrigin,
      'Content-Type': result.contentType,
      'Content-Length': result.bytes.length,
    });
    res.end(result.bytes);
  };

  /** Runs the converter in a fresh temp dir, which is removed before this resolves. */
  const convertInTempDir = async (body, ext) => {
    const dir = await mkdtemp(join(tmpdir(), 'omr-'));
    try {
      const inPath = join(dir, `input${ext}`);
      const outPath = join(dir, 'out');
      await writeFile(inPath, body);
      await mkdir(outPath);
      const run = await runConverter(buildArgs(command, inPath, outPath), timeoutMs);
      if (run.spawnError) {
        const notInstalled = run.spawnError.code === 'ENOENT';
        return { status: 500, error: notInstalled ? MESSAGES.notInstalled : MESSAGES.failed };
      }
      if (run.timedOut) return { status: 504, error: MESSAGES.timeout };
      const output = run.code === 0 ? await findOutput(outPath) : undefined;
      if (!output) return { status: 422, error: MESSAGES.noMusic };
      return {
        bytes: await readFile(output),
        contentType: output.toLowerCase().endsWith('.mxl')
          ? 'application/vnd.recordare.musicxml'
          : 'application/vnd.recordare.musicxml+xml',
      };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };

  return createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/health' && req.method === 'GET') {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (path === '/convert' && req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }
    if (path === '/convert' && req.method === 'POST') {
      if (busy) {
        req.resume();
        sendError(res, 503, MESSAGES.busy);
        return;
      }
      busy = true;
      convert(req, res)
        .catch(() => {
          if (!res.headersSent) sendError(res, 500, MESSAGES.failed);
          else res.destroy();
        })
        .finally(() => {
          busy = false;
        });
      return;
    }
    req.resume();
    sendError(res, 404, MESSAGES.notFound);
  });
}

function main() {
  const env = process.env;
  const port = Number(env.PORT ?? 4319);
  const server = createOmrServer({
    command: env.OMR_COMMAND ?? DEFAULT_COMMAND,
    maxBytes: Number(env.OMR_MAX_MB ?? 20) * 1024 * 1024,
    timeoutMs: Number(env.OMR_TIMEOUT_SEC ?? 180) * 1000,
    allowOrigin: env.OMR_ALLOW_ORIGIN ?? '*',
  });
  // Local only by default; the Docker image sets OMR_HOST=0.0.0.0 so -p port mapping works.
  const host = env.OMR_HOST ?? '127.0.0.1';
  server.listen(port, host, () => {
    console.log(`OMR service listening on ${host}:${port}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
