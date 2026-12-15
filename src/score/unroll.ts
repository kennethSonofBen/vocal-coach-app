import type { Measure, Note, RepeatMarks, Score, TempoMark } from './types.ts';

/** One performed measure: which written measure it plays, and the how-many-th time. */
export interface PerformedStep {
  writtenIndex: number;
  pass: number;
}

/** A volta: measures `start..end` (inclusive) played on the passes in `numbers`. */
interface Ending {
  start: number;
  end: number;
  numbers: number[];
}

/** Voltas that directly follow each other form a group. */
interface EndingGroup {
  endings: Ending[];
  end: number;
}

/** Performed length above which `performedOrder` gives up. */
export function performedLimit(measureCount: number): number {
  return Math.max(1000, 20 * measureCount);
}

function findEndings(marks: (RepeatMarks | undefined)[]): Ending[] {
  const endings: Ending[] = [];
  marks.forEach((m, start) => {
    if (!m?.endingStart) return;
    let end = start;
    for (let k = start; k < marks.length; k++) {
      if (k > start && marks[k]?.endingStart) break;
      if (marks[k]?.endingStop) {
        end = k;
        break;
      }
    }
    endings.push({ start, end, numbers: m.endingStart });
  });
  return endings;
}

function groupEndings(endings: Ending[]): EndingGroup[] {
  const groups: EndingGroup[] = [];
  for (const ending of endings) {
    const last = groups[groups.length - 1];
    if (last && ending.start === last.end + 1) {
      last.endings.push(ending);
      last.end = ending.end;
    } else {
      groups.push({ endings: [ending], end: ending.end });
    }
  }
  return groups;
}

/**
 * The order in which a singer performs the written measures: repeats, voltas, D.C., D.S.,
 * To Coda and Fine applied. Returns `undefined` if the result would exceed the safety limit.
 */
export function performedOrder(measures: Measure[]): PerformedStep[] | undefined {
  const n = measures.length;
  const marks = measures.map((m) => m.marks);
  const limit = performedLimit(n);

  const endings = findEndings(marks);
  const groups = groupEndings(endings);
  /** Ending and group of each measure inside a volta. */
  const endingAt = new Map<number, Ending>();
  const groupAt = new Map<number, EndingGroup>();
  for (const group of groups) {
    for (const ending of group.endings) {
      for (let k = ending.start; k <= ending.end; k++) {
        endingAt.set(k, ending);
        groupAt.set(k, group);
      }
    }
  }

  /** Where the repeat section closed by the backward repeat at `b` starts. */
  const sectionStart = (b: number): number => {
    const group = groupAt.get(b);
    const k = group ? group.endings[0].start : b;
    for (let j = k; j >= 0; j--) {
      if (marks[j]?.forwardRepeat) return j;
      if (j < k && marks[j]?.backwardRepeat) return j + 1;
    }
    return 0;
  };
  /** Last measure that must be passed before the counter of the repeat at `b` is cleared. */
  const counterEnd = (b: number) => groupAt.get(b)?.end ?? b;

  const order: PerformedStep[] = [];
  const played = new Map<number, number>();
  const counters = new Map<number, number>();
  const jumpsTaken = new Set<number>();
  let jumped = false;
  let i = 0;

  while (i >= 0 && i < n) {
    // Arriving at a volta: pick the ending for the current pass.
    const group = groupAt.get(i);
    if (group && endingAt.get(i)?.start === i) {
      let target: Ending | undefined;
      if (jumped) {
        target = group.endings[group.endings.length - 1];
      } else {
        let pass = 1;
        for (const [b, count] of counters) if (groupAt.get(b) === group) pass += count;
        target = group.endings.find((e) => e.numbers.includes(pass));
      }
      const next = target ? target.start : group.end + 1;
      if (next !== i) {
        if (next > group.end) {
          for (const b of [...counters.keys()]) if (groupAt.get(b) === group) counters.delete(b);
        }
        i = next;
        continue;
      }
    }

    const pass = (played.get(i) ?? 0) + 1;
    played.set(i, pass);
    order.push({ writtenIndex: i, pass });
    if (order.length > limit) return undefined;

    const m = marks[i];
    let next = i + 1;
    const backward = m?.backwardRepeat;
    const count = counters.get(i) ?? 0;
    const ending = endingAt.get(i);
    const times = backward
      ? Math.max(backward.times, ending ? Math.max(...ending.numbers) + 1 : 0)
      : 0;

    if (backward && !jumped && count < times - 1) {
      counters.set(i, count + 1);
      next = sectionStart(i);
    } else if (m?.dacapo && !jumpsTaken.has(i)) {
      jumpsTaken.add(i);
      jumped = true;
      next = 0;
    } else if (
      m?.dalsegno !== undefined &&
      !jumpsTaken.has(i) &&
      segnoTarget(marks, m.dalsegno) >= 0
    ) {
      jumpsTaken.add(i);
      jumped = true;
      next = segnoTarget(marks, m.dalsegno);
    } else if (jumped && m?.fine) {
      return order;
    } else if (jumped && m?.tocoda !== undefined) {
      const coda = codaTarget(marks, m.tocoda, i);
      if (coda >= 0) next = coda;
    }

    if (next > i) {
      for (const b of [...counters.keys()]) {
        const end = counterEnd(b);
        if (end >= i && end < next) counters.delete(b);
      }
    }
    i = next;
  }
  return order;
}

/** Index of the segno named `name`, else the first segno, else -1. */
function segnoTarget(marks: (RepeatMarks | undefined)[], name: string): number {
  const named = marks.findIndex((m) => m?.segno === name);
  return named >= 0 ? named : marks.findIndex((m) => m?.segno !== undefined);
}

/** Index of the coda named `name` (after `from` if possible), else the first coda after `from`. */
function codaTarget(marks: (RepeatMarks | undefined)[], name: string, from: number): number {
  const after = (k: number) => k > from;
  const named = marks.map((m, k) => (m?.coda === name ? k : -1)).filter((k) => k >= 0);
  const namedAfter = named.find(after);
  if (namedAfter !== undefined) return namedAfter;
  if (named.length > 0) return named[0];
  return marks.findIndex((m, k) => after(k) && m?.coda !== undefined);
}

function compareNotes(a: Note, b: Note): number {
  return a.startQuarter - b.startQuarter || b.midi - a.midi;
}

function dedupeTempos(tempos: TempoMark[]): TempoMark[] {
  const sorted = tempos
    .map((t, i) => ({ t, i }))
    .sort((a, b) => a.t.startQuarter - b.t.startQuarter || a.i - b.i)
    .map(({ t }) => t);
  return sorted.filter((t, i) => i === 0 || t.startQuarter !== sorted[i - 1].startQuarter);
}

/**
 * Turns a written score into the order it is performed in (see `performedOrder`). Returns the
 * same object when no measure has marks, and the written score when the expansion is too long.
 */
export function unrollScore(score: Score): Score {
  const written = score.measures;
  if (!written.some((m) => m.marks)) return score;
  const order = performedOrder(written);
  if (!order) return score;

  let start = 0;
  const measures: Measure[] = order.map(({ writtenIndex, pass }, index) => {
    const w = written[writtenIndex];
    const measure: Measure = {
      index,
      number: w.number,
      startQuarter: start,
      durationQuarter: w.durationQuarter,
      writtenIndex,
      pass,
    };
    if (w.timeSignature) measure.timeSignature = w.timeSignature;
    start += w.durationQuarter;
    return measure;
  });

  /** End (in written time) up to which a note in performed measure `p` may sound. */
  const allowedEnd = (p: number, noteEnd: number): number => {
    const w = order[p].writtenIndex;
    let end = written[w].startQuarter + written[w].durationQuarter;
    for (let k = 1; noteEnd > end && order[p + k]?.writtenIndex === w + k; k++) {
      const next = written[w + k];
      end = next.startQuarter + next.durationQuarter;
    }
    return end;
  };

  const parts = score.parts.map((part) => {
    const byMeasure = new Map<number, Note[]>();
    for (const note of part.notes) {
      const list = byMeasure.get(note.measureIndex) ?? [];
      list.push(note);
      byMeasure.set(note.measureIndex, list);
    }
    const notes: Note[] = [];
    order.forEach(({ writtenIndex }, p) => {
      const w = written[writtenIndex];
      const shift = measures[p].startQuarter - w.startQuarter;
      // Reached by a jump: a tie that runs into this bar from an earlier written bar was merged
      // into that bar's note, so add the part that sounds here as a continuation (no lyrics).
      if (p > 0 && order[p - 1].writtenIndex !== writtenIndex - 1) {
        for (const note of part.notes) {
          const noteEnd = note.startQuarter + note.durationQuarter;
          if (note.startQuarter < w.startQuarter && noteEnd > w.startQuarter) {
            const end = Math.min(noteEnd, allowedEnd(p, noteEnd));
            notes.push({
              ...note,
              measureIndex: p,
              startQuarter: w.startQuarter + shift,
              durationQuarter: end - w.startQuarter,
              lyrics: [],
            });
          }
        }
      }
      for (const note of byMeasure.get(writtenIndex) ?? []) {
        const noteEnd = note.startQuarter + note.durationQuarter;
        const end = Math.min(noteEnd, allowedEnd(p, noteEnd));
        notes.push({
          ...note,
          measureIndex: p,
          startQuarter: note.startQuarter + shift,
          durationQuarter: end - note.startQuarter,
        });
      }
    });
    return { ...part, notes: notes.sort(compareNotes) };
  });

  const tempoAt = (quarter: number): TempoMark | undefined =>
    score.tempos.filter((t) => t.startQuarter <= quarter).pop();
  const tempos: TempoMark[] = [];
  order.forEach(({ writtenIndex }, p) => {
    const w = written[writtenIndex];
    const shift = measures[p].startQuarter - w.startQuarter;
    if (p > 0 && writtenIndex !== order[p - 1].writtenIndex + 1) {
      const target = tempoAt(w.startQuarter);
      const current = tempos[tempos.length - 1];
      if (target && target.bpm !== current?.bpm) {
        tempos.push({ startQuarter: measures[p].startQuarter, bpm: target.bpm });
      }
    }
    for (const t of score.tempos) {
      if (t.startQuarter >= w.startQuarter && t.startQuarter < w.startQuarter + w.durationQuarter) {
        tempos.push({ startQuarter: t.startQuarter + shift, bpm: t.bpm });
      }
    }
  });

  return { title: score.title, parts, measures, tempos: dedupeTempos(tempos) };
}
