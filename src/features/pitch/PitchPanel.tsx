import { useRef, useState, type ReactNode } from 'react';
import { describePitch } from '../../audio/notes.ts';
import { tuningMeter } from '../../components/meters.ts';
import { centsZoneText, formatPitch, type PitchText } from './formatPitch.ts';
import { usePitchAnalysis, type PitchReading, type UsePitchOptions } from './usePitch.ts';

export interface PitchPanelProps {
  stream: MediaStream;
  audio: UsePitchOptions['audio'];
  onReading?: (reading: PitchReading | null) => void;
  /** In full screen (VC-038) a "+6 cents · on pitch" line shows under the big note. */
  fullScreen?: boolean;
  /** Rendered last in the section, after the tuning meter (the pitch lane, VC-022). */
  children?: ReactNode;
}

/** The shown text plus the parts the big note and the tuning meter need. */
interface PitchView extends PitchText {
  noteName: string;
  cents: number;
}

const sameText = (a: PitchView | null, b: PitchView | null) =>
  a === b || (!!a && !!b && a.note === b.note && a.frequency === b.frequency);

function pitchView(hz: number): PitchView {
  const { noteName, cents } = describePitch(hz);
  return { ...formatPitch(hz), noteName, cents };
}

/** Live note name, cents and frequency of the mic. Re-renders only when the text changes. */
export function PitchPanel({
  stream,
  audio,
  onReading,
  fullScreen = false,
  children,
}: PitchPanelProps) {
  const [text, setText] = useState<PitchView | null>(null);
  // Last text set, compared outside React so an unchanged reading causes no state update at all.
  const shownRef = useRef<PitchView | null>(null);
  usePitchAnalysis(stream, {
    audio,
    onReading: (reading) => {
      const next = reading && pitchView(reading.frequency);
      if (!sameText(shownRef.current, next)) {
        shownRef.current = next;
        setText(next);
      }
      onReading?.(reading);
    },
  });
  const meter = text && tuningMeter(text.cents);

  return (
    <section aria-label="Pitch" className="card pitch-card">
      <p className="eyebrow">You are singing</p>
      {/* Fixed height, so a reading coming and going never moves the meter or the lane (VC-025). */}
      <div className="pitch-card__readout">
        {text ? (
          <>
            <p className="pitch-card__note" aria-hidden="true">
              {text.noteName}
            </p>
            {fullScreen && meter && (
              <p className="pitch-card__zone" data-zone={meter.zone} aria-hidden="true">
                {centsZoneText(text.cents, meter.zone)}
              </p>
            )}
            <p className="pitch-card__cents">{text.note}</p>
            <p className="pitch-card__hz">{text.frequency}</p>
          </>
        ) : (
          <p className="pitch-card__none">No pitch detected</p>
        )}
      </div>
      <div className="tuning-meter" aria-hidden="true">
        <div className="tuning-meter__track">
          {meter && (
            <span
              className="tuning-meter__marker"
              data-zone={meter.zone}
              style={{ left: `${meter.percent}%` }}
            />
          )}
        </div>
        <div className="tuning-meter__labels">
          <span>Flat</span>
          <span>In tune</span>
          <span>Sharp</span>
        </div>
      </div>
      {children}
    </section>
  );
}
