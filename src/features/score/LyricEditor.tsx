import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  applyLyricEdits,
  defaultPartIndex,
  defaultVerse,
  defaultVoice,
  displayValue,
  readLyricChains,
  slotLyric,
  type LyricEdit,
  type LyricPart,
  type LyricSlot,
} from '../../score/lyricEdit.ts';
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
  /** Called with the corrected file, in the scan's format. */
  onSave: (bytes: Uint8Array) => void;
  onClose: () => void;
}

interface Opened {
  source: MusicXmlSource;
  parts: LyricPart[];
}

function openFile(bytes: Uint8Array): Opened | undefined {
  try {
    const source = readMusicXmlFile(bytes);
    return { source, parts: readLyricChains(source.doc) };
  } catch {
    return undefined;
  }
}

const editKey = (partId: string, voice: string, verse: string, slot: number) =>
  JSON.stringify([partId, voice, verse, slot]);

/** Slots grouped by their measure, in order. */
function byBar(slots: LyricSlot[]): LyricSlot[][] {
  const bars: LyricSlot[][] = [];
  for (const slot of slots) {
    const last = bars[bars.length - 1];
    if (last && last[0].measureIndex === slot.measureIndex) last.push(slot);
    else bars.push([slot]);
  }
  return bars;
}

/** A dialog laid over the page for correcting a scan's lyrics, verse by verse (VC-041). */
export function LyricEditor({ title, bytes, onSave, onClose }: LyricEditorProps) {
  const [opened] = useState(() => openFile(bytes));
  const parts = opened?.parts ?? [];
  const [partIndex, setPartIndex] = useState(() => defaultPartIndex(parts));
  const [voiceId, setVoiceId] = useState(() => defaultVoice(parts[partIndex])?.voice);
  const [verse, setVerse] = useState(() => defaultVerse(defaultVoice(parts[partIndex])));
  /** Typed values, keyed by part, voice, verse and slot; kept across the selects. */
  const [edits, setEdits] = useState<Map<string, LyricEdit>>(() => new Map());
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const part = parts[partIndex] as LyricPart | undefined;
  const voice = part?.voices.find((v) => v.voice === voiceId);
  const verses = voice?.verses ?? ['1'];

  useEffect(() => {
    const dialog = dialogRef.current;
    // The first lyric field; without one, the first control (a select or Close).
    const target =
      dialog?.querySelector<HTMLElement>('input') ??
      dialog?.querySelector<HTMLElement>('select, button') ??
      dialog;
    target?.focus();
  }, []);

  const valueOf = (slot: LyricSlot) =>
    edits.get(editKey(part!.id, voice!.voice, verse, slot.index))?.value ??
    displayValue(slotLyric(slot, verse));

  const setValue = (slot: LyricSlot, value: string) => {
    const edit: LyricEdit = {
      partId: part!.id,
      voice: voice!.voice,
      verse,
      slot: slot.index,
      value,
    };
    setEdits((old) => new Map(old).set(editKey(edit.partId, edit.voice, verse, slot.index), edit));
  };

  /** True when some field differs from the lyric it showed when the dialog opened. */
  const changed = () =>
    [...edits.values()].some((edit) => {
      const slot = parts
        .find((p) => p.id === edit.partId)
        ?.voices.find((v) => v.voice === edit.voice)?.slots[edit.slot];
      return !!slot && edit.value !== displayValue(slotLyric(slot, edit.verse));
    });

  const pickPart = (index: number) => {
    const picked = defaultVoice(parts[index]);
    setPartIndex(index);
    setVoiceId(picked?.voice);
    setVerse(defaultVerse(picked));
  };

  const pickVoice = (id: string) => {
    setVoiceId(id);
    setVerse(defaultVerse(part?.voices.find((v) => v.voice === id)));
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
                    <option key={p.id || i} value={i}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {part && part.voices.length > 1 && (
                <label>
                  Voice{' '}
                  <select value={voiceId} onChange={(e) => pickVoice(e.target.value)}>
                    {part.voices.map((v) => (
                      <option key={v.voice} value={v.voice}>
                        {v.voice}
                      </option>
                    ))}
                  </select>
                </label>
              )}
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
            <div className="dialog__body">
              {voice ? (
                byBar(voice.slots).map((slots) => (
                  <fieldset key={slots[0].measureIndex} className="lyric-bar">
                    <legend>Bar {slots[0].bar}</legend>
                    {slots.map((slot) => (
                      <label key={slot.index} className="lyric-field">
                        <span className="lyric-field__pitch" aria-hidden="true">
                          {slot.pitch}
                        </span>
                        <input
                          type="text"
                          className="lyric-field__input"
                          aria-label={`Bar ${slot.bar}, note ${slot.position}, ${slot.pitch}`}
                          autoComplete="off"
                          spellCheck={false}
                          value={valueOf(slot)}
                          onChange={(e) => setValue(slot, e.target.value)}
                        />
                      </label>
                    ))}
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
