import { useState } from 'react';
import { MicrophonePanel } from './features/microphone/MicrophonePanel.tsx';
import { useMicrophone } from './features/microphone/useMicrophone.ts';
import { PlaybackControls } from './features/playback/PlaybackControls.tsx';
import { ScorePicker } from './features/score/ScorePicker.tsx';
import type { Score } from './score/types.ts';

interface ScoreSelection {
  score: Score;
  partId: string;
}

function App() {
  const [selection, setSelection] = useState<ScoreSelection>();
  // Kept here so pitch detection (VC-010) can read `mic.stream` next to playback.
  const mic = useMicrophone();

  return (
    <main>
      <h1>Vocal Coach</h1>
      <MicrophonePanel mic={mic} />
      <ScorePicker
        onSelect={(score, partId) => setSelection({ score, partId })}
        onClear={() => setSelection(undefined)}
      />
      {selection && <PlaybackControls score={selection.score} partId={selection.partId} />}
    </main>
  );
}

export default App;
