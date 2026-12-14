import { useState } from 'react';
import { ScorePicker } from './features/score/ScorePicker.tsx';
import type { Score } from './score/types.ts';

interface ScoreSelection {
  score: Score;
  partId: string;
}

function App() {
  // Read by later items (playback, VC-008).
  const [, setSelection] = useState<ScoreSelection>();

  return (
    <main>
      <h1>Vocal Coach</h1>
      <ScorePicker onSelect={(score, partId) => setSelection({ score, partId })} />
    </main>
  );
}

export default App;
