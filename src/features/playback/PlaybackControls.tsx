import { useEffect, useRef, useState } from 'react';
import type { AudioContextHolder, Closable } from '../../audio/audioContext.ts';
import {
  createMixPlayer,
  MINE_TRACK_ID,
  mixTracks,
  type MixPlayer,
  type MixPlayerOptions,
} from '../../audio/mixPlayer.ts';
import type { AudioContextLike } from '../../audio/partPlayer.ts';
import { PROGRESSION_RAMP_SEC } from '../progression/progression.ts';
import { measureIndexAt } from '../../audio/playbackClock.ts';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import type { Score } from '../../score/types.ts';
import { selectNotes } from '../../score/voices.ts';

export type CreatePlayer = (
  ctx: AudioContextLike,
  score: Score,
  partId: string,
  voice?: string,
  options?: MixPlayerOptions,
) => MixPlayer;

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
  onRunStart?: (player: MixPlayer, fromQuarter: number, rate: number) => void;
  /** A run ends: `true` when the part played to its end; `false` on Stop, part or voice change or unmount. */
  onRunEnd?: (completed: boolean) => void;
  /** Mix values set from outside (progressive mode): while set, the Mix sliders are disabled
   * and show these values. */
  mixOverride?: MixOverride;
}

export interface MixOverride {
  minePercent: number;
  accompanimentPercent: number;
}

type Status = 'stopped' | 'playing' | 'paused';

const MIN_TEMPO_PERCENT = 50;
const MAX_TEMPO_PERCENT = 100;
const TEMPO_STEP_PERCENT = 5;
const VOLUME_STEP_PERCENT = 5;
const MINE_DEFAULT_PERCENT = 100;
const ACCOMPANIMENT_DEFAULT_PERCENT = 50;

/** Slider value of a track: the override, the moved value, or the default. */
function volumeOf(
  volumes: Record<string, number>,
  id: string,
  override: MixOverride | undefined,
): number {
  if (override) return overridePercent(override, id);
  return (
    volumes[id] ?? (id === MINE_TRACK_ID ? MINE_DEFAULT_PERCENT : ACCOMPANIMENT_DEFAULT_PERCENT)
  );
}

function overridePercent(override: MixOverride, id: string): number {
  return id === MINE_TRACK_ID ? override.minePercent : override.accompanimentPercent;
}

/** Volume percent of every track under `override`. */
function overrideVolumes(override: MixOverride, ids: readonly string[]): Record<string, number> {
  return Object.fromEntries(ids.map((id) => [id, overridePercent(override, id)]));
}

/** Printed number of the measure at `quarter`. */
function barAt(score: Score, quarter: number): string | undefined {
  return score.measures[measureIndexAt(score.measures, quarter)]?.number;
}

/** Play/Pause/Resume, Stop, a tempo slider and a volume slider per mix track. */
export function PlaybackControls({
  score,
  partId,
  voice,
  createPlayer = createMixPlayer,
  audio,
  onRunStart,
  onRunEnd,
  mixOverride,
}: PlaybackControlsProps) {
  const [status, setStatus] = useState<Status>('stopped');
  const [bar, setBar] = useState<string>();
  const [tempoPercent, setTempoPercent] = useState(MAX_TEMPO_PERCENT);
  const [shown, setShown] = useState({ score, partId, voice });
  // Volume percent per track id, only for sliders the user moved.
  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const [lastOverride, setLastOverride] = useState(mixOverride);
  // Only a context the controls created themselves (no `audio` holder) is kept and closed here.
  const ctxRef = useRef<(AudioContextLike & Closable) | undefined>(undefined);
  const playerRef = useRef<MixPlayer | undefined>(undefined);
  const runningRef = useRef(false);
  const onRunEndRef = useRef(onRunEnd);
  useEffect(() => {
    onRunEndRef.current = onRunEnd;
  });

  // A new score, part or voice starts in the stopped state (the effect below stops the old player).
  const selectionChanged =
    shown.score !== score || shown.partId !== partId || shown.voice !== voice;
  if (selectionChanged) {
    setShown({ score, partId, voice });
    setStatus('stopped');
    setBar(undefined);
    setVolumes({});
  }

  const tracks = mixTracks(score, partId, voice);
  const trackIds = tracks.map((t) => t.id);
  const overrideMine = mixOverride?.minePercent;
  const overrideAccompaniment = mixOverride?.accompanimentPercent;
  if (
    lastOverride?.minePercent !== overrideMine ||
    lastOverride?.accompanimentPercent !== overrideAccompaniment
  ) {
    setLastOverride(mixOverride);
    // Override turned off: its last values become the manual values, so nothing jumps. A new
    // selection in the same render starts from the defaults instead (its reset wins).
    if (lastOverride && !mixOverride && !selectionChanged) {
      setVolumes(overrideVolumes(lastOverride, trackIds));
    }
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

  // Pushes override changes to a live (or stopped, reused) player.
  const trackKey = trackIds.join('\n');
  useEffect(() => {
    const player = playerRef.current;
    if (!player || overrideMine === undefined || overrideAccompaniment === undefined) return;
    const override = { minePercent: overrideMine, accompanimentPercent: overrideAccompaniment };
    for (const id of trackKey.split('\n')) {
      player.setTrackGain(id, overridePercent(override, id) / 100, PROGRESSION_RAMP_SEC);
    }
  }, [overrideMine, overrideAccompaniment, trackKey]);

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

  const getPlayer = (): MixPlayer => {
    if (playerRef.current) return playerRef.current;
    const ctx = getContext();
    const moved = Object.entries(mixOverride ? overrideVolumes(mixOverride, trackIds) : volumes);
    const options: MixPlayerOptions | undefined =
      moved.length > 0
        ? { gains: Object.fromEntries(moved.map(([id, percent]) => [id, percent / 100])) }
        : undefined;
    const player = options
      ? createPlayer(ctx, score, partId, voice, options)
      : voice === undefined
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

  const handleVolume = (id: string, percent: number) => {
    setVolumes((current) => ({ ...current, [id]: percent }));
    playerRef.current?.setTrackGain(id, percent / 100);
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
      <fieldset>
        <legend>Mix</legend>
        {tracks.map((track) => {
          const percent = volumeOf(volumes, track.id, mixOverride);
          return (
            <div key={track.id}>
              <label>
                {track.mine ? 'My part' : track.label}{' '}
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={VOLUME_STEP_PERCENT}
                  value={percent}
                  disabled={mixOverride !== undefined}
                  onChange={(e) => handleVolume(track.id, Number(e.target.value))}
                />
              </label>{' '}
              <span>{`${percent}%`}</span>
            </div>
          );
        })}
        <p>Use headphones so the microphone hears only you.</p>
      </fieldset>
    </section>
  );
}
