// VC-053: joining borrowed syllables changes lyric text only. For every fixture, every part and
// voice after `splitVoiceParts` and `unrollScore`, the notes (without lyrics) and the breath
// spans equal those computed with the VC-030 matching, kept below as a frozen copy.
import { describe, expect, it } from 'vitest';
import { buildTempoMap } from '../audio/tempoMap.ts';
import { breathPoints } from './breaths.ts';
import { loadScoreFile } from './loadScoreFile.ts';
import { lyricSyllables } from './lyrics.ts';
import { MIN_DONOR_SYLLABLES, SHARE_RATIO, shareLyrics } from './shareLyrics.ts';
import { splitVoiceParts, staffHalfSources, type SourcedNote } from './splitVoices.ts';
import type { Lyric, Measure, Note, Score } from './types.ts';
import { unrollScore } from './unroll.ts';

// ---------------------------------------------------------------------------
// Frozen copy of VC-030's `shareLyrics` (before VC-053): one syllable per exactly matched note,
// syllables with no receiver onset in their window dropped.

interface VoiceNotes {
  notes: Note[];
  sources: Map<Note, Note>;
  count: number;
}

const isSounding = (n: Note) => n.durationQuarter > 0;

function syllableCount(notes: Note[]): number {
  const starts = new Set<number>();
  for (const n of notes) if (isSounding(n) && n.lyrics.length > 0) starts.add(n.startQuarter);
  return starts.size;
}

function voiceNotes(half: SourcedNote[]): VoiceNotes {
  const own = half.map((x) => x.note);
  const sounding = own.filter(isSounding).sort((a, b) => a.startQuarter - b.startQuarter);
  const sources = new Map(half.map((x) => [x.note, x.source]));
  return { notes: sounding, sources, count: syllableCount(own) };
}

const borrows = (receiver: VoiceNotes, donor: VoiceNotes) =>
  donor.count >= MIN_DONOR_SYLLABLES && receiver.count < SHARE_RATIO * donor.count;

function versesOf(notes: Note[]): string[] {
  const verses = new Set<string>();
  for (const n of notes) for (const l of n.lyrics) verses.add(l.verse);
  return [...verses];
}

const measureEnd = (measures: Measure[], note: Note) => {
  const m = measures[note.measureIndex];
  return m ? m.startQuarter + m.durationQuarter : Infinity;
};

type Loan = { target: Note; lyric: Lyric };

function oldMatchLyrics(
  receiver: VoiceNotes,
  donor: VoiceNotes,
  measures: Measure[],
  loans: Loan[],
): void {
  for (const verse of versesOf(donor.notes)) {
    const syllables: { note: Note; lyric: Lyric }[] = [];
    for (const note of donor.notes) {
      const lyric = note.lyrics.find((l) => l.verse === verse);
      if (!lyric) continue;
      if (syllables.at(-1)?.note.startQuarter === note.startQuarter) continue;
      syllables.push({ note, lyric });
    }
    syllables.forEach(({ note, lyric }, i) => {
      const start = note.startQuarter;
      const end = Math.min(
        syllables[i + 1]?.note.startQuarter ?? Infinity,
        measureEnd(measures, note),
      );
      const found = receiver.notes.find((n) => n.startQuarter >= start && n.startQuarter < end);
      if (!found || found.lyrics.some((l) => l.verse === verse)) return;
      const target = receiver.sources.get(found) ?? found;
      if (loans.some((l) => l.target === target && l.lyric.verse === verse)) return;
      const copy: Lyric = { verse: lyric.verse, text: lyric.text };
      if (lyric.syllabic !== undefined) copy.syllabic = lyric.syllabic;
      loans.push({ target, lyric: copy });
    });
  }
}

function oldShareLyrics(score: Score): Score {
  const voices = score.parts.map((part) => staffHalfSources(part)?.map(voiceNotes));
  const loans: Loan[] = [];
  voices.forEach((pair, i) => {
    if (!pair) return;
    const above = voices[i - 1];
    const aboveHalf: 0 | 1 | undefined = above && (above[1].count > above[0].count ? 1 : 0);
    pair.forEach((receiver, k) => {
      const candidates = [
        pair[1 - k],
        above && aboveHalf !== undefined ? above[aboveHalf] : undefined,
      ];
      const donor = candidates.find((d) => d !== undefined && borrows(receiver, d));
      if (donor) oldMatchLyrics(receiver, donor, score.measures, loans);
    });
  });
  const added = new Map<Note, Lyric[]>();
  for (const { target, lyric } of loans) added.set(target, [...(added.get(target) ?? []), lyric]);
  if (added.size === 0) return score;
  return {
    ...score,
    parts: score.parts.map((part) => ({
      ...part,
      notes: part.notes.map((n) => {
        const extra = added.get(n);
        return extra ? { ...n, lyrics: [...n.lyrics, ...extra] } : n;
      }),
    })),
  };
}

// ---------------------------------------------------------------------------

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const load = async (path: string) => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  const bytes = fs.readFileSync(path);
  return loadScoreFile(new File([bytes as BlobPart], path.split('/').pop()!));
};

const FIXTURES = [
  'e2e/fixtures/breaths.musicxml',
  'e2e/fixtures/four-a4.musicxml',
  'e2e/fixtures/hark-herald-scan.mxl',
  'e2e/fixtures/hymn-shared-lyrics.musicxml',
  'e2e/fixtures/repeat-a4.musicxml',
  'e2e/fixtures/satb-two-staves.musicxml',
  'e2e/fixtures/two-parts.mxl',
  'e2e/fixtures/two-voices.musicxml',
  'src/score/fixtures/two-parts.musicxml',
];

/** Per performed part: its notes with lyrics emptied, and its breath spans. */
function shape(score: Score) {
  const performed = unrollScore(splitVoiceParts(score));
  const map = buildTempoMap(performed.tempos);
  return performed.parts.map((p) => {
    const syllables = lyricSyllables(p.notes, performed.measures);
    return {
      name: p.name,
      notes: p.notes.map((n) => ({ ...n, lyrics: [] })),
      breaths: breathPoints(p.notes, performed.measures, syllables, map).map((b) => [
        b.source,
        b.fromQuarter,
        b.toQuarter,
      ]),
    };
  });
}

describe('VC-053 nothing but lyric text changes', () => {
  it.each(FIXTURES)('%s: notes and breath spans as with the VC-030 matching', async (path) => {
    const score = await load(path);
    expect(shape(shareLyrics(score))).toEqual(shape(oldShareLyrics(score)));
  });
});
