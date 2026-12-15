import { useId, useRef, useState, type ChangeEvent } from 'react';
import { ScoreParseError } from '../../score/errors.ts';
import { loadScoreFile } from '../../score/loadScoreFile.ts';
import { OmrError, scanSheetMusic } from '../../score/omrClient.ts';
import { partLabel } from '../../score/partLabel.ts';
import type { Score } from '../../score/types.ts';
import { splitVoiceParts } from '../../score/splitVoices.ts';
import { unrollScore } from '../../score/unroll.ts';
import { partVoices, voiceLabel } from '../../score/voices.ts';

export interface ScorePickerProps {
  /** Called when a part is selected (by the user, or automatically for a single-part score), and
   * when a voice of it is picked. `voice` undefined means all voices. */
  onSelect?: (score: Score, partId: string, voice?: string) => void;
  /** Called when a new valid file is loaded, before any automatic selection. */
  onClear?: () => void;
  /** Base URL of the OMR service used by "Scan sheet music". Without it, scanning is disabled. */
  omrUrl?: string;
}

const FALLBACK_HINT =
  'Convert your PDF or photo to .mxl with Audiveris or MuseScore and open it above.';
const NO_SERVICE_NOTE = `Scanning needs an OMR service (see omr-service/README.md). Meanwhile, convert your PDF or photo to .mxl with Audiveris or MuseScore and open it above.`;
const SCANNED_NOTICE =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';

function errorMessage(error: unknown): string {
  return error instanceof ScoreParseError ? error.message : 'This file could not be opened.';
}

function scanErrorMessage(error: unknown): string {
  return error instanceof OmrError ? error.message : 'This file could not be scanned.';
}

const isAbort = (error: unknown) =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';

/** Opens a MusicXML score and lets the user pick the part they will sing. */
export function ScorePicker({ onSelect, onClear, omrUrl }: ScorePickerProps) {
  /** The written score, used for the labels. */
  const [score, setScore] = useState<Score>();
  /** The score in performed order (repeats expanded), passed to `onSelect`. */
  const [performed, setPerformed] = useState<Score>();
  const [partId, setPartId] = useState<string>();
  const [voice, setVoice] = useState<string>();
  const [error, setError] = useState<string>();
  /** True while a scan request is running. */
  const [scanning, setScanning] = useState(false);
  /** True when the loaded score came from a scan. */
  const [scanned, setScanned] = useState(false);
  const loadCount = useRef(0);
  const scanAbort = useRef<AbortController>(undefined);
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

  /** Loads a score file; `load` is the loadCount value of the request that produced it. */
  const loadFile = async (
    file: File,
    load: number,
    { scanned: fromScan }: { scanned: boolean },
  ) => {
    try {
      const loaded = await loadScoreFile(file);
      if (load !== loadCount.current) return;
      // Split before unrolling, so the written and performed scores share part ids.
      const written = splitVoiceParts(loaded);
      const unrolled = unrollScore(written);
      setScore(written);
      setPerformed(unrolled);
      setScanned(fromScan);
      onClear?.();
      setError(undefined);
      setPartId(undefined);
      setVoice(undefined);
      const withNotes = written.parts.filter((p) => p.notes.length > 0);
      if (withNotes.length === 1) select(unrolled, withNotes[0].id);
    } catch (e) {
      if (load !== loadCount.current) return;
      setError(fromScan ? `${errorMessage(e)} ${FALLBACK_HINT}` : errorMessage(e));
    }
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await loadFile(file, ++loadCount.current, { scanned: false });
  };

  const handleScan = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !omrUrl) return;
    const load = ++loadCount.current;
    const controller = new AbortController();
    scanAbort.current = controller;
    setScanning(true);
    let result: File;
    try {
      result = await scanSheetMusic(file, omrUrl, controller.signal);
    } catch (e) {
      if (load !== loadCount.current || isAbort(e)) return;
      setScanning(false);
      setError(`${scanErrorMessage(e)} ${FALLBACK_HINT}`);
      return;
    }
    if (load !== loadCount.current) return;
    setScanning(false);
    await loadFile(result, load, { scanned: true });
  };

  const cancelScan = () => {
    // Bumping the count makes the cancelled request's result (or error) be ignored.
    loadCount.current++;
    scanAbort.current?.abort();
    scanAbort.current = undefined;
    setScanning(false);
  };

  const selectedPart = score?.parts.find((p) => p.id === partId);
  const voices = selectedPart ? partVoices(selectedPart) : [];

  return (
    <section>
      <label>
        Open score{' '}
        <input
          type="file"
          accept=".musicxml,.xml,.mxl"
          disabled={scanning}
          onChange={(e) => void handleFile(e)}
        />
      </label>{' '}
      <label>
        Scan sheet music{' '}
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg"
          disabled={!omrUrl || scanning}
          onChange={(e) => void handleScan(e)}
        />
      </label>
      {!omrUrl && <p>{NO_SERVICE_NOTE}</p>}
      {scanning && (
        <p>
          <span role="status">Scanning… this can take a minute.</span>{' '}
          <button type="button" onClick={cancelScan}>
            Cancel
          </button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {score && scanned && <p>{SCANNED_NOTICE}</p>}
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
