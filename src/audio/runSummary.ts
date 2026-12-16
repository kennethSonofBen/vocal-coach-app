// The end-of-run summary (VC-023): percent, a note-by-note strip and the bars to loop. Pure:
// a run report and the score's measures in, display values out.
import type { Measure } from '../score/types.ts';
import { midiToNoteName } from './notes.ts';
import type { TracePoint } from './lane.ts';
import { measureIndexAt } from './playbackClock.ts';
import type { RunResult, ScoringTarget } from './scoring.ts';
import type { TempoMap } from './tempoMap.ts';

/** What was sung in a run (VC-029): every reading's score position and pitch, unpruned, with
 * the tempo map and rate needed to turn quarters into seconds. */
export interface RunPerformance {
  trace: TracePoint[];
  map: TempoMap;
  rate: number;
}

/** The run-end record: the scorer's result, the run's targets and its range. */
export interface RunReport {
  result: RunResult;
  targets: ScoringTarget[];
  fromQuarter: number;
  toQuarter?: number;
  /** The sung trace for advice (VC-029). */
  performance?: RunPerformance;
}

export type NoteStatus = 'hit' | 'miss' | 'unscored';

export interface SummaryNote {
  targetIndex: number;
  startQuarter: number;
  midis: number[];
  /** Printed bar number of the target's start; undefined without measures. */
  bar?: string;
  status: NoteStatus;
}

/** Printed bar numbers, as typed into From bar and To bar. */
export interface BarSpan {
  from: string;
  to: string;
}

export interface RunSummary {
  percent: number;
  hits: number;
  scorable: number;
  completed: boolean;
  notes: SummaryNote[];
  counts: Record<NoteStatus, number>;
  /** From the earliest to the latest missed target's bar; undefined when nothing was missed. */
  missedBars?: BarSpan;
}

export function summarizeRun(report: RunReport, measures: readonly Measure[]): RunSummary {
  const { result, targets } = report;
  const judged = new Map(result.judgements.map((j) => [j.targetIndex, j.hit]));
  const notes = targets.map((target, targetIndex): SummaryNote => {
    const hit = judged.get(targetIndex);
    return {
      targetIndex,
      startQuarter: target.startQuarter,
      midis: target.midis,
      bar:
        measures.length === 0
          ? undefined
          : measures[measureIndexAt(measures, target.startQuarter)].number,
      status: hit === undefined ? 'unscored' : hit ? 'hit' : 'miss',
    };
  });
  const counts = { hit: 0, miss: 0, unscored: 0 };
  for (const n of notes) counts[n.status]++;
  const missed = notes.filter((n) => n.status === 'miss' && n.bar !== undefined);
  return {
    percent: Math.round(result.ratio * 100),
    hits: result.hits,
    scorable: result.scorable,
    completed: result.completed,
    notes,
    counts,
    missedBars:
      missed.length === 0
        ? undefined
        : { from: missed[0].bar!, to: missed[missed.length - 1].bar! },
  };
}

/** The strip's accessible name. */
export function stripLabel(summary: RunSummary): string {
  const { hit, miss, unscored } = summary.counts;
  const base = `Note by note: ${hit} hit, ${miss} missed`;
  return unscored > 0 ? `${base}, ${unscored} not scored` : base;
}

/** The loop shortcut's label. */
export function loopLabel({ from, to }: BarSpan): string {
  return from === to ? `Loop bar ${from}` : `Loop bars ${from}–${to}`;
}

const STATUS_WORDS: Record<NoteStatus, string> = {
  hit: 'hit',
  miss: 'missed',
  unscored: 'not scored',
};

/** Tooltip of one strip cell, e.g. "Bar 1: A4, missed". */
export function noteTitle(note: SummaryNote): string {
  const names = note.midis.map(midiToNoteName).join(' ');
  const text = `${names}, ${STATUS_WORDS[note.status]}`;
  return note.bar === undefined ? text : `Bar ${note.bar}: ${text}`;
}
