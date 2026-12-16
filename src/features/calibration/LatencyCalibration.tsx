import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MEASURED_COUNT } from '../../audio/latencyCalibration.ts';
import type { ScoringController } from '../scoring/scoringController.ts';
import {
  createCalibrationSession,
  type CalibrationContext,
  type CalibrationSession,
  type CalibrationState,
} from './calibrationSession.ts';

export interface LatencyCalibrationProps {
  /** Shared context holder (playback and the mic use the same clock). */
  audio: { get(): CalibrationContext & { resume(): Promise<void> } };
  /** The mic stream while the mic is on. */
  stream: MediaStream | undefined;
  /** Scoring state: no measuring while a run is running or in its grace period. */
  controller: Pick<ScoringController, 'subscribe' | 'getSnapshot'>;
  /** Called once with the new latency adjustment when a measurement succeeds. */
  onMeasured: (offsetMs: number) => void;
}

const IDLE: CalibrationState = { kind: 'idle' };
const idleSubscribe = () => () => {};
const idleState = () => IDLE;

/** The status line for a state, with the mic on. */
function calibrationText(state: CalibrationState): string {
  switch (state.kind) {
    case 'idle':
      return 'Wear headphones. Sing "ta" on each click.';
    case 'running':
      return state.heard === 0
        ? 'Listen…'
        : `Sing "ta" on each click: ${state.heard} of ${MEASURED_COUNT}`;
    case 'done':
      return `Measured ${state.delayMs} ms. Adjustment set to ${state.offsetMs} ms.`;
    case 'failed':
      return state.reason === 'too-few'
        ? 'Too few clicks heard. Try again.'
        : 'Timing was uneven. Try again.';
  }
}

const MIC_OFF_TEXT = 'Turn the mic on to measure.';

/** "Measure latency": a click test that sets the latency adjustment (VC-024). */
export function LatencyCalibration({
  audio,
  stream,
  controller,
  onMeasured,
}: LatencyCalibrationProps) {
  const running = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().running,
  );
  // The session and the stream it listens to; a session for another stream counts as none.
  const [current, setCurrent] = useState<{ session: CalibrationSession; stream: MediaStream }>();
  const session = current && current.stream === stream ? current.session : undefined;
  const state = useSyncExternalStore(
    session?.subscribe ?? idleSubscribe,
    session?.getState ?? idleState,
  );
  const onMeasuredRef = useRef(onMeasured);
  useEffect(() => {
    onMeasuredRef.current = onMeasured;
  });

  // A run starting, the mic stream changing or going, a new session and unmounting all cancel
  // the measurement (cancel does nothing once it has ended).
  const active = current?.session;
  useEffect(() => {
    if (!active) return;
    if (running) active.cancel();
    return () => active.cancel();
  }, [active, running, stream]);

  const measuring = state.kind === 'running';
  const handleClick = () => {
    if (measuring) {
      session?.cancel();
      return;
    }
    if (!stream) return;
    const ctx = audio.get();
    void Promise.resolve(ctx.resume()).catch(() => {});
    const next = createCalibrationSession({
      ctx,
      stream,
      onEnd: (result) => {
        if (result.kind === 'done') onMeasuredRef.current(result.offsetMs);
      },
    });
    next.start();
    setCurrent({ session: next, stream });
  };

  return (
    <div className="calibration">
      <button
        type="button"
        className="btn btn--secondary calibration__button"
        disabled={!stream || running}
        onClick={handleClick}
      >
        {measuring ? 'Cancel measuring' : 'Measure latency'}
      </button>
      <p className="calibration__status" aria-live="polite">
        {stream ? calibrationText(state) : MIC_OFF_TEXT}
      </p>
    </div>
  );
}
