import { useEffect, useState } from 'react';
import { createAudioContextHolder } from './audio/audioContext.ts';
import type { RunResult } from './audio/scoring.ts';
import { buildTempoMap } from './audio/tempoMap.ts';
import { MicrophonePanel } from './features/microphone/MicrophonePanel.tsx';
import { useMicrophone } from './features/microphone/useMicrophone.ts';
import { PitchPanel } from './features/pitch/PitchPanel.tsx';
import { analyserSize, type PitchReading } from './features/pitch/usePitch.ts';
import { PlaybackControls } from './features/playback/PlaybackControls.tsx';
import { ScorePicker } from './features/score/ScorePicker.tsx';
import { createScoringController } from './features/scoring/scoringController.ts';
import { ScoringPanel } from './features/scoring/ScoringPanel.tsx';
import type { Score } from './score/types.ts';
import { selectNotes } from './score/voices.ts';

interface ScoreSelection {
  score: Score;
  partId: string;
  /** Selected voice of the part; undefined means all voices. */
  voice?: string;
}

export interface AppProps {
  /** Creates the shared AudioContext; tests pass a fake (jsdom has no Web Audio). */
  createAudioContext?: () => AudioContext;
  /** Called once per finished run (completed or stopped); VC-013 uses completed runs. */
  onRunResult?: (result: RunResult) => void;
}

/** The notes that are played and scored: the selected voice, or the whole part. */
function selectedNotes({ score, partId, voice }: ScoreSelection) {
  const part = score.parts.find((p) => p.id === partId);
  return part ? selectNotes(part, voice) : [];
}

const createBrowserAudioContext = () => new AudioContext();

function App({ createAudioContext = createBrowserAudioContext, onRunResult }: AppProps) {
  const [selection, setSelection] = useState<ScoreSelection>();
  const mic = useMicrophone();
  // One context for playback and mic analysis, so both share a clock (VC-011). Created lazily.
  const [audio] = useState(() => createAudioContextHolder(createAudioContext));
  useEffect(() => () => audio.close(), [audio]);

  // One scoring controller. The user offset and the result callback are read when used, so
  // changing them needs no re-render and applies to the next reading / run end.
  const [{ scoring, setUserOffsetMs, setOnRunResult }] = useState(() => {
    let userOffsetMs = 0;
    let runResult: AppProps['onRunResult'];
    return {
      scoring: createScoringController({
        getLatencyInputs: () => {
          const ctx = audio.peek();
          if (!ctx) return { analysisWindowSec: 0 };
          return {
            outputLatency: ctx.outputLatency,
            baseLatency: ctx.baseLatency,
            analysisWindowSec: analyserSize(ctx.sampleRate) / ctx.sampleRate,
          };
        },
        getUserOffsetMs: () => userOffsetMs,
        onRunEnd: (result) => runResult?.(result),
      }),
      setUserOffsetMs: (ms: number) => {
        userOffsetMs = ms;
      },
      setOnRunResult: (callback: AppProps['onRunResult']) => {
        runResult = callback;
      },
    };
  });
  useEffect(() => setOnRunResult(onRunResult), [setOnRunResult, onRunResult]);

  const handleReading = (reading: PitchReading | null) => {
    // A null reading carries no time; it describes "now".
    const time = reading?.contextTime ?? audio.peek()?.currentTime;
    if (time !== undefined) scoring.addReading(reading, time);
  };

  return (
    <main>
      <h1>Vocal Coach</h1>
      <MicrophonePanel mic={mic} />
      {mic.status === 'on' && mic.stream && (
        <PitchPanel stream={mic.stream} audio={audio} onReading={handleReading} />
      )}
      <ScorePicker
        onSelect={(score, partId, voice) => setSelection({ score, partId, voice })}
        onClear={() => setSelection(undefined)}
      />
      {selection && (
        <>
          <PlaybackControls
            score={selection.score}
            partId={selection.partId}
            voice={selection.voice}
            audio={audio}
            onRunStart={(player, fromQuarter, rate) =>
              scoring.startRun({
                player,
                notes: selectedNotes(selection),
                map: buildTempoMap(selection.score.tempos),
                rate,
                fromQuarter,
              })
            }
            onRunEnd={(completed) => scoring.endRun(completed)}
          />
          <ScoringPanel controller={scoring} onUserOffsetMsChange={setUserOffsetMs} />
        </>
      )}
    </main>
  );
}

export default App;
