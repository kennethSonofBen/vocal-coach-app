import { strToU8, unzipSync, zipSync, type Unzipped, type Zippable } from 'fflate';
import { decodeText } from './decodeText.ts';
import { ScoreParseError } from './errors.ts';
import { isZip } from './loadScoreFile.ts';
import { musicXmlPath } from './unzip.ts';

/** A MusicXML file opened for editing: its document, and for a zip (`.mxl`) its entries. */
export interface MusicXmlSource {
  doc: Document;
  /** Set for a zip file: every entry, and the path of the score entry among them. */
  zip?: { files: Unzipped; path: string };
}

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';
const MIMETYPE = 'mimetype';

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0 || !doc.documentElement) {
    throw new ScoreParseError('This file is not a valid MusicXML file.');
  }
  return doc;
}

/** Opens a `.mxl` or plain MusicXML file as a DOM document. Throws `ScoreParseError`. */
export function readMusicXmlFile(bytes: Uint8Array): MusicXmlSource {
  if (!isZip(bytes)) return { doc: parseXml(decodeText(bytes)) };
  let files: Unzipped;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new ScoreParseError('This file is not a valid .mxl file.');
  }
  const path = musicXmlPath(files);
  if (!path) throw new ScoreParseError('This .mxl file contains no MusicXML score.');
  return { doc: parseXml(decodeText(files[path])), zip: { files, path } };
}

/**
 * Serialized XML with a UTF-8 declaration in front. jsdom's serializer drops the original
 * declaration and Chromium's keeps it (with its old encoding), so any leading one is replaced.
 */
export function withXmlDeclaration(serialized: string): string {
  return XML_DECLARATION + serialized.replace(/^\s*<\?xml\s[^?]*\?>\s*/, '');
}

/** The document as UTF-8 text with one XML declaration. */
export function serializeMusicXml(doc: Document): string {
  return withXmlDeclaration(new XMLSerializer().serializeToString(doc));
}

/**
 * Writes `doc` in the source's format: plain MusicXML stays plain; a zip is re-zipped with every
 * other entry kept, its score entry replaced, and a `mimetype` entry (if any) first and stored.
 */
export function writeMusicXmlFile(source: MusicXmlSource, doc: Document): Uint8Array {
  const xml = strToU8(serializeMusicXml(doc));
  if (!source.zip) return xml;
  const { files, path } = source.zip;
  const entries: Zippable = {};
  if (MIMETYPE in files) entries[MIMETYPE] = [files[MIMETYPE], { level: 0 }];
  for (const [name, data] of Object.entries(files)) {
    if (name !== MIMETYPE) entries[name] = name === path ? xml : data;
  }
  return zipSync(entries);
}
