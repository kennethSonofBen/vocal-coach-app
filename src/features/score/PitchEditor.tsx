import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  readMusicXmlFile,
  writeMusicXmlFile,
  type MusicXmlSource,
} from '../../score/musicXmlFile.ts';
import {
  applyPitchEdits,
  changedCount,
  chooseEdit,
  editKey,
  MAX_OCTAVE,
  MIN_OCTAVE,
  pitchName,
  readPitchParts,
  resolvePitches,
  samePitch,
  STEPS,
  transposeText,
  type PitchEdit,
  type PitchNote,
  type PitchPart,
  type PitchValue,
  type Step,
} from '../../score/pitchEdit.ts';

export interface PitchEditorProps {
  /** The score's title, shown as "Edit notes: <title>". */
  title: string;
  /** The scan's file (`.mxl` or plain MusicXML). */
  bytes: Uint8Array;
  /** Called with the corrected file, in the scan's format. */
  onSave: (bytes: Uint8Array) => void;
  onClose: () => void;
}

interface Opened {
  source: MusicXmlSource;
  parts: PitchPart[];
}

function openFile(bytes: Uint8Array): Opened | undefined {
  try {
    const source = readMusicXmlFile(bytes);
    return { source, parts: readPitchParts(source.doc) };
  } catch {
    return undefined;
  }
}

/** The first part with a listed note, and its first bar with one. */
function defaults(parts: PitchPart[]): { part: number; bar: number } {
  const part = Math.max(
    0,
    parts.findIndex((p) => p.notes.length > 0),
  );
  const bar = Math.max(0, parts[part]?.bars.findIndex((b) => b.notes.length > 0) ?? 0);
  return { part, bar };
}

const ACCIDENTAL_SIGNS: Record<number, string> = { [-2]: '♭♭', [-1]: '♭', 0: '♮', 1: '♯', 2: '♯♯' };
const accidentalLabel = (alter: number) =>
  ACCIDENTAL_SIGNS[alter] ?? (alter > 0 ? '♯'.repeat(alter) : '♭'.repeat(-alter));

/** A range of numbers, plus any extra values outside it, sorted. */
function withExtras(low: number, high: number, extras: number[]): number[] {
  const values = new Set<number>();
  for (let v = low; v <= high; v++) values.add(v);
  for (const v of extras) values.add(v);
  return [...values].sort((a, b) => a - b);
}

const countText = (count: number) =>
  count === 0 ? 'No notes changed' : count === 1 ? '1 note changed' : `${count} notes changed`;

/** A dialog laid over the page for correcting a scan's written pitches, bar by bar (VC-043). */
export function PitchEditor({ title, bytes, onSave, onClose }: PitchEditorProps) {
  const [opened] = useState(() => openFile(bytes));
  const parts = opened?.parts ?? [];
  const [partIndex, setPartIndex] = useState(() => defaults(parts).part);
  const [barIndex, setBarIndex] = useState(() => defaults(parts).bar);
  /** The singer's choices, keyed by part and note index; kept across parts and bars. */
  const [edits, setEdits] = useState<ReadonlyMap<string, PitchEdit>>(() => new Map());
  const dialogRef = useRef<HTMLDivElement>(null);
  const partRef = useRef<HTMLSelectElement>(null);
  const barRef = useRef<HTMLSelectElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    // The first row's Step select; without one, the Part select (or Close when unreadable).
    const target =
      dialog?.querySelector<HTMLElement>('.dialog__body select') ??
      partRef.current ??
      dialog?.querySelector<HTMLElement>('button') ??
      dialog;
    target?.focus();
  }, []);

  const part = parts[partIndex] as PitchPart | undefined;
  const bar = part?.bars[barIndex];
  const resolved = part ? resolvePitches(part, edits) : [];
  const count = changedCount(parts, edits);

  const choose = (
    note: PitchNote,
    choice: { step: Step } | { octave: number } | { alter: number },
  ) => {
    if (!part) return;
    const edit = chooseEdit(note, resolved[note.index].pitch, choice);
    const key = editKey(part.index, note.index);
    setEdits((old) => {
      const next = new Map(old);
      if (edit) next.set(key, edit);
      else next.delete(key);
      return next;
    });
  };

  /**
   * Steps one bar. When that disables the clicked button (first or last bar), focus moves to
   * the Bar select, so it doesn't drop to the page and Escape still reaches the dialog.
   */
  const stepBar = (delta: -1 | 1) => {
    const next = barIndex + delta;
    setBarIndex(next);
    const lastBar = (part?.bars.length ?? 0) - 1;
    if (delta < 0 ? next <= 0 : next >= lastBar) barRef.current?.focus();
  };

  const pickPart = (index: number) => {
    setPartIndex(index);
    setBarIndex((old) => (old < (parts[index]?.bars.length ?? 0) ? old : 0));
  };

  const save = () => {
    if (!opened) return;
    if (edits.size === 0) {
      onClose();
      return;
    }
    applyPitchEdits(opened.source.doc, edits);
    onSave(writeMusicXmlFile(opened.source, opened.source.doc));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (count === 0) onClose();
  };

  const barNumber = (measureIndex: number) => part?.bars[measureIndex]?.number ?? '';

  const row = (note: PitchNote) => {
    const pitch: PitchValue = resolved[note.index].pitch;
    const changed = !samePitch(pitch, note.original);
    return (
      <div key={note.index} role="group" aria-label={note.name} className="pitch-row">
        <span className="pitch-row__label">{note.label}</span>
        {note.tieFrom !== undefined ? (
          <span className="pitch-row__tied">
            {pitchName(pitch)}, tied from bar {barNumber(part!.notes[note.tieFrom].measureIndex)}
          </span>
        ) : (
          <span className="pitch-row__selects">
            <select
              aria-label="Step"
              value={pitch.step}
              onChange={(e) => choose(note, { step: e.target.value as Step })}
            >
              {STEPS.map((step) => (
                <option key={step} value={step}>
                  {step}
                </option>
              ))}
            </select>
            <select
              aria-label="Accidental"
              value={pitch.alter}
              onChange={(e) => choose(note, { alter: Number(e.target.value) })}
            >
              {withExtras(-2, 2, [pitch.alter, note.original.alter]).map((alter) => (
                <option key={alter} value={alter}>
                  {accidentalLabel(alter)}
                </option>
              ))}
            </select>
            <select
              aria-label="Octave"
              value={pitch.octave}
              onChange={(e) => choose(note, { octave: Number(e.target.value) })}
            >
              {withExtras(MIN_OCTAVE, MAX_OCTAVE, [pitch.octave, note.original.octave]).map(
                (octave) => (
                  <option key={octave} value={octave}>
                    {octave}
                  </option>
                ),
              )}
            </select>
          </span>
        )}
        <span className="pitch-row__was">{changed ? `was ${pitchName(note.original)}` : ' '}</span>
      </div>
    );
  };

  const rows = bar?.notes.map((i) => part!.notes[i]) ?? [];
  const voices = part?.voices.filter((v) => rows.some((note) => note.voice === v)) ?? [];
  const transpose = part ? transposeText(part.transpose) : '';

  return (
    <div className="dialog-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="dialog pitch-editor"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="dialog__title">
          Edit notes: {title}
        </h2>
        {opened ? (
          <>
            <div className="pitch-editor__nav">
              <label>
                Part{' '}
                <select
                  ref={partRef}
                  value={partIndex}
                  onChange={(e) => pickPart(Number(e.target.value))}
                >
                  {parts.map((p) => (
                    <option key={p.index} value={p.index}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Bar{' '}
                <select
                  ref={barRef}
                  value={barIndex}
                  onChange={(e) => setBarIndex(Number(e.target.value))}
                >
                  {part?.bars.map((b) => (
                    <option key={b.measureIndex} value={b.measureIndex}>
                      Bar {b.number}
                    </option>
                  ))}
                </select>
              </label>
              <span className="pitch-editor__steps">
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={barIndex <= 0}
                  onClick={() => stepBar(-1)}
                >
                  Previous bar
                </button>
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={!part || barIndex >= part.bars.length - 1}
                  onClick={() => stepBar(1)}
                >
                  Next bar
                </button>
              </span>
            </div>
            <div className="dialog__body">
              <p className="pitch-editor__hint">
                Pitches as written on the page.{transpose && ` ${transpose}`}
              </p>
              {rows.length === 0 ? (
                <p className="muted">No notes in this bar.</p>
              ) : (
                voices.map((voice) => (
                  <div key={voice} className="pitch-editor__voice">
                    {part!.voices.length > 1 && (
                      <h3 className="pitch-editor__voice-heading">Voice {voice}</h3>
                    )}
                    {rows.filter((note) => note.voice === voice).map(row)}
                  </div>
                ))
              )}
            </div>
            <p className="pitch-editor__count">{countText(count)}</p>
          </>
        ) : (
          <p role="alert" className="alert">
            This score could not be read for editing.
          </p>
        )}
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            Close without saving
          </button>
          {opened && (
            <button type="button" className="btn btn--primary" onClick={save}>
              Save notes
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
