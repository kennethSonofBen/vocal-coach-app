import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ScoreParseError } from './errors.ts';
import fixture from './fixtures/two-parts.musicxml?raw';
import { loadScoreFile } from './loadScoreFile.ts';
import { splitVoiceParts } from './splitVoices.ts';
import { extractMusicXmlFromMxl } from './unzip.ts';

const container = (path: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="${path}" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>`;
const untitled =
  '<score-partwise><part-list><score-part id="P1"><part-name>Solo</part-name></score-part></part-list></score-partwise>';

function file(bytes: Uint8Array | string, name: string) {
  return new File([bytes as BlobPart], name);
}

/** Reads the compression method of the first local file header with the given name. */
function methodOf(zip: Uint8Array, name: string): number {
  const nameBytes = strToU8(name);
  for (let i = 0; i + 30 < zip.length; i++) {
    if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 3 && zip[i + 3] === 4) {
      const nameLen = zip[i + 26] | (zip[i + 27] << 8);
      const entry = zip.subarray(i + 30, i + 30 + nameLen);
      if (nameLen === nameBytes.length && entry.every((b, j) => b === nameBytes[j])) {
        return zip[i + 8] | (zip[i + 9] << 8);
      }
    }
  }
  throw new Error(`entry ${name} not found`);
}

async function rejection(p: Promise<unknown>): Promise<ScoreParseError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ScoreParseError);
    return e as ScoreParseError;
  }
  throw new Error('did not reject');
}

describe('AC mxl: container.xml points at a deflated entry', () => {
  it('returns that entry text', async () => {
    const zip = zipSync({
      'META-INF/container.xml': strToU8(container('score.xml')),
      'other.xml': strToU8('<wrong/>'),
      'score.xml': strToU8(fixture),
    });
    expect(methodOf(zip, 'score.xml')).toBe(8);
    expect(await extractMusicXmlFromMxl(zip)).toBe(fixture);
  });
});

describe('AC mxl: stored entries and subfolders', () => {
  it('reads a stored (method 0) entry', async () => {
    const zip = zipSync(
      {
        'META-INF/container.xml': strToU8(container('score.xml')),
        'score.xml': strToU8('<b/>'),
      },
      { level: 0 },
    );
    expect(methodOf(zip, 'score.xml')).toBe(0);
    expect(await extractMusicXmlFromMxl(zip)).toBe('<b/>');
  });

  it('reads an entry in a subfolder (deflated and stored)', async () => {
    for (const level of [6, 0] as const) {
      const zip = zipSync(
        {
          'META-INF/container.xml': strToU8(container('sub/dir/s.musicxml')),
          'first.xml': strToU8('<wrong/>'),
          'sub/dir/s.musicxml': strToU8('<c/>'),
        },
        { level },
      );
      expect(await extractMusicXmlFromMxl(zip)).toBe('<c/>');
    }
  });

  it('keeps non-ASCII text intact', async () => {
    const zip = zipSync({
      'META-INF/container.xml': strToU8(container('s.xml')),
      's.xml': strToU8('<t>Ré Ünïcödé</t>'),
    });
    expect(await extractMusicXmlFromMxl(zip)).toBe('<t>Ré Ünïcödé</t>');
  });
});

describe('AC mxl: fallback without container.xml', () => {
  it('uses the first .musicxml or .xml entry outside META-INF/', async () => {
    const zip = zipSync({
      'META-INF/x.xml': strToU8('<meta/>'),
      'a.txt': strToU8('x'),
      'c.musicxml': strToU8('<c/>'),
      'd.xml': strToU8('<d/>'),
    });
    expect(await extractMusicXmlFromMxl(zip)).toBe('<c/>');
  });

  it('accepts a .xml entry', async () => {
    const zip = zipSync({ 'readme.txt': strToU8('x'), 'score.xml': strToU8('<s/>') });
    expect(await extractMusicXmlFromMxl(zip)).toBe('<s/>');
  });
});

describe('AC mxl: errors', () => {
  it('bytes that are not a valid zip: "not a valid .mxl file"', async () => {
    const e = await rejection(extractMusicXmlFromMxl(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2])));
    expect(e.message).toContain('not a valid .mxl file');
    const e2 = await rejection(extractMusicXmlFromMxl(new Uint8Array(0)));
    expect(e2.message).toContain('not a valid .mxl file');
  });

  it('a truncated zip (fflate error) is rethrown as ScoreParseError', async () => {
    const zip = zipSync({ 'score.xml': strToU8(fixture) });
    const e = await rejection(extractMusicXmlFromMxl(zip.subarray(0, zip.length - 10)));
    expect(e.message).toContain('not a valid .mxl file');
  });

  it('a zip with no MusicXML entry gives a readable ScoreParseError', async () => {
    const e = await rejection(
      extractMusicXmlFromMxl(
        zipSync({ 'a.txt': strToU8('x'), 'META-INF/only.xml': strToU8('<m/>') }),
      ),
    );
    expect(e.message.length).toBeGreaterThan(0);
    expect(e.message).toMatch(/MusicXML/);
  });
});

describe('AC load: format detected from bytes, not the extension', () => {
  it('loads a .mxl renamed to .xml', async () => {
    const zip = zipSync({
      'META-INF/container.xml': strToU8(container('s.musicxml')),
      's.musicxml': strToU8(fixture),
    });
    const score = await loadScoreFile(file(zip, 'renamed.xml'));
    expect(score.title).toBe('Two Parts');
    expect(score.parts.map((p) => p.name)).toEqual(['Soprano', 'Tenor']);
  });

  it('loads plain MusicXML text even with a .mxl extension', async () => {
    const score = await loadScoreFile(file(fixture, 'plain.mxl'));
    expect(score.parts.map((p) => p.name)).toEqual(['Soprano', 'Tenor']);
  });

  it('loads a .musicxml file', async () => {
    const score = await loadScoreFile(file(fixture, 'x.musicxml'));
    expect(score.title).toBe('Two Parts');
    expect(score.parts[0].notes).toHaveLength(6);
  });

  it('a plain text file rejects with ScoreParseError', async () => {
    const e = await rejection(loadScoreFile(file('just some text', 'notes.txt')));
    expect(e.message).toContain('not a valid MusicXML file');
  });

  it('an empty file rejects with ScoreParseError', async () => {
    await rejection(loadScoreFile(file('', 'empty.xml')));
  });

  it('a broken zip rejects with ScoreParseError', async () => {
    const e = await rejection(
      loadScoreFile(file(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0]), 'broken.mxl')),
    );
    expect(e.message).toContain('not a valid .mxl file');
  });
});

describe('AC load: text decoding with BOM', () => {
  const encode16 = (text: string, bigEndian: boolean) => {
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes[0] = bigEndian ? 0xfe : 0xff;
    bytes[1] = bigEndian ? 0xff : 0xfe;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      bytes[2 + i * 2 + (bigEndian ? 1 : 0)] = c & 0xff;
      bytes[2 + i * 2 + (bigEndian ? 0 : 1)] = c >> 8;
    }
    return bytes;
  };
  const doc =
    '<?xml version="1.0" encoding="UTF-16"?><score-partwise><work><work-title>Café</work-title></work><part-list><score-part id="P1"><part-name>Solo</part-name></score-part></part-list></score-partwise>';

  it('parses UTF-16 LE with a BOM', async () => {
    const score = await loadScoreFile(file(encode16(doc, false), 'x.musicxml'));
    expect(score.title).toBe('Café');
    expect(score.parts.map((p) => p.name)).toEqual(['Solo']);
  });

  it('parses UTF-16 BE with a BOM', async () => {
    const score = await loadScoreFile(file(encode16(doc, true), 'x.musicxml'));
    expect(score.title).toBe('Café');
  });

  it('decodes UTF-8 without a BOM', async () => {
    const utf8 = doc.replace('UTF-16', 'UTF-8');
    const score = await loadScoreFile(file(new TextEncoder().encode(utf8), 'x.xml'));
    expect(score.title).toBe('Café');
  });

  it('decodes UTF-8 with a BOM', async () => {
    const utf8 = new TextEncoder().encode(doc.replace('UTF-16', 'UTF-8'));
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]);
    const score = await loadScoreFile(file(withBom, 'x.xml'));
    expect(score.title).toBe('Café');
  });

  it('decodes a UTF-16 LE entry inside an .mxl', async () => {
    const zip = zipSync({ 'score.xml': encode16(doc, false) });
    const score = await loadScoreFile(file(zip, 'x.mxl'));
    expect(score.title).toBe('Café');
  });
});

describe('AC load: title falls back to the file name without extension', () => {
  it('"Ave Verum.mxl" gives "Ave Verum"', async () => {
    const zip = zipSync({ 'score.xml': strToU8(untitled) });
    expect((await loadScoreFile(file(zip, 'Ave Verum.mxl'))).title).toBe('Ave Verum');
  });

  it('strips only the last extension', async () => {
    expect((await loadScoreFile(file(untitled, 'my.song.musicxml'))).title).toBe('my.song');
  });

  it('a name without an extension is used as is', async () => {
    expect((await loadScoreFile(file(untitled, 'Song'))).title).toBe('Song');
  });

  it('a score title is not replaced by the file name', async () => {
    expect((await loadScoreFile(file(fixture, 'other.musicxml'))).title).toBe('Two Parts');
  });
});

describe('VC-031: a two-staff scan labelled "S. A." / "T. B." gives four SATB parts', () => {
  const note = (step: string, octave: number, voice: number) =>
    `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${voice}</voice><type>quarter</type></note>`;
  const measure = (n: number, upper: [string, number], lower: [string, number]) =>
    `<measure number="${n}">${n === 1 ? '<attributes><divisions>1</divisions></attributes>' : ''}` +
    note(...upper, 1).repeat(2) +
    '<backup><duration>2</duration></backup>' +
    note(...lower, 2).repeat(2) +
    '</measure>';
  const part = (id: string, upper: [string, number], lower: [string, number]) =>
    `<part id="${id}">${[1, 2, 3].map((n) => measure(n, upper, lower)).join('')}</part>`;
  const scan =
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>' +
    '<score-part id="P1"><part-name>S. A.</part-name><part-abbreviation>S. A.</part-abbreviation></score-part>' +
    '<score-part id="P2"><part-name>T. B.</part-name><part-abbreviation>T. B.</part-abbreviation></score-part>' +
    '</part-list>' +
    part('P1', ['C', 5], ['A', 4]) +
    part('P2', ['E', 4], ['C', 3]) +
    '</score-partwise>';

  it('loadScoreFile + splitVoiceParts name the parts Soprano, Alto, Tenor, Bass', async () => {
    const zip = zipSync({
      'META-INF/container.xml': strToU8(container('input.xml')),
      'input.xml': strToU8(scan),
    });
    const score = await loadScoreFile(file(zip, 'scan.mxl'));
    expect(score.parts.map((p) => p.name)).toEqual(['S. A.', 'T. B.']);
    expect(splitVoiceParts(score).parts.map((p) => p.name)).toEqual([
      'Soprano',
      'Alto',
      'Tenor',
      'Bass',
    ]);
  });
});
