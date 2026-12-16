import { unzipSync, type Unzipped } from 'fflate';
import { decodeText } from './decodeText.ts';
import { ScoreParseError } from './errors.ts';

const CONTAINER_PATH = 'META-INF/container.xml';

/** Reads the rootfile path from `META-INF/container.xml`, if there is one. */
function rootfilePath(files: Unzipped): string | undefined {
  const container = files[CONTAINER_PATH];
  if (!container) return undefined;
  const doc = new DOMParser().parseFromString(decodeText(container), 'application/xml');
  const rootfile = doc.getElementsByTagName('rootfile')[0];
  return rootfile?.getAttribute('full-path') ?? undefined;
}

function fallbackPath(files: Unzipped): string | undefined {
  return Object.keys(files).find(
    (name) => !name.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(name),
  );
}

/** The path of the score entry: the container's rootfile if present, else the first
 * `.musicxml`/`.xml` file outside `META-INF/`. */
export function musicXmlPath(files: Unzipped): string | undefined {
  const fromContainer = rootfilePath(files);
  return fromContainer && files[fromContainer] ? fromContainer : fallbackPath(files);
}

/** Extracts the MusicXML text from a compressed `.mxl` file. Throws `ScoreParseError`. */
export async function extractMusicXmlFromMxl(bytes: Uint8Array): Promise<string> {
  let files: Unzipped;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new ScoreParseError('This file is not a valid .mxl file.');
  }
  const path = musicXmlPath(files);
  if (!path) {
    throw new ScoreParseError('This .mxl file contains no MusicXML score.');
  }
  return decodeText(files[path]);
}
