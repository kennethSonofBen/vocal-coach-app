// VC-046: the lane editor's state for App (target, written parts, edits, selected note, error).
// It lives in App, not in PitchLane, so remounting the lane (mic on or off) keeps it.
import { useMemo, useState, type KeyboardEvent } from 'react';
import {
  canMove,
  changedText,
  checkTrace,
  editedNotes,
  laneOrder,
  moveSemitone,
  noteInfo,
  noteOf,
  type Direction,
} from '../../score/laneEdit.ts';
import { readMusicXmlFile, writeMusicXmlFile } from '../../score/musicXmlFile.ts';
import {
  applyPitchEdits,
  changedCount,
  readPitchParts,
  type PitchEdits,
  type PitchPart,
} from '../../score/pitchEdit.ts';
import type { Note } from '../../score/types.ts';
import type { EditTarget } from '../score/ScorePicker.tsx';

export const READ_ERROR = 'This score could not be read for editing.';

interface Active {
  /** Undefined when the target could not be read or doesn't match the drawn notes. */
  parts: PitchPart[] | undefined;
  edits: PitchEdits;
  /** Index into the lane order of the drawn notes. */
  selected: number;
  /** Lowest and highest drawn MIDI seen while editing, so the lane's range never shrinks. */
  low: number;
  high: number;
}

/** What a key does in edit mode, if anything. */
export type LaneEditAction = 'previous' | 'next' | 'up' | 'down' | 'escape';

export function laneEditKey(key: string): LaneEditAction | undefined {
  switch (key) {
    case 'ArrowLeft':
      return 'previous';
    case 'ArrowRight':
      return 'next';
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'Escape':
      return 'escape';
  }
  return undefined;
}

const NO_EDITS: PitchEdits = new Map();

function open(target: EditTarget | undefined, order: Note[]): PitchPart[] | undefined {
  if (!target) return undefined;
  try {
    const parts = readPitchParts(readMusicXmlFile(target.bytes).doc);
    return checkTrace(order, parts) ? parts : undefined;
  } catch {
    return undefined;
  }
}

const extent = (notes: Note[]) => ({
  low: Math.min(...notes.map((n) => n.midi)),
  high: Math.max(...notes.map((n) => n.midi)),
});

export interface LaneEdit {
  active: boolean;
  /** The notes to draw: the edited ones while editing, else `notes` itself. */
  drawn: Note[];
  selected: number;
  low: number;
  high: number;
  /** The first info line ("Bar 2: F4, was F♯4"), or the read error. */
  info: string;
  /** The count line, empty with the read error. */
  count: string;
  error: boolean;
  canPrevious: boolean;
  canNext: boolean;
  canUp: boolean;
  canDown: boolean;
  canSave: boolean;
  start: () => void;
  stop: () => void;
  select: (index: number) => void;
  previous: () => void;
  next: () => void;
  move: (dir: Direction) => void;
  save: () => void;
  /** Key handling for the lane block: arrows select and move, Escape stops when nothing changed. */
  onKeyDown: (event: KeyboardEvent) => void;
}

/** Edit state for the lane over `notes` (the drawn notes), saved through `target`. */
export function useLaneEdit(target: EditTarget | undefined, notes: Note[]): LaneEdit {
  const [state, setState] = useState<Active>();
  const order = useMemo(() => laneOrder(notes), [notes]);
  const parts = state?.parts;
  const edits = state?.edits ?? NO_EDITS;
  const drawn = useMemo(
    () => (parts ? editedNotes(notes, parts, edits) : notes),
    [notes, parts, edits],
  );
  const drawnOrder = useMemo(() => laneOrder(drawn), [drawn]);

  const selected = state ? Math.min(state.selected, Math.max(0, order.length - 1)) : 0;
  const written = parts && order[selected] ? noteOf(parts, order[selected]) : undefined;
  const writtenPart = parts && order[selected]?.fileRef && parts[order[selected].fileRef.partIndex];
  const count = parts ? changedCount(parts, edits) : 0;

  const start = () => {
    if (state) return;
    if (order.length === 0) return;
    setState({ parts: open(target, order), edits: NO_EDITS, selected: 0, ...extent(order) });
  };
  const stop = () => setState(undefined);
  const select = (index: number) => {
    if (!state || index < 0 || index >= order.length) return;
    setState({ ...state, selected: index });
  };
  const move = (dir: Direction) => {
    if (!state || !writtenPart || !written) return;
    const next = moveSemitone(writtenPart, state.edits, written.index, dir);
    if (next === state.edits) return;
    const seen = extent(laneOrder(editedNotes(notes, state.parts!, next)));
    setState({
      ...state,
      edits: next,
      low: Math.min(state.low, seen.low),
      high: Math.max(state.high, seen.high),
    });
  };
  const save = () => {
    if (!state || !target || count === 0) return;
    try {
      const source = readMusicXmlFile(target.bytes);
      applyPitchEdits(source.doc, state.edits);
      target.save(writeMusicXmlFile(source, source.doc));
      setState(undefined);
    } catch {
      setState({ ...state, parts: undefined });
    }
  };

  const canUp = !!writtenPart && !!written && canMove(writtenPart, edits, written.index, 1);
  const canDown = !!writtenPart && !!written && canMove(writtenPart, edits, written.index, -1);
  const error = !!state && !parts;

  const act = (action: LaneEditAction) => {
    if (action === 'previous') select(selected - 1);
    else if (action === 'next') select(selected + 1);
    else if (action === 'up') move(1);
    else if (action === 'down') move(-1);
    else if (count === 0) stop();
  };

  return {
    active: !!state,
    drawn: state ? drawn : notes,
    selected,
    low: state?.low ?? 0,
    high: state?.high ?? 0,
    info: error
      ? READ_ERROR
      : writtenPart && written
        ? noteInfo(writtenPart, edits, written.index)
        : '',
    count: error ? '' : changedText(count),
    error,
    canPrevious: !error && selected > 0,
    canNext: !error && selected < drawnOrder.length - 1,
    canUp,
    canDown,
    canSave: !error && count > 0,
    start,
    stop,
    select,
    previous: () => act('previous'),
    next: () => act('next'),
    move,
    save,
    onKeyDown: (event) => {
      if (!state || event.defaultPrevented) return;
      const action = laneEditKey(event.key);
      if (!action) return;
      event.preventDefault();
      if (error && action !== 'escape') return;
      act(action);
    },
  };
}
