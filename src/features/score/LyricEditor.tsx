import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  applyLyricEdits,
  defaultVerse,
  displayValue,
  readLyricChains,
  shiftValues,
  slotLyric,
  type LyricEdit,
  type LyricPart,
} from '../../score/lyricEdit.ts';
import {
  defaultLine,
  defaultLineVoice,
  joinNames,
  readLyricLines,
  type LinePart,
  type LyricField,
} from '../../score/lyricLines.ts';
import {
  readMusicXmlFile,
  writeMusicXmlFile,
  type MusicXmlSource,
} from '../../score/musicXmlFile.ts';

export interface LyricEditorProps {
  /** The score's title, shown as "Edit lyrics: <title>". */
  title: string;
  /** The scan's file (`.mxl` or plain MusicXML). */
  bytes: Uint8Array;
  /** VC-052: the practised part's id (as in the app's part list); the editor opens on it. */
  partId?: string;
  /** VC-052: the practised voice of that part; undefined for "All voices". */
  voice?: string;
  /** Called with the corrected file, in the scan's format. */
  onSave: (bytes: Uint8Array) => void;
  onClose: () => void;
}

interface Opened {
  source: MusicXmlSource;
  /** The written chains, to compare edits with the file. */
  chains: LyricPart[];
  /** The practised lines (VC-052). */
  parts: LinePart[];
}

function openFile(bytes: Uint8Array): Opened | undefined {
  try {
    const source = readMusicXmlFile(bytes);
    return {
      source,
      chains: readLyricChains(source.doc),
      parts: readLyricLines(source.doc),
    };
  } catch {
    return undefined;
  }
}

const editKey = (partId: string, voice: string, verse: string, slot: number) =>
  JSON.stringify([partId, voice, verse, slot]);

/** Fields grouped by their measure, in order, with their index in the line. */
function byBar(fields: LyricField[]): { field: LyricField; index: number }[][] {
  const bars: { field: LyricField; index: number }[][] = [];
  fields.forEach((field, index) => {
    const last = bars[bars.length - 1];
    if (last && last[0].field.slot.measureIndex === field.slot.measureIndex) {
      last.push({ field, index });
    } else bars.push([{ field, index }]);
  });
  return bars;
}

const label = (field: LyricField) => `Bar ${field.bar}, note ${field.position}, ${field.pitch}`;

/** A dialog laid over the page for correcting a scan's lyrics, verse by verse (VC-041). */
export function LyricEditor({ title, bytes, partId, voice, onSave, onClose }: LyricEditorProps) {
  const [opened] = useState(() => openFile(bytes));
  const parts = opened?.parts ?? [];
  const [start] = useState(() => defaultLine(parts, partId, voice));
  const [partIndex, setPartIndex] = useState(start.partIndex);
  const [voiceId, setVoiceId] = useState(start.voice);
  const [verse, setVerse] = useState(() =>
    defaultVerse(parts[start.partIndex]?.lines.find((l) => l.voice === start.voice)),
  );
  /** Typed values, keyed by written part, voice, verse and slot; kept across the selects. */
  const [edits, setEdits] = useState<Map<string, LyricEdit>>(() => new Map());
  /** VC-042: index (in the line) of the field that last had focus; the move starts there. */
  const [selected, setSelected] = useState<number | undefined>(undefined);
  const dialogRef = useRef<HTMLDivElement>(null);
  const earlierRef = useRef<HTMLButtonElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  /** The current line's field inputs, by field index. */
  const inputRefs = useRef(new Map<number, HTMLInputElement>());
  const titleId = useId();
  const borrowId = useId();

  const part = parts[partIndex] as LinePart | undefined;
  const line = part?.lines.find((l) => l.voice === voiceId);
  const verses = line?.verses ?? ['1'];
  const oneVoice = !part || part.lines.length < 2;

  /** Donor names of the line's borrowed syllables in the verse: they depend on the line and
   * verse only (never on typed values), so the hint never changes while typing. */
  const donors: string[] = [];
  for (const field of line?.fields ?? []) {
    const from = field.borrowed.get(verse)?.from;
    if (from !== undefined && !donors.includes(from)) donors.push(from);
  }
  const donorId = (name: string) => `${borrowId}-${donors.indexOf(name)}`;

  useEffect(() => {
    const dialog = dialogRef.current;
    // The first lyric field; without one, the first control (a select or Close).
    const target =
      dialog?.querySelector<HTMLElement>('input') ??
      dialog?.querySelector<HTMLElement>('select, button') ??
      dialog;
    target?.focus();
  }, []);

  const keyOf = (field: LyricField) =>
    editKey(field.ref.partId, field.ref.voice, verse, field.ref.slot);

  const valueOf = (field: LyricField) =>
    edits.get(keyOf(field))?.value ?? displayValue(slotLyric(field.slot, verse));

  const editOf = (field: LyricField, value: string): LyricEdit => ({
    partId: field.ref.partId,
    voice: field.ref.voice,
    verse,
    slot: field.ref.slot,
    value,
  });

  const setValue = (field: LyricField, value: string) => {
    setEdits((old) => new Map(old).set(keyOf(field), editOf(field, value)));
  };

  const fields = line?.fields ?? [];
  const lineValues = () => fields.map(valueOf);
  const selectedField = selected === undefined ? undefined : fields[selected];
  const canMove = (direction: -1 | 1) =>
    selected !== undefined &&
    selectedField !== undefined &&
    shiftValues(lineValues(), selected, direction) !== undefined;

  /** Shifts the current verse's syllables from the selected note one note earlier or later. */
  const move = (direction: -1 | 1) => {
    if (selected === undefined || selectedField === undefined) return;
    const from = selected;
    const shifted = shiftValues(lineValues(), from, direction);
    if (!shifted) return;
    const next = new Map(edits);
    for (let i = Math.min(from, from + direction); i < shifted.length; i++) {
      next.set(keyOf(fields[i]), editOf(fields[i], shifted[i]));
    }
    const target = from + direction;
    setEdits(next);
    setSelected(target);
    // Focus stays on the clicked button while it stays enabled, else goes to the selected field.
    const button = direction === 1 ? laterRef.current : earlierRef.current;
    if (shiftValues(shifted, target, direction)) button?.focus();
    else inputRefs.current.get(target)?.focus();
  };

  /** True when some field differs from the lyric it showed when the dialog opened. */
  const changed = () =>
    [...edits.values()].some((edit) => {
      const slot = opened?.chains
        .find((p) => p.id === edit.partId)
        ?.voices.find((v) => v.voice === edit.voice)?.slots[edit.slot];
      return !!slot && edit.value !== displayValue(slotLyric(slot, edit.verse));
    });

  const pickPart = (index: number) => {
    const picked = defaultLineVoice(parts[index]);
    setPartIndex(index);
    setSelected(undefined);
    setVoiceId(picked);
    setVerse(defaultVerse(parts[index]?.lines.find((l) => l.voice === picked)));
  };

  const pickVoice = (id: string) => {
    setVoiceId(id);
    setSelected(undefined);
    setVerse(defaultVerse(part?.lines.find((l) => l.voice === id)));
  };

  const save = () => {
    if (!opened) return;
    applyLyricEdits(opened.source.doc, [...edits.values()]);
    onSave(writeMusicXmlFile(opened.source, opened.source.doc));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!changed()) onClose();
  };

  return (
    <div className="dialog-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="dialog lyric-editor"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="dialog__title">
          Edit lyrics: {title}
        </h2>
        {opened ? (
          <>
            <div className="lyric-editor__selects">
              <label>
                Part{' '}
                <select value={partIndex} onChange={(e) => pickPart(Number(e.target.value))}>
                  {parts.map((p, i) => (
                    <option key={`${p.id}-${i}`} value={i}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {/* VC-050: the Voice slot is always laid out so the row never reflows; for a
                  one-voice part it is invisible, disabled and out of the accessibility tree. */}
              <label
                className="lyric-editor__voice"
                style={oneVoice ? { visibility: 'hidden' } : undefined}
                aria-hidden={oneVoice ? 'true' : undefined}
              >
                Voice{' '}
                <select
                  value={voiceId ?? ''}
                  disabled={oneVoice}
                  onChange={(e) => pickVoice(e.target.value)}
                >
                  {part?.lines.map((l) => (
                    <option key={l.voice} value={l.voice}>
                      {l.voice}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Verse{' '}
                <select value={verse} onChange={(e) => setVerse(e.target.value)}>
                  {verses.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="lyric-editor__move">
              <p className="lyric-editor__from">
                {selectedField ? `From ${label(selectedField)}` : 'Select a note to move from.'}
              </p>
              <div className="lyric-editor__move-buttons">
                <button
                  ref={earlierRef}
                  type="button"
                  className="btn btn--secondary"
                  disabled={!canMove(-1)}
                  onClick={() => move(-1)}
                >
                  Move earlier
                </button>
                <button
                  ref={laterRef}
                  type="button"
                  className="btn btn--secondary"
                  disabled={!canMove(1)}
                  onClick={() => move(1)}
                >
                  Move later
                </button>
              </div>
            </div>
            <div className="dialog__body">
              {donors.length > 0 && part && (
                <p className="lyric-editor__hint">
                  Grey syllables are borrowed from {joinNames(donors)}. Type to give {part.name} its
                  own.
                </p>
              )}
              {donors.map((name) => (
                <span key={name} id={donorId(name)} className="visually-hidden">
                  Borrowed from {name}
                </span>
              ))}
              {line ? (
                byBar(line.fields).map((bar) => (
                  <fieldset key={bar[0].field.slot.measureIndex} className="lyric-bar">
                    <legend>Bar {bar[0].field.bar}</legend>
                    {bar.map(({ field, index }) => {
                      const value = valueOf(field);
                      const borrowed = value === '' ? field.borrowed.get(verse) : undefined;
                      const classes = ['lyric-field'];
                      if (index === selected) classes.push('lyric-field--selected');
                      if (borrowed) classes.push('lyric-field--borrowed');
                      return (
                        <label key={index} className={classes.join(' ')}>
                          <span className="lyric-field__pitch" aria-hidden="true">
                            {field.pitch}
                          </span>
                          <input
                            ref={(el) => {
                              if (el) inputRefs.current.set(index, el);
                              else inputRefs.current.delete(index);
                            }}
                            type="text"
                            className="lyric-field__input"
                            aria-label={label(field)}
                            aria-describedby={borrowed ? donorId(borrowed.from) : undefined}
                            placeholder={borrowed?.value}
                            title={borrowed?.value}
                            autoComplete="off"
                            spellCheck={false}
                            value={value}
                            onChange={(e) => setValue(field, e.target.value)}
                            onFocus={() => setSelected(index)}
                          />
                        </label>
                      );
                    })}
                  </fieldset>
                ))
              ) : (
                <p className="muted">This part has no notes.</p>
              )}
            </div>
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
              Save lyrics
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
