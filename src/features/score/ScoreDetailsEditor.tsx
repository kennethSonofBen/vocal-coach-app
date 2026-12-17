import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { DEFAULT_BPM } from '../../audio/tempoMap.ts';
import {
  applyDetailEdits,
  bpmChange,
  isValidBpm,
  listedNames,
  nameValue,
  readScoreDetails,
  type DetailEdits,
  type ScoreDetails,
} from '../../score/detailsEdit.ts';
import {
  readMusicXmlFile,
  writeMusicXmlFile,
  type MusicXmlSource,
} from '../../score/musicXmlFile.ts';

export interface ScoreDetailsEditorProps {
  /** The score's title, shown as "Edit details: <title>". */
  title: string;
  /** The scan's file (`.mxl` or plain MusicXML). */
  bytes: Uint8Array;
  /** Called with the corrected file, in the scan's format. */
  onSave: (bytes: Uint8Array) => void;
  onClose: () => void;
}

interface Opened {
  source: MusicXmlSource;
  details: ScoreDetails;
}

function openFile(bytes: Uint8Array): Opened | undefined {
  try {
    const source = readMusicXmlFile(bytes);
    return { source, details: readScoreDetails(source.doc) };
  } catch {
    return undefined;
  }
}

const NAME_HINT =
  'A staff with two voices is listed as two parts. Name it like “S. A.” or “Tenor/Bass” to name each voice.';
const TEMPO_HINT = 'Quarter notes per minute, 20 to 400.';
const NO_TEMPO_NOTE = `No tempo is set in this file, so it plays at ${DEFAULT_BPM} BPM.`;

/** A dialog laid over the page for correcting a scan's part names and tempo marks (VC-044). */
export function ScoreDetailsEditor({ title, bytes, onSave, onClose }: ScoreDetailsEditorProps) {
  const [opened] = useState(() => openFile(bytes));
  const parts = useMemo(() => opened?.details.parts ?? [], [opened]);
  const marks = opened?.details.marks ?? [];
  /** The value each tempo field showed on open; '' for the single field of a score with none. */
  const shownBpms = marks.length > 0 ? marks.map((m) => String(m.bpm)) : [''];
  const tempoLabels = marks.length > 0 ? marks.map((m) => m.label) : [opened?.details.newMarkLabel];
  const [names, setNames] = useState(() => parts.map((p) => p.name));
  const [bpms, setBpms] = useState(() => shownBpms);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const idBase = useId();
  const tempoHintId = `${idBase}-tempo-hint`;

  useEffect(() => {
    const dialog = dialogRef.current;
    const target =
      dialog?.querySelector<HTMLElement>('input') ??
      dialog?.querySelector<HTMLElement>('button') ??
      dialog;
    target?.focus();
  }, []);

  const effectiveNames = names.map((typed, i) => nameValue(typed, parts[i].name));
  const effectiveKey = effectiveNames.join('\n');
  const listed = useMemo(
    () => (opened ? listedNames(opened.details.score, effectiveKey.split('\n')) : []),
    [opened, effectiveKey],
  );

  const edits = (): DetailEdits => ({
    names: effectiveNames.flatMap((name, part) =>
      name !== parts[part].name ? [{ part, name }] : [],
    ),
    tempos: bpms.flatMap((typed, mark) => {
      const bpm = bpmChange(typed, shownBpms[mark]);
      return bpm === undefined ? [] : [{ mark, bpm }];
    }),
  });

  /** True when a field differs from what it showed on open (an invalid BPM counts too). */
  const changed = () =>
    edits().names.length > 0 || bpms.some((typed, i) => typed.trim() !== shownBpms[i]);
  const invalid = bpms.some((typed, i) => !isValidBpm(typed, shownBpms[i]));

  const save = () => {
    if (!opened || invalid) return;
    applyDetailEdits(opened.source.doc, edits());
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
        className="dialog details-editor"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="dialog__title">
          Edit details: {title}
        </h2>
        {opened ? (
          <div className="dialog__body">
            <fieldset className="details-editor__group">
              <legend>Part names</legend>
              {parts.map((part, i) => (
                <div key={part.id || i} className="details-editor__field">
                  <label htmlFor={`${idBase}-name-${i}`}>Name of part {i + 1}</label>
                  <input
                    id={`${idBase}-name-${i}`}
                    type="text"
                    className="details-editor__name"
                    maxLength={60}
                    autoComplete="off"
                    spellCheck={false}
                    aria-describedby={`${idBase}-listed-${i}`}
                    value={names[i]}
                    onChange={(e) =>
                      setNames((old) => old.map((v, k) => (k === i ? e.target.value : v)))
                    }
                  />
                  <p id={`${idBase}-listed-${i}`} className="details-editor__listed muted small">
                    Listed as {(listed[i] ?? []).join(' and ')}
                  </p>
                </div>
              ))}
              <p className="muted small details-editor__hint">{NAME_HINT}</p>
            </fieldset>
            <fieldset className="details-editor__group">
              <legend>Tempo</legend>
              {bpms.map((typed, i) => (
                <div key={i} className="details-editor__field">
                  <label htmlFor={`${idBase}-bpm-${i}`}>{tempoLabels[i]}</label>
                  <input
                    id={`${idBase}-bpm-${i}`}
                    type="text"
                    inputMode="decimal"
                    className="details-editor__bpm"
                    autoComplete="off"
                    placeholder={marks.length === 0 ? String(DEFAULT_BPM) : undefined}
                    aria-describedby={tempoHintId}
                    aria-invalid={isValidBpm(typed, shownBpms[i]) ? undefined : true}
                    value={typed}
                    onChange={(e) =>
                      setBpms((old) => old.map((v, k) => (k === i ? e.target.value : v)))
                    }
                  />
                </div>
              ))}
              {marks.length === 0 && <p className="details-editor__hint">{NO_TEMPO_NOTE}</p>}
              <p id={tempoHintId} className="muted small details-editor__hint">
                {TEMPO_HINT}
              </p>
            </fieldset>
          </div>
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
            <button type="button" className="btn btn--primary" disabled={invalid} onClick={save}>
              Save details
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
