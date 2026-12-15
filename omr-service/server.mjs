// Optical music recognition (OMR) service: turns a PDF, PNG or JPEG of printed sheet music into
// MusicXML by running an external converter (Audiveris by default) as a separate process.
// Node built-ins only. See README.md.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

/** Audiveris reads PDFs at 400 dpi: at its default 300 dpi it misread a tempo crotchet. */
export const DEFAULT_COMMAND =
  'audiveris -batch -constant org.audiveris.omr.image.ImageLoading.pdfResolution=400 -export -output {out} {in}';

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

// ---------------------------------------------------------------------------------------------
// Staff labels (VC-031). Audiveris keeps only the lowest line of a multi-line staff label
// ("S." over "A." becomes "A."). Its project file {out}/input.omr still holds every line, so the
// service rebuilds the labels from there and writes them into the MusicXML part names. Any
// problem falls back to the converter's output unchanged.

const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (as used by zip) of the bytes. */
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Reads a zip into a Map of entry name → bytes, in central-directory order. Only plain zips:
 * throws on zip64, encryption, methods other than stored (0) and deflate (8), entries over
 * 64 MB, bad signatures, sizes or CRCs.
 */
export function readZip(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const fail = (reason) => {
    throw new Error(`zip: ${reason}`);
  };
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail('no end of central directory');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail('zip64');
  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 8) !== count) {
    fail('multi-disk');
  }
  if (cdOffset + cdSize > eocd) fail('central directory out of range');
  const entries = new Map();
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > eocd || buf.readUInt32LE(p) !== 0x02014b50) fail('bad central directory');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const next = p + 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    if (next > eocd) fail('bad central directory');
    const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLen);
    if (compSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
      fail('zip64');
    }
    if (flags & 0x41) fail('encrypted');
    if (method !== 0 && method !== 8) fail(`compression method ${method}`);
    if (size > MAX_ENTRY_BYTES) fail('entry too large');
    if (entries.has(name)) fail('duplicate entry');
    if (localOffset + 30 > cdOffset || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      fail('bad local header');
    }
    const start =
      localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    if (start + compSize > cdOffset) fail('truncated entry');
    const raw = buf.subarray(start, start + compSize);
    const data =
      method === 0 ? Buffer.from(raw) : inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
    if (data.length !== size || crc32(data) !== crc) fail('bad entry data');
    entries.set(name, data);
    p = next;
  }
  return entries;
}

/**
 * Writes a zip from [name, bytes] pairs (a Map works), in that order. Entries are deflated,
 * except empty ones and a MusicXML `mimetype` entry, which must stay stored.
 */
export function writeZip(entries) {
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  const parts = [];
  const central = [];
  let offset = 0;
  let count = 0;
  for (const [name, content] of entries) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const nameBytes = Buffer.from(name, 'utf8');
    const flags = nameBytes.length !== name.length ? 0x800 : 0;
    const store = raw.length === 0 || name === 'mimetype';
    const body = store ? raw : deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(flags, 8);
    header.writeUInt16LE(store ? 0 : 8, 10);
    header.writeUInt16LE(DOS_DATE, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(body.length, 20);
    header.writeUInt32LE(raw.length, 24);
    header.writeUInt16LE(nameBytes.length, 28);
    header.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, body);
    central.push(header, nameBytes);
    offset += 30 + nameBytes.length + body.length;
    count++;
  }
  const directory = Buffer.concat(central);
  if (count > 0xfffe || offset + directory.length > 0xfffffffe) throw new Error('zip: too large');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** Replaces the XML entity and character references in `text`. */
export function unescapeXml(text) {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, ref) => {
    if (ref[0] !== '#') return ENTITIES[ref] ?? match;
    const code =
      ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

const escapeXml = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** Index just past the `>` closing the markup that starts at `from` (quotes and [] respected). */
function endOfMarkup(text, from) {
  let quote;
  let depth = 0;
  for (let i = from + 1; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = undefined;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[') depth++;
    else if (c === ']') depth--;
    else if (c === '>' && depth <= 0) return i + 1;
  }
  throw new Error('xml: unterminated tag');
}

function skipPast(text, marker, from) {
  const at = text.indexOf(marker, from);
  if (at < 0) throw new Error(`xml: missing ${marker}`);
  return at + marker.length;
}

/**
 * Minimal XML tag walker. Calls `visit(tag, ancestors)` for every open, close and self-closing
 * tag (comments, processing instructions, CDATA and DOCTYPE are skipped); `ancestors` lists the
 * names of the enclosing elements. Stops early when `visit` returns true.
 */
function walkXml(text, visit) {
  const stack = [];
  let i = 0;
  for (;;) {
    const lt = text.indexOf('<', i);
    if (lt < 0) return;
    if (text.startsWith('<!--', lt)) i = skipPast(text, '-->', lt + 4);
    else if (text.startsWith('<![CDATA[', lt)) i = skipPast(text, ']]>', lt + 9);
    else if (text.startsWith('<?', lt)) i = skipPast(text, '?>', lt + 2);
    else if (text.startsWith('<!', lt)) i = endOfMarkup(text, lt);
    else {
      const end = endOfMarkup(text, lt);
      if (text[lt + 1] === '/') {
        const name = text.slice(lt + 2, end - 1).trim();
        if (stack.pop() !== name) throw new Error(`xml: unexpected </${name}>`);
        if (visit({ type: 'close', name, start: lt, end }, stack)) return;
      } else {
        const selfClosing = text[end - 2] === '/';
        const inner = text.slice(lt + 1, selfClosing ? end - 2 : end - 1);
        const name = /^[^\s/>]*/.exec(inner)[0];
        const attrs = {};
        for (const m of inner
          .slice(name.length)
          .matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
          attrs[m[1]] = unescapeXml(m[2] ?? m[3]);
        }
        const tag = { type: 'open', name, attrs, selfClosing, start: lt, end };
        if (visit(tag, stack)) return;
        if (!selfClosing) stack.push(name);
      }
      i = end;
    }
  }
}

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/**
 * Staff labels of the parts in the first system of an Audiveris `sheet#N.xml`, in document
 * order: `{ label, lineCount }`. A label is the part's `PartName` sentences (on its staves),
 * ordered top to bottom, each the text of the words it contains, ordered left to right.
 */
export function readPartLabels(sheetXml) {
  const parts = [];
  const sentences = [];
  const words = new Map();
  const relations = [];
  let systemDepth = -1;
  let item;
  let relation;
  walkXml(sheetXml, (tag, stack) => {
    if (systemDepth < 0) {
      if (tag.type === 'close') return tag.name === 'page'; // first page had no system
      if (tag.name !== 'system' || stack[stack.length - 1] !== 'page') return false;
      systemDepth = stack.length;
      return tag.selfClosing;
    }
    if (tag.type === 'close') return stack.length === systemDepth;
    const path = [...stack.slice(systemDepth), tag.name].join('>');
    const a = tag.attrs;
    if (path === 'system>part') parts.push(new Set());
    else if (path === 'system>part>staff') parts[parts.length - 1].add(a.id);
    else if (path === 'system>sig>inters>sentence') {
      item = { id: a.id, staff: a.staff, x: 0, y: 0 };
      if (a.role === 'PartName') sentences.push(item);
    } else if (path === 'system>sig>inters>word') {
      item = { id: a.id, value: a.value ?? '', x: 0, y: 0 };
      words.set(a.id, item);
    } else if (
      path === 'system>sig>inters>sentence>bounds' ||
      path === 'system>sig>inters>word>bounds'
    ) {
      item.x = num(a.x);
      item.y = num(a.y);
    } else if (path === 'system>sig>relations>relation') {
      relation = { source: a.source, target: a.target, containment: false };
      relations.push(relation);
    } else if (path === 'system>sig>relations>relation>containment') relation.containment = true;
    return false;
  });
  if (systemDepth < 0) throw new Error('no system in sheet#1');

  const wordsOf = new Map();
  for (const r of relations) {
    if (!r.containment || !words.has(r.target)) continue;
    const set = wordsOf.get(r.source) ?? new Set();
    set.add(words.get(r.target));
    wordsOf.set(r.source, set);
  }
  return parts.map((staves) => {
    const lines = sentences
      .filter((s) => staves.has(s.staff) && wordsOf.has(s.id))
      .sort((a, b) => a.y - b.y)
      .map((s) =>
        [...wordsOf.get(s.id)]
          .sort((a, b) => a.x - b.x)
          .map((w) => w.value)
          .join(' '),
      );
    return { label: lines.join(' '), lineCount: lines.length };
  });
}

/**
 * Writes the labels into the `part-name` and `part-abbreviation` of the n-th `score-part`
 * (inserting the abbreviation after the name if missing), for parts whose label has at least
 * two lines and differs from the current name. Returns undefined when nothing changes or the
 * part counts differ. Everything else in the text is kept as it was.
 */
export function applyPartLabels(musicXml, labels) {
  const scoreParts = [];
  let listDepth = -1;
  let open;
  walkXml(musicXml, (tag, stack) => {
    if (listDepth < 0) {
      if (tag.type !== 'open' || tag.name !== 'part-list') return false;
      listDepth = stack.length;
      return tag.selfClosing;
    }
    const depth = stack.length - listDepth;
    if (tag.type === 'close') {
      if (depth === 0) return true;
      if (depth === 2 && open && tag.name === open.name) {
        scoreParts[scoreParts.length - 1][open.name] = {
          contentStart: open.end,
          contentEnd: tag.start,
          end: tag.end,
        };
        open = undefined;
      }
      return false;
    }
    if (depth === 1 && tag.name === 'score-part') scoreParts.push({});
    else if (
      depth === 2 &&
      stack[stack.length - 1] === 'score-part' &&
      (tag.name === 'part-name' || tag.name === 'part-abbreviation')
    ) {
      if (tag.selfClosing) {
        scoreParts[scoreParts.length - 1][tag.name] = { selfClosing: tag, end: tag.end };
      } else open = tag;
    }
    return false;
  });
  if (scoreParts.length !== labels.length) return undefined;

  const edits = [];
  const replaceText = (field, name, text) =>
    field.selfClosing
      ? {
          start: field.selfClosing.start,
          end: field.selfClosing.end,
          text: `${musicXml.slice(field.selfClosing.start, field.selfClosing.end - 2).trimEnd()}>${text}</${name}>`,
        }
      : { start: field.contentStart, end: field.contentEnd, text };
  scoreParts.forEach((fields, n) => {
    const { label, lineCount } = labels[n];
    const name = fields['part-name'];
    if (lineCount < 2 || !name) return;
    const current = name.selfClosing ? '' : musicXml.slice(name.contentStart, name.contentEnd);
    if (unescapeXml(current).trim() === label) return;
    const text = escapeXml(label);
    edits.push(replaceText(name, 'part-name', text));
    const abbreviation = fields['part-abbreviation'];
    if (abbreviation) edits.push(replaceText(abbreviation, 'part-abbreviation', text));
    else {
      edits.push({
        start: name.end,
        end: name.end,
        text: `<part-abbreviation>${text}</part-abbreviation>`,
      });
    }
  });
  if (edits.length === 0) return undefined;
  edits.sort((a, b) => b.start - a.start);
  let out = musicXml;
  for (const edit of edits) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  return out;
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** Name of the score entry in an .mxl: container.xml's rootfile, else the first .xml. */
function mxlScoreEntry(entries) {
  const container = entries.get('META-INF/container.xml');
  let rootfile;
  if (container) {
    walkXml(utf8.decode(container), (tag) => {
      if (tag.type === 'open' && tag.name === 'rootfile' && tag.attrs['full-path']) {
        rootfile = tag.attrs['full-path'];
        return true;
      }
      return false;
    });
  }
  if (rootfile && entries.has(rootfile)) return rootfile;
  const first = [...entries.keys()].find(
    (name) => !name.startsWith('META-INF/') && /\.(xml|musicxml)$/i.test(name),
  );
  if (!first) throw new Error('no score in the .mxl');
  return first;
}

/**
 * Bytes to send for the converter output at `outputPath`: with the staff labels from
 * `{outDir}/input.omr` written into its part names, or `bytes` unchanged when there is no
 * `input.omr`, nothing to change, or anything goes wrong.
 */
export async function relabel(outDir, outputPath, bytes) {
  let omr;
  try {
    omr = await readFile(join(outDir, 'input.omr'));
  } catch {
    return bytes;
  }
  try {
    const sheet = readZip(omr).get('sheet#1/sheet#1.xml');
    if (!sheet) throw new Error('no sheet#1/sheet#1.xml in input.omr');
    const labels = readPartLabels(utf8.decode(sheet));
    const rewrite = (text) => {
      const out = applyPartLabels(text, labels);
      if (out === undefined) throw new Error('no part name to change');
      return Buffer.from(out, 'utf8');
    };
    if (!outputPath.toLowerCase().endsWith('.mxl')) return rewrite(utf8.decode(bytes));
    const entries = readZip(bytes);
    const name = mxlScoreEntry(entries);
    entries.set(name, rewrite(utf8.decode(entries.get(name))));
    return writeZip(entries);
  } catch (error) {
    console.warn(`OMR service: kept the converter's part names (${error.message})`);
    return bytes;
  }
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
        bytes: await relabel(outPath, output, await readFile(output)),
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
