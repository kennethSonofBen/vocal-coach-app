// VC-052: `lyricLoans` lists exactly the lyrics `shareLyrics` adds, with their donors.
import { describe, expect, it } from 'vitest';
import hymnXml from '../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import twoVoicesXml from '../../e2e/fixtures/two-voices.musicxml?raw';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import { loadScoreFile } from './loadScoreFile.ts';
import { parseMusicXml } from './parseMusicXml.ts';
import { lyricLoans, shareLyrics, type LyricLoan } from './shareLyrics.ts';
import type { Score } from './types.ts';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const loadHark = async () => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  const bytes = fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl');
  return loadScoreFile(new File([bytes as BlobPart], 'hark-herald-scan.mxl'));
};

/** Loans counted per receiving written part and voice, donor and verse. */
function summary(score: Score, loans: LyricLoan[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { target, lyric, donor } of loans) {
    const partIndex = score.parts.findIndex((p) => p.notes.includes(target));
    const key = `part ${partIndex} voice ${target.voice} <- part ${donor.partIndex} half ${donor.half}, verse ${lyric.verse}`;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

/** `shareLyrics` rebuilt from the loans: each target gets its loans' lyrics appended. */
function applyLoans(score: Score, loans: LyricLoan[]): Score {
  return {
    ...score,
    parts: score.parts.map((part) => ({
      ...part,
      notes: part.notes.map((n) => {
        const extra = loans.filter((l) => l.target === n).map((l) => l.lyric);
        return extra.length > 0 ? { ...n, lyrics: [...n.lyrics, ...extra] } : n;
      }),
    })),
  };
}

describe('VC-052 lyricLoans', () => {
  it('hymn-shared: Soprano, Tenor and Bass borrow from Alto (part 0, lower half)', () => {
    const score = parseMusicXml(hymnXml);
    expect(summary(score, lyricLoans(score))).toEqual({
      'part 0 voice 1 <- part 0 half 1, verse 1': 5,
      'part 0 voice 1 <- part 0 half 1, verse 2': 6,
      'part 1 voice 1 <- part 0 half 1, verse 1': 5,
      'part 1 voice 1 <- part 0 half 1, verse 2': 5,
      'part 1 voice 2 <- part 0 half 1, verse 1': 6,
      'part 1 voice 2 <- part 0 half 1, verse 2': 6,
    });
  });

  it('satb-two-staves: Alto borrows from Soprano, Bass from Tenor (the upper halves)', () => {
    const score = parseMusicXml(satbXml);
    expect(summary(score, lyricLoans(score))).toEqual({
      'part 0 voice 2 <- part 0 half 0, verse 1': 7,
      'part 1 voice 2 <- part 1 half 0, verse 1': 8,
    });
  });

  it('Hark: only the lower staff borrows, all from Alto (part 0, lower half), in five verses', async () => {
    const score = await loadHark();
    const loans = lyricLoans(score);
    expect(loans.every((l) => l.donor.partIndex === 0 && l.donor.half === 1)).toBe(true);
    expect(loans.every((l) => score.parts[1].notes.includes(l.target))).toBe(true);
    expect(summary(score, loans)).toEqual({
      'part 1 voice 1 <- part 0 half 1, verse 1': 65,
      'part 1 voice 1 <- part 0 half 1, verse 2': 52,
      'part 1 voice 1 <- part 0 half 1, verse 3': 54,
      'part 1 voice 1 <- part 0 half 1, verse 4': 52,
      'part 1 voice 1 <- part 0 half 1, verse 5': 54,
      'part 1 voice 2 <- part 0 half 1, verse 1': 16,
      'part 1 voice 2 <- part 0 half 1, verse 2': 12,
      'part 1 voice 2 <- part 0 half 1, verse 3': 13,
      'part 1 voice 2 <- part 0 half 1, verse 4': 12,
      'part 1 voice 2 <- part 0 half 1, verse 5': 13,
    });
  });

  it('is empty when nothing is shared', () => {
    for (const xml of [twoPartsXml, twoVoicesXml]) {
      expect(lyricLoans(parseMusicXml(xml))).toEqual([]);
    }
  });

  it('lists exactly what shareLyrics adds (same output when applied)', async () => {
    for (const score of [parseMusicXml(hymnXml), parseMusicXml(satbXml), await loadHark()]) {
      const loans = lyricLoans(score);
      expect(new Set(loans.map((l) => l.target)).size).toBeGreaterThan(0);
      expect(applyLoans(score, loans)).toEqual(shareLyrics(score));
    }
  });
});
