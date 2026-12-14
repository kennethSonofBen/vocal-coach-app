import { decodeText } from './decodeText.ts';
import { parseMusicXml } from './parseMusicXml.ts';
import type { Score } from './types.ts';
import { extractMusicXmlFromMxl } from './unzip.ts';

/** True if the bytes start with a zip local file header (`PK\x03\x04`). */
export function isZip(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

/** File name without its last extension: "Ave Verum.mxl" → "Ave Verum". */
export function stripExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Loads a `.musicxml`, `.xml` or `.mxl` file. The format is detected from the bytes. */
export async function loadScoreFile(file: Blob & { name: string }): Promise<Score> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const xml = isZip(bytes) ? await extractMusicXmlFromMxl(bytes) : decodeText(bytes);
  const score = parseMusicXml(xml);
  return score.title ? score : { ...score, title: stripExtension(file.name) };
}
