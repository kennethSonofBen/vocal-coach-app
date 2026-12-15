import { useRef, useState } from 'react';
import { formatPitch, type PitchText } from './formatPitch.ts';
import { usePitchAnalysis, type PitchReading, type UsePitchOptions } from './usePitch.ts';

export interface PitchPanelProps {
  stream: MediaStream;
  audio: UsePitchOptions['audio'];
  onReading?: (reading: PitchReading | null) => void;
}

const sameText = (a: PitchText | null, b: PitchText | null) =>
  a === b || (!!a && !!b && a.note === b.note && a.frequency === b.frequency);

/** Live note name, cents and frequency of the mic. Re-renders only when the text changes. */
export function PitchPanel({ stream, audio, onReading }: PitchPanelProps) {
  const [text, setText] = useState<PitchText | null>(null);
  // Last text set, compared outside React so an unchanged reading causes no state update at all.
  const shownRef = useRef<PitchText | null>(null);
  usePitchAnalysis(stream, {
    audio,
    onReading: (reading) => {
      const next = reading && formatPitch(reading.frequency);
      if (!sameText(shownRef.current, next)) {
        shownRef.current = next;
        setText(next);
      }
      onReading?.(reading);
    },
  });

  return (
    <section aria-label="Pitch">
      {text ? (
        <>
          <p>{text.note}</p>
          <p>{text.frequency}</p>
        </>
      ) : (
        <p>No pitch detected</p>
      )}
    </section>
  );
}
