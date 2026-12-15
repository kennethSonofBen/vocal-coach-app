// @vitest-environment node
// VC-031: 400 dpi default command, and staff labels rebuilt from Audiveris's input.omr.
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_COMMAND,
  applyPartLabels,
  buildArgs,
  createOmrServer,
  readPartLabels,
  readZip,
  relabel,
  writeZip,
} from '../server.mjs';
import { makeZip, zipOf } from './zip.mjs';

const converter = fileURLToPath(new URL('./fake-converter.mjs', import.meta.url));
const fake = (mode) => `${process.execPath} ${converter} ${mode} {out} {in}`;
const fixtureText = (name) => readFile(new URL(`./fixtures/omr/${name}`, import.meta.url), 'utf8');
const satb = await fixtureText('satb-two-staves.musicxml');
const sheetFixture = await fixtureText('sheet-1.xml');
const bookFixture = await fixtureText('book.xml');
const PDF = Buffer.from('%PDF-1.4 fake');
const MXL = 'application/vnd.recordare.musicxml';
const MUSICXML = 'application/vnd.recordare.musicxml+xml';

/** The fixture with Audiveris's "A." / "B." replaced by the full labels. */
const relabelled = satb
  .replaceAll('>A.</part-', '>S. A.</part-')
  .replaceAll('>B.</part-', '>T. B.</part-');

// --- sheet#1.xml builders ------------------------------------------------------------------
const part = (id, ...staves) =>
  `<part id="${id}">${staves.map((s) => `<staff id="${s}" left="1" right="2"/>`).join('')}</part>`;
const sentence = (id, staff, y, role = 'PartName') =>
  `<sentence role="${role}" staff="${staff}" id="${id}"><bounds x="240" y="${y}" w="50" h="50"/></sentence>`;
const word = (id, value, x = 240) =>
  `<word value="${value}" staff="1" id="${id}"><bounds x="${x}" y="1" w="10" h="10"/></word>`;
const contains = (source, target) =>
  `<relation source="${source}" target="${target}"><containment/></relation>`;
const system = (parts, inters, relations) =>
  `<system id="1"><stack/>${parts}<sig><inters>${inters}</inters><relations>${relations}</relations></sig></system>`;
const sheet = (...systems) =>
  `<?xml version="1.0"?><sheet number="1"><page id="1">${systems.join('')}</page></sheet>`;

/** Two staves labelled S./A. and T./B., one sentence per line. */
const satbInters = {
  s: sentence(10, 1, 913) + word(11, 'S.'),
  a: sentence(12, 1, 992) + word(13, 'A.'),
  t: sentence(20, 2, 1618) + word(21, 'T.'),
  b: sentence(22, 2, 1698) + word(23, 'B.'),
};
const satbRelations = contains(10, 11) + contains(12, 13) + contains(20, 21) + contains(22, 23);
const satbSystem = (order = 'satb') =>
  system(part(1, 1) + part(2, 2), [...order].map((k) => satbInters[k]).join(''), satbRelations);

describe('DEFAULT_COMMAND (400 dpi)', () => {
  it('is the audiveris command with the PDF resolution constant', () => {
    expect(DEFAULT_COMMAND).toBe(
      'audiveris -batch -constant org.audiveris.omr.image.ImageLoading.pdfResolution=400 -export -output {out} {in}',
    );
    expect(buildArgs(DEFAULT_COMMAND, '/t/input.pdf', '/t/out')).toEqual([
      'audiveris',
      '-batch',
      '-constant',
      'org.audiveris.omr.image.ImageLoading.pdfResolution=400',
      '-export',
      '-output',
      '/t/out',
      '/t/input.pdf',
    ]);
  });

  it('createOmrServer() with no command runs it (an `audiveris` on PATH sees those args)', async () => {
    const bin = await mkdtemp(join(tmpdir(), 'omr-bin-'));
    const originalPath = process.env.PATH;
    try {
      const script = join(bin, 'audiveris');
      await writeFile(
        script,
        `#!${process.execPath}\n` +
          "const { writeFileSync } = require('node:fs');\n" +
          'const args = process.argv.slice(2);\n' +
          "writeFileSync(args[args.indexOf('-output') + 1] + '/args.musicxml', JSON.stringify(args));\n",
      );
      await chmod(script, 0o755);
      process.env.PATH = `${bin}${delimiter}${originalPath}`;
      const server = createOmrServer();
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/convert`, {
          method: 'POST',
          body: PDF,
        });
        expect(res.status).toBe(200);
        const args = JSON.parse(await res.text());
        expect(args.slice(0, 5)).toEqual([
          '-batch',
          '-constant',
          'org.audiveris.omr.image.ImageLoading.pdfResolution=400',
          '-export',
          '-output',
        ]);
        expect(args[6]).toMatch(/input\.pdf$/);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    } finally {
      process.env.PATH = originalPath;
      await rm(bin, { recursive: true, force: true });
    }
  });
});

describe('readZip / writeZip', () => {
  const files = {
    'META-INF/container.xml': '<container/>',
    'score.xml': satb,
    'sheet#1/BINARY.png': Buffer.from([0, 1, 2, 255]),
  };
  const asText = (map) =>
    Object.fromEntries(
      [...map].map(([name, data]) => [name, Buffer.from(data).toString('latin1')]),
    );
  const expected = asText(Object.entries(files));

  it.each([
    ['deflated', false],
    ['stored', true],
  ])('reads %s entries in order', (_, store) => {
    const entries = readZip(zipOf(files, { store }));
    expect([...entries.keys()]).toEqual(Object.keys(files));
    expect(asText(entries)).toEqual(expected);
  });

  it('round-trips through writeZip, and fflate reads what writeZip wrote', () => {
    const zip = writeZip(new Map(Object.entries(files).map(([k, v]) => [k, Buffer.from(v)])));
    expect([...readZip(zip).keys()]).toEqual(Object.keys(files));
    expect(asText(readZip(zip))).toEqual(expected);
    const third = unzipSync(new Uint8Array(zip));
    expect(Object.keys(third)).toEqual(Object.keys(files));
    expect(asText(Object.entries(third))).toEqual(expected);
  });

  it('writes empty entries and a mimetype entry stored, others deflated', () => {
    const zip = writeZip([
      ['mimetype', Buffer.from('application/vnd.recordare.musicxml')],
      ['empty/', Buffer.alloc(0)],
      ['score.xml', Buffer.from(satb)],
    ]);
    const methods = [];
    for (let i = 0; i + 4 <= zip.length; i++) {
      if (zip.readUInt32LE(i) === 0x04034b50) methods.push(zip.readUInt16LE(i + 8));
    }
    expect(methods).toEqual([0, 0, 8]);
    expect(readZip(zip).get('mimetype').toString()).toBe('application/vnd.recordare.musicxml');
  });

  it('takes sizes from the central directory (local header sizes zeroed, as with data descriptors)', () => {
    const { zip, offsets } = makeZip(files);
    for (const { local } of Object.values(offsets)) {
      zip.writeUInt16LE(zip.readUInt16LE(local + 6) | 0x08, local + 6);
      zip.fill(0, local + 14, local + 26);
    }
    expect(asText(readZip(zip))).toEqual(expected);
  });

  const broken = {
    truncated: () => zipOf(files).subarray(0, 60),
    'truncated end record': () => {
      const zip = zipOf(files);
      return zip.subarray(0, zip.length - 4);
    },
    garbage: () => Buffer.from('PK\u0003\u0004 not really a zip at all, just some text'),
    'bad local signature': () => {
      const { zip, offsets } = makeZip(files);
      zip.writeUInt32LE(0x12345678, offsets['score.xml'].local);
      return zip;
    },
    'bad central signature': () => {
      const { zip, offsets } = makeZip(files);
      zip.writeUInt32LE(0x12345678, offsets['score.xml'].central);
      return zip;
    },
    'zip64 size marker': () => {
      const { zip, offsets } = makeZip(files);
      zip.writeUInt32LE(0xffffffff, offsets['score.xml'].central + 24);
      return zip;
    },
    'zip64 end record marker': () => {
      const { zip, eocd } = makeZip(files);
      zip.writeUInt32LE(0xffffffff, eocd + 16);
      return zip;
    },
    encrypted: () => {
      const { zip, offsets } = makeZip(files);
      zip.writeUInt16LE(1, offsets['score.xml'].central + 8);
      return zip;
    },
    'compression method 12': () => {
      const { zip, offsets } = makeZip(files);
      zip.writeUInt16LE(12, offsets['score.xml'].central + 10);
      return zip;
    },
    'entry over 64 MB': () => {
      const { zip, offsets } = makeZip(files);
      zip.writeUInt32LE(64 * 1024 * 1024 + 1, offsets['score.xml'].central + 24);
      return zip;
    },
    'wrong CRC': () => {
      const { zip, offsets } = makeZip(files);
      zip.writeUInt32LE(0, offsets['score.xml'].central + 16);
      return zip;
    },
  };
  it.each(Object.keys(broken))('throws on: %s', (name) => {
    expect(() => readZip(broken[name]())).toThrow();
  });
});

describe('readPartLabels', () => {
  it('reads the notes fixture: "S. A." and "T. B.", two lines each', () => {
    expect(readPartLabels(sheetFixture)).toEqual([
      { label: 'S. A.', lineCount: 2 },
      { label: 'T. B.', lineCount: 2 },
    ]);
  });

  it.each(['satb', 'btas', 'asbt'])(
    'orders lines by bounds y, whatever the order (%s)',
    (order) => {
      expect(readPartLabels(sheet(satbSystem(order))).map((p) => p.label)).toEqual([
        'S. A.',
        'T. B.',
      ]);
    },
  );

  it('orders words by bounds x: "Sop." at 300 and "I" at 380, listed in reverse', () => {
    const xml = sheet(
      system(
        part(1, 1),
        sentence(1, 1, 900) + word(3, 'I', 380) + word(2, 'Sop.', 300),
        contains(1, 3) + contains(1, 2),
      ),
    );
    expect(readPartLabels(xml)).toEqual([{ label: 'Sop. I', lineCount: 1 }]);
  });

  it('ignores later systems, other roles, words without containment and empty lines', () => {
    const later = system(
      part(1, 3),
      sentence(90, 3, 10) + word(91, 'Late'),
      contains(90, 91),
    ).replace('id="1"', 'id="2"');
    const xml = sheet(
      system(
        part(1, 1),
        sentence(1, 1, 900) +
          word(2, 'S.') +
          sentence(3, 1, 990) +
          word(4, 'A.') +
          sentence(5, 1, 950, 'Lyrics') +
          word(6, 'la') +
          sentence(7, 1, 800) +
          word(8, 'X') +
          sentence(9, 1, 700),
        contains(1, 2) +
          contains(3, 4) +
          contains(5, 6) +
          '<relation source="7" target="8"><support/></relation>',
      ),
      later,
    );
    expect(readPartLabels(xml)).toEqual([{ label: 'S. A.', lineCount: 2 }]);
  });

  it('collects lines from every staff of a part', () => {
    const xml = sheet(
      system(
        part(1, 1, 2) + part(2, 3),
        sentence(1, 2, 1600) +
          word(2, 'Pno.') +
          sentence(3, 1, 900) +
          word(4, 'Piano') +
          sentence(5, 3, 2000) +
          word(6, 'B.'),
        contains(1, 2) + contains(3, 4) + contains(5, 6),
      ),
    );
    expect(readPartLabels(xml)).toEqual([
      { label: 'Piano Pno.', lineCount: 2 },
      { label: 'B.', lineCount: 1 },
    ]);
  });

  it('takes elements only at their documented places, and skips comments, PIs and CDATA', () => {
    const xml = sheet(
      system(
        part(1, 1) + '<other><part id="9"><staff id="1"/></part></other>',
        '<!-- <sentence role="PartName" staff="1" id="70"> -->' +
          '<?pi <word value="no" id="71"/> ?>' +
          '<![CDATA[ <sentence role="PartName" staff="1" id="72"/> ]]>' +
          sentence(1, 1, 900) +
          word(2, 'S.') +
          sentence(3, 1, 990) +
          word(4, 'A.'),
        contains(1, 2) +
          contains(3, 4) +
          '<x><relation source="1" target="4"><containment/></relation></x>',
      ),
    );
    expect(readPartLabels(xml)).toEqual([{ label: 'S. A.', lineCount: 2 }]);
  });

  it('unescapes word values', () => {
    const xml = sheet(
      system(
        part(1, 1),
        sentence(1, 1, 9) + word(2, 'R&amp;B') + sentence(3, 1, 99) + word(4, '&#x41;.'),
        contains(1, 2) + contains(3, 4),
      ),
    );
    expect(readPartLabels(xml)).toEqual([{ label: 'R&B A.', lineCount: 2 }]);
  });

  it('throws when the first page has no system', () => {
    expect(() => readPartLabels('<sheet><page id="1"></page></sheet>')).toThrow();
    expect(() => readPartLabels('<sheet/>')).toThrow();
  });
});

describe('applyPartLabels', () => {
  const two = [
    { label: 'S. A.', lineCount: 2 },
    { label: 'T. B.', lineCount: 2 },
  ];

  it('replaces part-name and part-abbreviation, keeping every other byte', () => {
    expect(applyPartLabels(satb, two)).toBe(relabelled);
  });

  it('inserts a missing part-abbreviation right after </part-name>', () => {
    const noAbbr = satb.replace(/\n\s*<part-abbreviation>[^<]*<\/part-abbreviation>/g, '');
    expect(noAbbr).not.toContain('part-abbreviation');
    expect(applyPartLabels(noAbbr, two)).toBe(
      noAbbr
        .replace(
          '<part-name>A.</part-name>',
          '<part-name>S. A.</part-name><part-abbreviation>S. A.</part-abbreviation>',
        )
        .replace(
          '<part-name>B.</part-name>',
          '<part-name>T. B.</part-name><part-abbreviation>T. B.</part-abbreviation>',
        ),
    );
  });

  it('leaves a part with one label line as it is', () => {
    const out = applyPartLabels(satb, [{ label: 'A.', lineCount: 1 }, two[1]]);
    expect(out).toBe(satb.replaceAll('>B.</part-', '>T. B.</part-'));
  });

  it('returns undefined when no part qualifies', () => {
    expect(
      applyPartLabels(satb, [
        { label: 'A.', lineCount: 1 },
        { label: 'B.', lineCount: 1 },
      ]),
    ).toBeUndefined();
    expect(applyPartLabels(relabelled, two)).toBeUndefined();
    const spaced = relabelled.replace(
      '<part-name>S. A.</part-name>',
      '<part-name> S. A. </part-name>',
    );
    expect(applyPartLabels(spaced, [two[0], { label: 'T. B.', lineCount: 1 }])).toBeUndefined();
  });

  it('returns undefined when the part counts differ', () => {
    expect(applyPartLabels(satb, [two[0]])).toBeUndefined();
    expect(applyPartLabels(satb, [...two, two[0]])).toBeUndefined();
  });

  it('only touches part-name and part-abbreviation inside part-list', () => {
    const extra = '<score-partwise version="4.0"><part-name>A.</part-name>';
    const xml = satb.replace('<score-partwise version="4.0">', extra);
    expect(applyPartLabels(xml, two)).toBe(
      relabelled.replace('<score-partwise version="4.0">', extra),
    );
  });

  it('matches labels to score-parts by order', () => {
    const swapped = [two[1], two[0]];
    expect(applyPartLabels(satb, swapped)).toBe(
      satb.replaceAll('>A.</part-', '>T. B.</part-').replaceAll('>B.</part-', '>S. A.</part-'),
    );
  });

  it('escapes the label: R&B is written as R&amp;B', () => {
    const out = applyPartLabels(satb, [{ label: 'R&B <1>', lineCount: 2 }, two[1]]);
    expect(out).toContain('<part-name>R&amp;B &lt;1&gt;</part-name>');
    expect(out).toContain('<part-abbreviation>R&amp;B &lt;1&gt;</part-abbreviation>');
  });

  it('end to end: an escaped word in the .omr comes out escaped', () => {
    const xml = sheet(
      system(
        part(1, 1) + part(2, 2),
        sentence(1, 1, 9) + word(2, 'R&amp;B') + sentence(3, 1, 99) + word(4, 'A.'),
        contains(1, 2) + contains(3, 4),
      ),
    );
    expect(applyPartLabels(satb, readPartLabels(xml))).toContain(
      '<part-name>R&amp;B A.</part-name>',
    );
  });
});

describe('relabel', () => {
  let dir;
  let warn;
  const omrWith = (sheetXml) =>
    zipOf({
      'book.xml': bookFixture,
      ...(sheetXml === undefined ? {} : { 'sheet#1/sheet#1.xml': sheetXml }),
    });
  const mxlOf = (score) =>
    zipOf({
      'META-INF/container.xml':
        '<container><rootfiles><rootfile full-path="s/score.xml"/></rootfiles></container>',
      'other.xml': '<other/>',
      's/score.xml': score,
    });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'omr-relabel-'));
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(async () => {
    warn.mockRestore();
    await rm(dir, { recursive: true, force: true });
  });

  it('does nothing without input.omr', async () => {
    const bytes = mxlOf(satb);
    expect(await relabel(dir, join(dir, 'x.mxl'), bytes)).toBe(bytes);
    expect(warn).not.toHaveBeenCalled();
  });

  it('rewrites the container rootfile in an .mxl, keeping entry order and other entries', async () => {
    await writeFile(join(dir, 'input.omr'), omrWith(sheetFixture));
    const out = await relabel(dir, join(dir, 'x.mxl'), mxlOf(satb));
    const entries = unzipSync(new Uint8Array(out));
    expect(Object.keys(entries)).toEqual(['META-INF/container.xml', 'other.xml', 's/score.xml']);
    expect(Buffer.from(entries['s/score.xml']).toString()).toBe(relabelled);
    expect(Buffer.from(entries['other.xml']).toString()).toBe('<other/>');
  });

  it('without a container rootfile, rewrites the first non-META-INF .xml', async () => {
    await writeFile(join(dir, 'input.omr'), omrWith(sheetFixture));
    const bytes = zipOf({ 'META-INF/container.xml': '<container/>', 'a.musicxml': satb });
    const out = readZip(await relabel(dir, join(dir, 'x.mxl'), bytes));
    expect(out.get('a.musicxml').toString()).toBe(relabelled);
  });

  it('rewrites plain MusicXML text', async () => {
    await writeFile(join(dir, 'input.omr'), omrWith(sheetFixture));
    const out = await relabel(dir, join(dir, 'x.musicxml'), Buffer.from(satb));
    expect(out.toString()).toBe(relabelled);
  });

  const twoPartsOneLine = sheet(
    system(
      part(1, 1) + part(2, 2),
      sentence(1, 1, 9) + word(2, 'A.') + sentence(3, 2, 99) + word(4, 'B.'),
      contains(1, 2) + contains(3, 4),
    ),
  );
  const fallbacks = {
    'input.omr is garbage': [Buffer.from('garbage'), mxlOf(satb)],
    'input.omr is truncated': [omrWith(sheetFixture).subarray(0, 50), mxlOf(satb)],
    'no sheet#1/sheet#1.xml': [omrWith(undefined), mxlOf(satb)],
    'no system': [omrWith('<sheet><page id="1"/></sheet>'), mxlOf(satb)],
    'malformed sheet xml': [omrWith('<sheet><page><system><part></system>'), mxlOf(satb)],
    'part counts differ': [omrWith(sheet(satbSystem().replace(part(2, 2), ''))), mxlOf(satb)],
    'no part qualifies': [omrWith(twoPartsOneLine), mxlOf(satb)],
    'the .mxl is not a zip': [omrWith(sheetFixture), Buffer.from('B-MXL')],
    'the .mxl has no score entry': [
      omrWith(sheetFixture),
      zipOf({ 'META-INF/container.xml': '<c/>' }),
    ],
    'the score is not UTF-8': [omrWith(sheetFixture), mxlOf(Buffer.from([0x3c, 0xff, 0xfe, 0x3e]))],
  };
  it.each(Object.keys(fallbacks))(
    'returns the bytes unchanged and warns once when %s',
    async (name) => {
      const [omr, bytes] = fallbacks[name];
      await writeFile(join(dir, 'input.omr'), omr);
      expect(await relabel(dir, join(dir, 'x.mxl'), bytes)).toBe(bytes);
      expect(warn).toHaveBeenCalledTimes(1);
    },
  );
});

describe('HTTP: staff labels through the fake converter', () => {
  let tempRoot;
  let originalTmp;
  let server;
  let warn;

  beforeAll(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'omr-labels-'));
    originalTmp = process.env.TMPDIR;
    process.env.TMPDIR = tempRoot;
  });
  afterAll(async () => {
    if (originalTmp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = originalTmp;
    await rm(tempRoot, { recursive: true, force: true });
  });
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(async () => {
    warn.mockRestore();
    if (server) await new Promise((resolve) => server.close(resolve));
    server = undefined;
  });

  async function convert(mode) {
    server = createOmrServer({ command: fake(mode) });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/convert`, {
      method: 'POST',
      body: PDF,
    });
    return { res, body: Buffer.from(await res.arrayBuffer()) };
  }

  it('omr: a valid .mxl with "S. A." / "T. B.", everything else unchanged', async () => {
    const { res, body } = await convert('omr');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(MXL);
    const entries = unzipSync(new Uint8Array(body));
    expect(Object.keys(entries)).toEqual(['META-INF/container.xml', 'input.xml']);
    expect(Buffer.from(entries['input.xml']).toString()).toBe(relabelled);
    expect(readZip(body).get('input.xml').toString()).toBe(relabelled);
    expect(warn).not.toHaveBeenCalled();
    expect(await readdir(tempRoot)).toEqual([]);
  });

  it('omr-bad: the converter .mxl, byte for byte', async () => {
    const { res, body } = await convert('omr-bad');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(MXL);
    const original = readZip(body);
    expect(original.get('input.xml').toString()).toBe(satb);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await readdir(tempRoot)).toEqual([]);
  });

  it('omr-xml: plain MusicXML output is rewritten and sent as text', async () => {
    const { res, body } = await convert('omr-xml');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(MUSICXML);
    expect(body.toString()).toBe(relabelled);
    expect(await readdir(tempRoot)).toEqual([]);
  });
});
