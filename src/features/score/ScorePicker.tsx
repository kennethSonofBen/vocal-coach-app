import { useId, useRef, useState, type ChangeEvent } from 'react';
import { ScoreParseError } from '../../score/errors.ts';
import { loadScoreFile } from '../../score/loadScoreFile.ts';
import { partLabel } from '../../score/partLabel.ts';
import type { Score } from '../../score/types.ts';
import { unrollScore } from '../../score/unroll.ts';
import { partVoices, voiceLabel } from '../../score/voices.ts';

export interface ScorePickerProps {
  /** Called when a part is selected (by the user, or automatically for a single-part score), and
   * when a voice of it is picked. `voice` undefined means all voices. */
  onSelect?: (score: Score, partId: string, voice?: string) => void;
  /** Called when a new valid file is loaded, before any automatic selection. */
  onClear?: () => void;
}

function errorMessage(error: unknown): string {
  return error instanceof ScoreParseError ? error.message : 'This file could not be opened.';
}

/** Opens a MusicXML score and lets the user pick the part they will sing. */
export function ScorePicker({ onSelect, onClear }: ScorePickerProps) {
  /** The written score, used for the labels. */
  const [score, setScore] = useState<Score>();
  /** The score in performed order (repeats expanded), passed to `onSelect`. */
  const [performed, setPerformed] = useState<Score>();
  const [partId, setPartId] = useState<string>();
  const [voice, setVoice] = useState<string>();
  const [error, setError] = useState<string>();
  const loadCount = useRef(0);
  const radioName = useId();
  const voiceRadioName = useId();

  // Picking a part (again) resets the voice to "All voices".
  const select = (loaded: Score, id: string) => {
    setPartId(id);
    setVoice(undefined);
    onSelect?.(loaded, id);
  };

  const selectVoice = (loaded: Score, id: string, picked: string | undefined) => {
    setVoice(picked);
    if (picked === undefined) onSelect?.(loaded, id);
    else onSelect?.(loaded, id, picked);
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const load = ++loadCount.current;
    try {
      const loaded = await loadScoreFile(file);
      if (load !== loadCount.current) return;
      const unrolled = unrollScore(loaded);
      setScore(loaded);
      setPerformed(unrolled);
      onClear?.();
      setError(undefined);
      setPartId(undefined);
      setVoice(undefined);
      const withNotes = loaded.parts.filter((p) => p.notes.length > 0);
      if (withNotes.length === 1) select(unrolled, withNotes[0].id);
    } catch (e) {
      if (load !== loadCount.current) return;
      setError(errorMessage(e));
    }
  };

  const selectedPart = score?.parts.find((p) => p.id === partId);
  const voices = selectedPart ? partVoices(selectedPart) : [];

  return (
    <section>
      <label>
        Open score{' '}
        <input type="file" accept=".musicxml,.xml,.mxl" onChange={(e) => void handleFile(e)} />
      </label>
      {error && <p role="alert">{error}</p>}
      {score && (
        <>
          <h2>{score.title}</h2>
          <fieldset>
            <legend>Parts</legend>
            {score.parts.map((part) => (
              <label key={part.id}>
                <input
                  type="radio"
                  name={radioName}
                  value={part.id}
                  checked={part.id === partId}
                  disabled={part.notes.length === 0}
                  onChange={() => select(performed ?? score, part.id)}
                />
                {partLabel(part)}
              </label>
            ))}
          </fieldset>
          {selectedPart && voices.length > 1 && (
            <fieldset>
              <legend>Voices</legend>
              <label>
                <input
                  type="radio"
                  name={voiceRadioName}
                  value=""
                  checked={voice === undefined}
                  onChange={() => selectVoice(performed ?? score, selectedPart.id, undefined)}
                />
                All voices
              </label>
              {voices.map((info) => (
                <label key={info.voice}>
                  <input
                    type="radio"
                    name={voiceRadioName}
                    value={info.voice}
                    checked={voice === info.voice}
                    onChange={() => selectVoice(performed ?? score, selectedPart.id, info.voice)}
                  />
                  {voiceLabel(info)}
                </label>
              ))}
            </fieldset>
          )}
          {selectedPart ? (
            <p>
              Selected part: {selectedPart.name}
              {voice !== undefined && `, voice ${voice}`}
            </p>
          ) : (
            <p>Pick your part</p>
          )}
        </>
      )}
    </section>
  );
}
