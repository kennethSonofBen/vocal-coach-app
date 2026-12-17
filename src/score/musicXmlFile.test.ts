// VC-041: reading a scan's MusicXML as a DOM document and writing it back in the same format.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import fixture from './fixtures/two-parts.musicxml?raw';
import { ScoreParseError } from './errors.ts';
import { isZip, loadScoreFile } from './loadScoreFile.ts';
import { readMusicXmlFile, withXmlDeclaration, writeMusicXmlFile } from './musicXmlFile.ts';
import { musicXmlPath } from './unzip.ts';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const readFixture = async (path: string) => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  return new Uint8Array(fs.readFileSync(path));
};

const CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>`;
const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';

const load = (bytes: Uint8Array, name: string) =>
  loadScoreFile(new File([bytes as BlobPart], name));

describe('musicXmlPath', () => {
  it.each([
    [
      'the container rootfile',
      { 'META-INF/container.xml': CONTAINER, 'score.musicxml': 'x', 'a.xml': 'y' },
      'score.musicxml',
    ],
    [
      'the first .musicxml/.xml outside META-INF without a container',
      { 'META-INF/x.xml': 'x', 'b.xml': 'y' },
      'b.xml',
    ],
    [
      'a fallback when the rootfile is missing',
      { 'META-INF/container.xml': CONTAINER, 'other.xml': 'y' },
      'other.xml',
    ],
    ['nothing when there is no score', { 'readme.txt': 'x' }, undefined],
  ])('finds %s', (_, entries, expected) => {
    const files = Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, strToU8(v)]));
    expect(musicXmlPath(files)).toBe(expected);
  });
});

describe('readMusicXmlFile', () => {
  it('reads plain MusicXML without zip entries', () => {
    const source = readMusicXmlFile(strToU8(fixture));
    expect(source.zip).toBeUndefined();
    expect(source.doc.documentElement.localName).toBe('score-partwise');
  });

  it('reads a zip through its container, keeping every entry', () => {
    const bytes = zipSync({
      mimetype: strToU8('application/vnd.recordare.musicxml'),
      'META-INF/container.xml': strToU8(CONTAINER),
      'score.musicxml': strToU8(fixture),
    });
    const source = readMusicXmlFile(bytes);
    expect(source.zip?.path).toBe('score.musicxml');
    expect(Object.keys(source.zip!.files)).toEqual([
      'mimetype',
      'META-INF/container.xml',
      'score.musicxml',
    ]);
    expect(source.doc.documentElement.localName).toBe('score-partwise');
  });

  it.each([
    ['bad XML', strToU8('<score-partwise><oops></score-partwise>')],
    ['a zip with no score', zipSync({ 'readme.txt': strToU8('x') })],
  ])('throws ScoreParseError on %s', (_, bytes) => {
    expect(() => readMusicXmlFile(bytes)).toThrow(ScoreParseError);
  });
});

describe('withXmlDeclaration', () => {
  it.each([
    ['no declaration (jsdom)', '<!DOCTYPE a><a/>'],
    [
      'the original declaration (Chromium)',
      '<?xml version="1.0" encoding="UTF-8" standalone="no"?><!DOCTYPE a><a/>',
    ],
    [
      'a UTF-16 declaration and a newline',
      '<?xml version="1.0" encoding="UTF-16"?>\n<!DOCTYPE a><a/>',
    ],
  ])('puts one UTF-8 declaration in front of %s', (_, serialized) => {
    expect(withXmlDeclaration(serialized)).toBe(`${DECLARATION}\n<!DOCTYPE a><a/>`);
  });

  it('keeps a processing instruction that is not the declaration', () => {
    expect(withXmlDeclaration('<?xml-stylesheet href="s.css"?><a/>')).toBe(
      `${DECLARATION}\n<?xml-stylesheet href="s.css"?><a/>`,
    );
  });
});

describe('writeMusicXmlFile', () => {
  it('writes plain MusicXML as plain text with a declaration and the doctype', () => {
    const source = readMusicXmlFile(strToU8(fixture));
    const out = writeMusicXmlFile(source, source.doc);
    expect(isZip(out)).toBe(false);
    const text = strFromU8(out);
    expect(text.startsWith(`${DECLARATION}\n`)).toBe(true);
    expect(text).toContain('<!DOCTYPE score-partwise PUBLIC');
  });

  it('re-zips with every other entry kept, mimetype first and stored, the score replaced', () => {
    const extra = new Uint8Array([1, 2, 3, 250]);
    const bytes = zipSync({
      'META-INF/container.xml': strToU8(CONTAINER),
      'score.musicxml': strToU8(fixture),
      'images/cover.png': extra,
      mimetype: strToU8('application/vnd.recordare.musicxml'),
    });
    const source = readMusicXmlFile(bytes);
    source.doc.getElementsByTagName('work-title')[0].textContent = 'Edited';
    const out = writeMusicXmlFile(source, source.doc);
    expect(isZip(out)).toBe(true);
    const files = unzipSync(out);
    expect(Object.keys(files)).toEqual([
      'mimetype',
      'META-INF/container.xml',
      'score.musicxml',
      'images/cover.png',
    ]);
    expect(Array.from(files['images/cover.png'])).toEqual(Array.from(extra));
    expect(strFromU8(files['META-INF/container.xml'])).toBe(CONTAINER);
    expect(strFromU8(files.mimetype)).toBe('application/vnd.recordare.musicxml');
    // The first local header is mimetype's, stored (compression method 0 at offset 8).
    expect(strFromU8(out.subarray(30, 38))).toBe('mimetype');
    expect(out[8] | (out[9] << 8)).toBe(0);
    const xml = strFromU8(files['score.musicxml']);
    expect(xml.startsWith(DECLARATION)).toBe(true);
    expect(xml).toContain('<!DOCTYPE score-partwise');
    expect(xml).toContain('<work-title>Edited</work-title>');
  });

  it('re-zips without a mimetype entry when the scan has none', () => {
    const source = readMusicXmlFile(zipSync({ 'score.musicxml': strToU8(fixture) }));
    expect(Object.keys(unzipSync(writeMusicXmlFile(source, source.doc)))).toEqual([
      'score.musicxml',
    ]);
  });

  it('escapes &, <, quotes and non-ASCII letters, and reads them back unchanged', () => {
    const value = 'Härk & <x> "q" \'s\'';
    const source = readMusicXmlFile(zipSync({ 'score.musicxml': strToU8(fixture) }));
    source.doc.getElementsByTagName('work-title')[0].textContent = value;
    const again = readMusicXmlFile(writeMusicXmlFile(source, source.doc));
    expect(again.doc.getElementsByTagName('work-title')[0].textContent).toBe(value);
  });
});

describe('no-edit round trip gives an equal score', () => {
  it.each([
    ['two-parts.mxl (zip)', 'e2e/fixtures/two-parts.mxl'],
    ['hark-herald-scan.mxl (zip)', 'e2e/fixtures/hark-herald-scan.mxl'],
  ])('%s', async (name, path) => {
    const bytes = await readFixture(path);
    const source = readMusicXmlFile(bytes);
    const out = writeMusicXmlFile(source, source.doc);
    expect(isZip(out)).toBe(true);
    expect(await load(out, name)).toEqual(await load(bytes, name));
  });

  it('two-parts.musicxml (plain)', async () => {
    const bytes = strToU8(fixture);
    const source = readMusicXmlFile(bytes);
    const out = writeMusicXmlFile(source, source.doc);
    expect(isZip(out)).toBe(false);
    expect(await load(out, 'two-parts.musicxml')).toEqual(await load(bytes, 'two-parts.musicxml'));
  });
});
