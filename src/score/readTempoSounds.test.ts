// VC-044: `readTempoSounds` groups (sounds sharing a position) match `score.tempos` on every
// fixture, so the details editor rewrites exactly the sounds the parser reads as one mark.
import { describe, expect, it } from 'vitest';
import { readMusicXmlFile } from './musicXmlFile.ts';
import { parseMusicXmlDocument, readTempoSounds } from './parseMusicXml.ts';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const fixtures = async () => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
    readdirSync: (path: string) => string[];
  };
  const paths = [
    ...fs.readdirSync('e2e/fixtures').map((f) => `e2e/fixtures/${f}`),
    ...fs.readdirSync('src/score/fixtures').map((f) => `src/score/fixtures/${f}`),
  ].filter((p) => /\.(mxl|musicxml)$/.test(p));
  return paths.map((path) => ({ path, bytes: new Uint8Array(fs.readFileSync(path)) }));
};

describe('readTempoSounds', () => {
  it('groups by position exactly as score.tempos dedupes, on every fixture', async () => {
    const all = await fixtures();
    expect(all.length).toBeGreaterThanOrEqual(9);
    for (const { path, bytes } of all) {
      const { doc } = readMusicXmlFile(bytes);
      const sounds = readTempoSounds(doc);
      const groups: { startQuarter: number; bpm: number }[] = [];
      for (const s of sounds) {
        expect(s.sound.localName, path).toBe('sound');
        expect(Number(s.sound.getAttribute('tempo')), path).toBe(s.bpm);
        if (groups[groups.length - 1]?.startQuarter !== s.startQuarter) {
          groups.push({ startQuarter: s.startQuarter, bpm: s.bpm });
        }
      }
      expect(groups, path).toEqual(parseMusicXmlDocument(doc).tempos);
      expect(sounds.length, path).toBeGreaterThan(0);
    }
  });
});
