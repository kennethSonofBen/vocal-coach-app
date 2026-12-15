import { useEffect, useState } from 'react';
import { createAudioContextHolder } from './audio/audioContext.ts';
import { MicrophonePanel } from './features/microphone/MicrophonePanel.tsx';
import { useMicrophone } from './features/microphone/useMicrophone.ts';
import { PitchPanel } from './features/pitch/PitchPanel.tsx';
import { PlaybackControls } from './features/playback/PlaybackControls.tsx';
import { ScorePicker } from './features/score/ScorePicker.tsx';
import type { Score } from './score/types.ts';

interface ScoreSelection {
  score: Score;
  partId: string;
}

export interface AppProps {
  /** Creates the shared AudioContext; tests pass a fake (jsdom has no Web Audio). */
  createAudioContext?: () => AudioContext;
}

const createBrowserAudioContext = () => new AudioContext();

function App({ createAudioContext = createBrowserAudioContext }: AppProps) {
  const [selection, setSelection] = useState<ScoreSelection>();
  const mic = useMicrophone();
  // One context for playback and mic analysis, so both share a clock (VC-011). Created lazily.
  const [audio] = useState(() => createAudioContextHolder(createAudioContext));
  useEffect(() => () => audio.close(), [audio]);

  return (
    <main>
      <h1>Vocal Coach</h1>
      <MicrophonePanel mic={mic} />
      {mic.status === 'on' && mic.stream && <PitchPanel stream={mic.stream} audio={audio} />}
      <ScorePicker
        onSelect={(score, partId) => setSelection({ score, partId })}
        onClear={() => setSelection(undefined)}
      />
      {selection && (
        <PlaybackControls score={selection.score} partId={selection.partId} audio={audio} />
      )}
    </main>
  );
}

export default App;
