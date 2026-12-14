import { useId, useRef, useState, type ChangeEvent } from 'react';
import { ScoreParseError } from '../../score/errors.ts';
import { loadScoreFile } from '../../score/loadScoreFile.ts';
import { partLabel } from '../../score/partLabel.ts';
import type { Score } from '../../score/types.ts';

export interface ScorePickerProps {
  /** Called when a part is selected (by the user, or automatically for a single-part score). */
  onSelect?: (score: Score, partId: string) => void;
  /** Called when a new valid file is loaded, before any automatic selection. */
  onClear?: () => void;
}

function errorMessage(error: unknown): string {
  return error instanceof ScoreParseError ? error.message : 'This file could not be opened.';
}

/** Opens a MusicXML score and lets the user pick the part they will sing. */
export function ScorePicker({ onSelect, onClear }: ScorePickerProps) {
  const [score, setScore] = useState<Score>();
  const [partId, setPartId] = useState<string>();
  const [error, setError] = useState<string>();
  const loadCount = useRef(0);
  const radioName = useId();

  const select = (loaded: Score, id: string) => {
    setPartId(id);
    onSelect?.(loaded, id);
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const load = ++loadCount.current;
    try {
      const loaded = await loadScoreFile(file);
      if (load !== loadCount.current) return;
      setScore(loaded);
      onClear?.();
      setError(undefined);
      setPartId(undefined);
      const withNotes = loaded.parts.filter((p) => p.notes.length > 0);
      if (withNotes.length === 1) select(loaded, withNotes[0].id);
    } catch (e) {
      if (load !== loadCount.current) return;
      setError(errorMessage(e));
    }
  };

  const selectedPart = score?.parts.find((p) => p.id === partId);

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
                  onChange={() => select(score, part.id)}
                />
                {partLabel(part)}
              </label>
            ))}
          </fieldset>
          {selectedPart ? <p>Selected part: {selectedPart.name}</p> : <p>Pick your part</p>}
        </>
      )}
    </section>
  );
}
