import { useState } from 'react';
import { PlaybackControls } from './features/playback/PlaybackControls.tsx';
import { ScorePicker } from './features/score/ScorePicker.tsx';
import type { Score } from './score/types.ts';

interface ScoreSelection {
  score: Score;
  partId: string;
}

function App() {
  const [selection, setSelection] = useState<ScoreSelection>();

  return (
    <main>
      <h1>Vocal Coach</h1>
      <ScorePicker
        onSelect={(score, partId) => setSelection({ score, partId })}
        onClear={() => setSelection(undefined)}
      />
      {selection && <PlaybackControls score={selection.score} partId={selection.partId} />}
    </main>
  );
}

export default App;
