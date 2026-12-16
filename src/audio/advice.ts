// Advice on a finished run (VC-029). Pure: a run report with its sung trace in, per-note
// metrics and up to two short tips out. Rule-based; thresholds are documented in the spec.
import { midiToNoteName } from './notes.ts';
import type { RunReport } from './runSummary.ts';
import type { ScoringTarget } from './scoring.ts';
import { quarterToSeconds } from './tempoMap.ts';
import type { TracePoint } from './lane.ts';

export type SteadinessKind = 'steady' | 'sag' | 'rise' | 'wobble';

export interface Steadiness {
  kind: SteadinessKind;
  /** Median cents of the window's second half minus its first half. */
  drift: number;
  /** Population standard deviation of the intonation cents. */
  spread: number;
}

export interface TargetAnalysis {
  targetIndex: number;
  /** The target midi nearest the median sung pitch. */
  midi: number;
  /** Median cents of the intonation frames; undefined with fewer than 3 of them. */
  centsMedian?: number;
  /** Seconds from the target's start to the first frame within 50 cents; undefined when the
   * entry can't be measured (short note, held repeated pitch) or was never reached. */
  entryDelaySec?: number;
  /** Only for long notes. */
  steadiness?: Steadiness;
}

export interface RunAnalysis {
  targets: TargetAnalysis[];
}

export type AdviceId =
  | 'too-short'
  | 'latency'
  | 'high-flat'
  | 'high-sharp'
  | 'flat'
  | 'sharp'
  | 'late'
  | 'long-sag'
  | 'long-rise'
  | 'long-wobble'
  | 'clean'
  | 'no-pattern';

export interface Advice {
  id: AdviceId;
  text: string;
}

export const ADVICE_TEMPLATES: Record<AdviceId, string> = {
  'too-short': 'Too few notes were scored to spot a pattern. Sing a longer stretch for advice.',
  latency:
    'Almost every note started about {ms} ms late. If you sang on time, press Measure latency in This run.',
  'high-flat':
    'High notes (from {note} up) were {c} cents flat. Breathe deeper before them and aim above the note.',
  'high-sharp':
    "High notes (from {note} up) were {c} cents sharp. Don't push: keep them light and aim a little lower.",
  flat: 'Your notes were {c} cents flat on average. Aim each note a little higher and keep the breath flowing.',
  sharp:
    'Your notes were {c} cents sharp on average. Relax your throat and aim each note a little lower.',
  late: '{n} of {m} notes started late. Breathe in before the beat so each note starts on time.',
  'long-sag':
    '{n} of {m} long notes sagged flat. Keep your breath support going to the end of each note.',
  'long-rise': '{n} of {m} long notes crept sharp. Ease off the push as you hold them.',
  'long-wobble': '{n} of {m} long notes wobbled. Hold them on a slow, steady stream of breath.',
  clean: 'Every note hit and nothing stood out. Try it at a faster tempo next.',
  'no-pattern': 'No clear pattern in the misses. Loop the missed bars and sing them slowly first.',
};

/** Fills `{name}` placeholders of a template. */
export function fillAdvice(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}

/** Float noise allowance for threshold comparisons (cents and seconds). */
const EPS = 1e-9;
const atMost = (value: number, limit: number) => value <= limit + EPS;
const atLeast = (value: number, limit: number) => value >= limit - EPS;

/** Intonation ignores frames more than this far off (wrong notes, octave errors). */
const INTONATION_MAX_CENTS = 100;
const MIN_INTONATION_FRAMES = 3;
const ENTRY_MIN_TARGET_SEC = 0.3;
const ENTRY_ON_PITCH_CENTS = 50;
const LONG_MIN_WINDOW_SEC = 1;
const LONG_MIN_FRAMES = 10;
const DRIFT_CENTS = 30;
const SPREAD_CENTS = 50;
const MIN_SCORABLE = 4;
const MIN_MEASURED_ENTRIES = 4;
const LATE_SEC = 0.2;
const TENDENCY_CENTS = 20;
const HIGH_MIN_RANGE = 5;
const HIGH_MIN_COUNT = 3;
const MIN_INTONATION_TARGETS = 4;
const MIN_LONG_NOTES = 2;
const MAX_TIPS = 2;

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length;

function populationStdDev(values: readonly number[]): number {
  const m = mean(values);
  return Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
}

const nearest = (midis: readonly number[], pitch: number) =>
  midis.reduce((best, m) => (Math.abs(pitch - m) < Math.abs(pitch - best) ? m : best));

const centsFrom = (midis: readonly number[], pitch: number) =>
  (pitch - nearest(midis, pitch)) * 100;

const sameMidis = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((m, i) => m === b[i]);

export function steadinessKind(drift: number, spread: number): SteadinessKind {
  if (atMost(drift, -DRIFT_CENTS)) return 'sag';
  if (atLeast(drift, DRIFT_CENTS)) return 'rise';
  if (atLeast(spread, SPREAD_CENTS)) return 'wobble';
  return 'steady';
}

type Voiced = TracePoint & { midi: number };

function analyseTarget(
  targets: readonly ScoringTarget[],
  index: number,
  trace: readonly TracePoint[],
  toSec: (quarter: number) => number,
): TargetAnalysis {
  const target = targets[index];
  const window = trace.filter(
    (p): p is Voiced =>
      p.midi !== null && target.judgeFromQuarter <= p.quarter && p.quarter < target.judgeToQuarter,
  );
  const intonation = window.filter(
    (p) => Math.abs(centsFrom(target.midis, p.midi)) <= INTONATION_MAX_CENTS,
  );
  const cents = intonation.map((p) => centsFrom(target.midis, p.midi));

  const midi =
    target.midis.length === 1 || intonation.length === 0
      ? target.midis[0]
      : nearest(target.midis, median(intonation.map((p) => p.midi)));

  const analysis: TargetAnalysis = { targetIndex: index, midi };
  if (intonation.length >= MIN_INTONATION_FRAMES) analysis.centsMedian = median(cents);

  const previous = targets[index - 1];
  const startSec = toSec(target.startQuarter);
  const entryVisible =
    !previous ||
    previous.endQuarter < target.startQuarter ||
    !sameMidis(previous.midis, target.midis);
  if (atLeast(toSec(target.endQuarter) - startSec, ENTRY_MIN_TARGET_SEC) && entryVisible) {
    const entry = trace.find(
      (p) =>
        p.midi !== null &&
        target.startQuarter <= p.quarter &&
        p.quarter < target.endQuarter &&
        Math.abs(centsFrom(target.midis, p.midi)) <= ENTRY_ON_PITCH_CENTS,
    );
    if (entry) analysis.entryDelaySec = toSec(entry.quarter) - startSec;
  }

  const windowSec = toSec(target.judgeToQuarter) - toSec(target.judgeFromQuarter);
  if (atLeast(windowSec, LONG_MIN_WINDOW_SEC) && intonation.length >= LONG_MIN_FRAMES) {
    const middle = (target.judgeFromQuarter + target.judgeToQuarter) / 2;
    const first = intonation
      .filter((p) => p.quarter < middle)
      .map((p) => centsFrom(target.midis, p.midi));
    const second = intonation
      .filter((p) => p.quarter >= middle)
      .map((p) => centsFrom(target.midis, p.midi));
    // With every frame in one half there is nothing to compare: no drift.
    const drift = first.length > 0 && second.length > 0 ? median(second) - median(first) : 0;
    const spread = populationStdDev(cents);
    analysis.steadiness = { kind: steadinessKind(drift, spread), drift, spread };
  }
  return analysis;
}

/** Per-target metrics of a run; undefined when the report has no sung trace. */
export function analyseRun(report: RunReport): RunAnalysis | undefined {
  const performance = report.performance;
  if (!performance) return undefined;
  const { trace, map, rate } = performance;
  const toSec = (quarter: number) => quarterToSeconds(map, quarter, rate);
  return {
    targets: report.targets.map((_, i) => analyseTarget(report.targets, i, trace, toSec)),
  };
}

const tip = (id: AdviceId, values: Record<string, string | number> = {}): Advice => ({
  id,
  text: fillAdvice(ADVICE_TEMPLATES[id], values),
});

function highNotesTip(targets: readonly TargetAnalysis[]): Advice | undefined {
  const tuned = targets.filter((t) => t.centsMedian !== undefined);
  if (tuned.length === 0) return undefined;
  const midis = tuned.map((t) => t.midi);
  const min = Math.min(...midis);
  const max = Math.max(...midis);
  if (max - min < HIGH_MIN_RANGE) return undefined;
  const threshold = min + ((max - min) * 2) / 3;
  const high = tuned.filter((t) => t.midi >= threshold);
  const others = tuned.filter((t) => t.midi < threshold);
  if (high.length < HIGH_MIN_COUNT || others.length < HIGH_MIN_COUNT) return undefined;
  const highMean = mean(high.map((t) => t.centsMedian!));
  const othersMean = mean(others.map((t) => t.centsMedian!));
  const values = {
    note: midiToNoteName(Math.min(...high.map((t) => t.midi))),
    c: Math.round(Math.abs(highMean)),
  };
  if (atMost(highMean, -TENDENCY_CENTS) && atMost(highMean, othersMean - TENDENCY_CENTS)) {
    return tip('high-flat', values);
  }
  if (atLeast(highMean, TENDENCY_CENTS) && atLeast(highMean, othersMean + TENDENCY_CENTS)) {
    return tip('high-sharp', values);
  }
  return undefined;
}

function overallTip(targets: readonly TargetAnalysis[]): Advice | undefined {
  const cents = targets.flatMap((t) => (t.centsMedian === undefined ? [] : [t.centsMedian]));
  if (cents.length < MIN_INTONATION_TARGETS) return undefined;
  const m = mean(cents);
  const c = Math.round(Math.abs(m));
  if (atMost(m, -TENDENCY_CENTS)) return tip('flat', { c });
  if (atLeast(m, TENDENCY_CENTS)) return tip('sharp', { c });
  return undefined;
}

const LONG_IDS = { sag: 'long-sag', rise: 'long-rise', wobble: 'long-wobble' } as const;

function longNotesTip(targets: readonly TargetAnalysis[]): Advice | undefined {
  const long = targets.flatMap((t) => (t.steadiness ? [t.steadiness.kind] : []));
  if (long.length < MIN_LONG_NOTES) return undefined;
  const unsteady = long.filter((k) => k !== 'steady');
  if (unsteady.length < MIN_LONG_NOTES || unsteady.length * 2 < long.length) return undefined;
  const count = (kind: SteadinessKind) => unsteady.filter((k) => k === kind).length;
  // Ties go to the earlier cause: sag, then rise, then wobble.
  const cause = (['sag', 'rise', 'wobble'] as const).reduce((best, k) =>
    count(k) > count(best) ? k : best,
  );
  return tip(LONG_IDS[cause], { n: unsteady.length, m: long.length });
}

/** Up to two tips for a finished run, in a fixed priority; [] without a trace or a score. */
export function adviseRun(report: RunReport): Advice[] {
  const analysis = analyseRun(report);
  const { result } = report;
  if (!analysis || result.scorable === 0) return [];
  if (result.scorable < MIN_SCORABLE) return [tip('too-short')];

  const { targets } = analysis;
  const tips: Advice[] = [];

  const delays = targets.flatMap((t) => (t.entryDelaySec === undefined ? [] : [t.entryDelaySec]));
  const lateCount = delays.filter((d) => atLeast(d, LATE_SEC)).length;
  const enoughEntries = delays.length >= MIN_MEASURED_ENTRIES;
  const medianDelay = delays.length > 0 ? median(delays) : 0;
  const latency =
    enoughEntries && lateCount * 5 >= delays.length * 4 && atLeast(medianDelay, LATE_SEC);
  if (latency) tips.push(tip('latency', { ms: Math.round(medianDelay * 100) * 10 }));

  const high = highNotesTip(targets);
  if (high) tips.push(high);
  const overall = overallTip(targets);
  if (overall) tips.push(overall);

  if (!latency && enoughEntries && lateCount >= 2 && lateCount * 10 >= delays.length * 3) {
    tips.push(tip('late', { n: lateCount, m: delays.length }));
  }

  const long = longNotesTip(targets);
  if (long) tips.push(long);

  if (tips.length === 0) tips.push(tip(result.hits === result.scorable ? 'clean' : 'no-pattern'));
  return tips.slice(0, MAX_TIPS);
}
