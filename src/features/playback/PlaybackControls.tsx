import { useEffect, useRef, useState } from 'react';
import type { AudioContextHolder, Closable } from '../../audio/audioContext.ts';
import {
  createPartPlayer,
  type AudioContextLike,
  type PartPlayer,
} from '../../audio/partPlayer.ts';
import { measureIndexAt } from '../../audio/playbackClock.ts';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import type { Score } from '../../score/types.ts';
import { selectNotes } from '../../score/voices.ts';

export type CreatePlayer = (
  ctx: AudioContextLike,
  score: Score,
  partId: string,
  voice?: string,
) => PartPlayer;

export interface PlaybackControlsProps {
  score: Score;
  partId: string;
  /** Voice of the part to play (`note.voice`); undefined plays all voices. */
  voice?: string;
  /** Player factory; tests pass a fake (jsdom has no Web Audio). */
  createPlayer?: CreatePlayer;
  /** Shared AudioContext (used on the first Play, never closed here). Without it the controls
   * create their own context and close it on unmount. */
  audio?: AudioContextHolder<AudioContextLike & Closable>;
  /** A run starts: Play from stopped. Pause/Resume and tempo changes stay in the same run. */
  onRunStart?: (player: PartPlayer, fromQuarter: number, rate: number) => void;
  /** A run ends: `true` when the part played to its end; `false` on Stop, part or voice change or unmount. */
  onRunEnd?: (completed: boolean) => void;
}

type Status = 'stopped' | 'playing' | 'paused';

const MIN_TEMPO_PERCENT = 50;
const MAX_TEMPO_PERCENT = 100;
const TEMPO_STEP_PERCENT = 5;

/** Printed number of the measure at `quarter`. */
function barAt(score: Score, quarter: number): string | undefined {
  return score.measures[measureIndexAt(score.measures, quarter)]?.number;
}

/** Play/Pause/Resume, Stop and a tempo slider for the selected part. */
export function PlaybackControls({
  score,
  partId,
  voice,
  createPlayer = createPartPlayer,
  audio,
  onRunStart,
  onRunEnd,
}: PlaybackControlsProps) {
  const [status, setStatus] = useState<Status>('stopped');
  const [bar, setBar] = useState<string>();
  const [tempoPercent, setTempoPercent] = useState(MAX_TEMPO_PERCENT);
  const [shown, setShown] = useState({ score, partId, voice });
  // Only a context the controls created themselves (no `audio` holder) is kept and closed here.
  const ctxRef = useRef<(AudioContextLike & Closable) | undefined>(undefined);
  const playerRef = useRef<PartPlayer | undefined>(undefined);
  const runningRef = useRef(false);
  const onRunEndRef = useRef(onRunEnd);
  useEffect(() => {
    onRunEndRef.current = onRunEnd;
  });

  // A new score, part or voice starts in the stopped state (the effect below stops the old player).
  if (shown.score !== score || shown.partId !== partId || shown.voice !== voice) {
    setShown({ score, partId, voice });
    setStatus('stopped');
    setBar(undefined);
  }

  useEffect(() => {
    return () => {
      playerRef.current?.stop();
      playerRef.current = undefined;
      if (runningRef.current) {
        runningRef.current = false;
        onRunEndRef.current?.(false);
      }
    };
  }, [score, partId, voice]);

  useEffect(() => {
    return () => {
      void ctxRef.current?.close();
      ctxRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (status !== 'playing') return;
    let frame = requestAnimationFrame(function update() {
      const player = playerRef.current;
      if (player) setBar(barAt(score, player.positionQuarter()));
      frame = requestAnimationFrame(update);
    });
    return () => cancelAnimationFrame(frame);
  }, [status, score]);

  const part = score.parts.find((p) => p.id === partId);
  if (!part || selectNotes(part, voice).length === 0) return null;

  const rate = tempoPercent / 100;
  const bpm = Math.round(buildTempoMap(score.tempos).segments[0].bpm * rate);

  // Created on the first Play click (a user gesture), so autoplay rules are met.
  const getContext = (): AudioContextLike =>
    audio?.get() ?? (ctxRef.current ??= new AudioContext());

  const endRun = (completed: boolean) => {
    if (!runningRef.current) return;
    runningRef.current = false;
    onRunEnd?.(completed);
  };

  const getPlayer = (): PartPlayer => {
    if (playerRef.current) return playerRef.current;
    const ctx = getContext();
    const player =
      voice === undefined
        ? createPlayer(ctx, score, partId)
        : createPlayer(ctx, score, partId, voice);
    player.setRate(rate);
    player.onEnded = () => {
      if (playerRef.current !== player) return;
      setStatus('stopped');
      setBar(undefined);
      if (runningRef.current) {
        runningRef.current = false;
        onRunEndRef.current?.(true);
      }
    };
    playerRef.current = player;
    return player;
  };

  const handlePlayPause = () => {
    const player = getPlayer();
    if (status === 'playing') {
      player.pause();
      setStatus('paused');
    } else {
      void Promise.resolve(getContext().resume()).catch(() => {});
      player.play();
      setStatus('playing');
      if (status === 'stopped') {
        runningRef.current = true;
        onRunStart?.(player, 0, rate);
      }
    }
    setBar(barAt(score, player.positionQuarter()));
  };

  const handleStop = () => {
    playerRef.current?.stop();
    setStatus('stopped');
    setBar(undefined);
    endRun(false);
  };

  const handleTempo = (percent: number) => {
    setTempoPercent(percent);
    playerRef.current?.setRate(percent / 100);
  };

  const label = status === 'playing' ? 'Pause' : status === 'paused' ? 'Resume' : 'Play';

  return (
    <section aria-label="Playback">
      <button type="button" onClick={handlePlayPause}>
        {label}
      </button>{' '}
      <button type="button" onClick={handleStop} disabled={status === 'stopped'}>
        Stop
      </button>
      <label>
        Tempo{' '}
        <input
          type="range"
          min={MIN_TEMPO_PERCENT}
          max={MAX_TEMPO_PERCENT}
          step={TEMPO_STEP_PERCENT}
          value={tempoPercent}
          onChange={(e) => handleTempo(Number(e.target.value))}
        />
      </label>
      <p>{`Tempo: ${tempoPercent}% (${bpm} BPM)`}</p>
      {status !== 'stopped' && bar !== undefined && <p>{`Bar ${bar}`}</p>}
    </section>
  );
}
