import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AudioContextHolder, Closable } from '../../audio/audioContext.ts';
import {
  createMixPlayer,
  MINE_TRACK_ID,
  mixTracks,
  type MixPlayer,
  type MixPlayerOptions,
} from '../../audio/mixPlayer.ts';
import { firstNote } from '../../audio/firstNote.ts';
import { midiToNoteName } from '../../audio/notes.ts';
import type { AudioContextLike } from '../../audio/partPlayer.ts';
import { playReferenceTone, type ReferenceTone } from '../../audio/referenceTone.ts';
import { PROGRESSION_RAMP_SEC } from '../progression/progression.ts';
import { measureIndexAt } from '../../audio/playbackClock.ts';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import type { Note, Score } from '../../score/types.ts';
import { selectNotes } from '../../score/voices.ts';
import { resolveBarRange } from './barRange.ts';
import { formatClock, loopText, rangeTimes } from './transportTime.ts';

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
  /** Notes of the user's own track (the guide voice) instead of the score's: the selected notes
   * with the breaths cut out (VC-039). Accompaniment tracks are unchanged. */
  mineNotes?: Note[];
  /** Player factory; tests pass a fake (jsdom has no Web Audio). */
  createPlayer?: CreatePlayer;
  /** Shared AudioContext (used on the first Play, never closed here). Without it the controls
   * create their own context and close it on unmount. */
  audio?: AudioContextHolder<AudioContextLike & Closable>;
  /** A run starts: Play from stopped, or the next pass of a loop. Pause/Resume and tempo changes
   * stay in the same run. `toQuarter` is set when a "To bar" is given. */
  onRunStart?: (player: MixPlayer, fromQuarter: number, rate: number, toQuarter?: number) => void;
  /** A run ends: `true` when the part (or bar range) played to its end; `false` on Stop, part or
   * voice change or unmount. */
  onRunEnd?: (completed: boolean) => void;
  /** The Stop button was clicked (playing, paused or in a loop gap), after `onRunEnd(false)`. */
  onStop?: () => void;
  /** Mix values set from outside (progressive mode): while set, the Mix sliders are disabled
   * and show these values. */
  mixOverride?: MixOverride;
  /** Plays the first note on "Hear first note"; tests pass a spy. */
  playTone?: (ctx: AudioContextLike, midi: number) => ReferenceTone;
  /** Sets From bar, To bar and Loop (VC-023's "Loop bar(s) …" shortcut), stopping playback
   * first, and focuses Play. Applied once per new object, so the same values in a new object
   * apply again. It never starts playback. */
  rangeRequest?: { from: string; to: string };
  /** Shows a "Full screen" button after Stop that calls this (VC-038). */
  onEnterFullScreen?: () => void;
  /** Set while the practice region is full screen: the controls also render its top bar and
   * the read-only time, tempo and loop row, and focus Play. */
  fullScreen?: FullScreenInfo;
  /** Edit mode in the lane (VC-046): when it turns true, a run stops as on Stop, and every
   * control is disabled while it stays true. */
  locked?: boolean;
}

export interface FullScreenInfo {
  /** The score title. */
  title: string;
  /** The part pill's text, e.g. "Soprano" or "Tenor, voice 2". */
  partLabel: string;
  /** Shown after the spacer (the "Hit so far" value). */
  status?: ReactNode;
  /** The "Exit full screen (Esc)" button. */
  onExit: () => void;
}

export interface MixOverride {
  minePercent: number;
  accompanimentPercent: number;
}

type Status = 'stopped' | 'playing' | 'paused';

/** Silent breath between two passes of a loop, in seconds. */
export const LOOP_GAP_SEC = 1;

/** The range a run plays: `toQuarter` only when a "To bar" is given. */
interface PlayRange {
  fromQuarter: number;
  toQuarter?: number;
}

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

const PlayIcon = () => (
  <svg className="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M8 5v14l11-7z" fill="currentColor" />
  </svg>
);

const PauseIcon = () => (
  <svg className="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" />
  </svg>
);

const SpeakerIcon = () => (
  <svg className="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path
      d="M4 9v6h4l5 4V5L8 9zM16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const StopIcon = () => (
  <svg className="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M7 7h10v10H7z" fill="currentColor" />
  </svg>
);

/** Full screen's top bar: title, part pill, "Bar N of M", the status slot and Exit. */
function FullScreenTop({
  info,
  bar,
  lastBar,
}: {
  info: FullScreenInfo;
  bar: string | undefined;
  lastBar: string;
}) {
  return (
    <div className="fs-top">
      <span className="fs-top__title">{info.title}</span>
      <span className="chip fs-top__part">{info.partLabel}</span>
      <span className="fs-top__bar">
        Bar <span className="fs-top__value fs-top__bar-value">{bar ?? '–'}</span> of {lastBar}
      </span>
      <span className="fs-top__spacer" />
      {info.status}
      <button type="button" className="btn btn--secondary fs-top__exit" onClick={info.onExit}>
        {/* One flex item, so the space stays; " full screen (Esc)" is visually hidden on
            narrow screens but stays in the accessible name. */}
        <span>
          Exit <span className="fs-top__exit-more">full screen (Esc)</span>
        </span>
      </button>
    </div>
  );
}

/** Play/Pause/Resume, Stop, a tempo slider and a volume slider per mix track. */
export function PlaybackControls({
  score,
  partId,
  voice,
  mineNotes,
  createPlayer = createMixPlayer,
  audio,
  onRunStart,
  onRunEnd,
  onStop,
  mixOverride,
  playTone = playReferenceTone,
  rangeRequest,
  onEnterFullScreen,
  fullScreen,
  locked = false,
}: PlaybackControlsProps) {
  const [status, setStatus] = useState<Status>('stopped');
  const [bar, setBar] = useState<string>();
  const [tempoPercent, setTempoPercent] = useState(MAX_TEMPO_PERCENT);
  const [shown, setShown] = useState({ score, partId, voice });
  // Volume percent per track id, only for sliders the user moved.
  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const [lastOverride, setLastOverride] = useState(mixOverride);
  const [fromBar, setFromBar] = useState('');
  const [toBar, setToBar] = useState('');
  const [loop, setLoop] = useState(false);
  // Loop pass shown as "Loop n" (1 on the first pass).
  const [pass, setPass] = useState(0);
  // Between two loop passes: the status stays `playing` (or `paused`), but nothing sounds.
  const [inGap, setInGap] = useState(false);
  // Bumped by a range request, so Play is focused after the render it causes.
  const [, setFocusTick] = useState(0);
  // Live copy of `inGap`: onEnded (a timer) enters the gap before React re-renders, so click
  // handlers decide from this ref, not from the render's `inGap`.
  const inGapRef = useRef(false);
  // Only a context the controls created themselves (no `audio` holder) is kept and closed here.
  const ctxRef = useRef<(AudioContextLike & Closable) | undefined>(undefined);
  const playerRef = useRef<MixPlayer | undefined>(undefined);
  // The sounding "Hear first note" tone, if any.
  const toneRef = useRef<ReferenceTone | undefined>(undefined);
  const runningRef = useRef(false);
  const onRunEndRef = useRef(onRunEnd);
  const loopRef = useRef(loop);
  const rangeRef = useRef<PlayRange>({ fromQuarter: 0 });
  const gapTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Starts the next loop pass with the current props; set each render.
  const nextPassRef = useRef<() => void>(() => {});
  // Applies a range request with the current render's state and handlers; set each render.
  const applyRangeRef = useRef<(request: { from: string; to: string }) => void>(() => {});
  // Stops a run (playing, paused or in a loop gap) as Stop does; set each render (VC-046).
  const lockRef = useRef<() => void>(() => {});
  const playButtonRef = useRef<HTMLButtonElement>(null);
  // Set when a range request wants Play focused once the fields are re-enabled and re-rendered.
  const focusPlayRef = useRef(false);
  // Full screen's elapsed time (state, changes at most once a second) and progress fill (written
  // straight to the DOM each frame; `fractionRef` keeps the last value for a paused remount).
  const [elapsedText, setElapsedText] = useState('0:00');
  const fillRef = useRef<HTMLDivElement>(null);
  const fractionRef = useRef(0);
  const isFullScreen = fullScreen !== undefined;
  useEffect(() => {
    onRunEndRef.current = onRunEnd;
    loopRef.current = loop;
  });

  const clearGapTimer = () => {
    clearTimeout(gapTimerRef.current);
    gapTimerRef.current = undefined;
  };

  const stopTone = () => {
    toneRef.current?.stop();
    toneRef.current = undefined;
  };

  const setGap = (on: boolean) => {
    inGapRef.current = on;
    setInGap(on);
  };

  // A new score, part or voice starts in the stopped state (the effect below stops the old player).
  const selectionChanged =
    shown.score !== score || shown.partId !== partId || shown.voice !== voice;
  if (selectionChanged) {
    setShown({ score, partId, voice });
    setStatus('stopped');
    setBar(undefined);
    setVolumes({});
    setFromBar('');
    setToBar('');
    setLoop(false);
    setPass(0);
    setInGap(false);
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
      toneRef.current?.stop();
      toneRef.current = undefined;
      clearTimeout(gapTimerRef.current);
      gapTimerRef.current = undefined;
      inGapRef.current = false;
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

  // The time range full screen shows: From–To, or the whole piece (VC-038).
  const timeRange = resolveBarRange(score.measures, fromBar, toBar);
  const timeFrom = timeRange.ok ? timeRange.fromQuarter : 0;
  const timeTo = timeRange.ok
    ? timeRange.toQuarter
    : (score.measures.at(-1)?.startQuarter ?? 0) + (score.measures.at(-1)?.durationQuarter ?? 0);
  const rate = tempoPercent / 100;

  useEffect(() => {
    if (status !== 'playing' || inGap) return;
    const map = buildTempoMap(score.tempos);
    let shownText: string | undefined;
    let frame = requestAnimationFrame(function update() {
      const player = playerRef.current;
      if (player) {
        // At the range end the position is clamped to `toQuarter`, the start of the next bar:
        // keep showing the last bar of the range.
        const quarter = player.positionQuarter();
        const to = rangeRef.current.toQuarter;
        if (to === undefined || quarter < to) setBar(barAt(score, quarter));
        const times = rangeTimes(map, rate, timeFrom, timeTo, quarter);
        fractionRef.current = times.fraction;
        if (fillRef.current) fillRef.current.style.width = `${times.fraction * 100}%`;
        const text = formatClock(times.elapsedSec);
        if (text !== shownText) {
          shownText = text;
          setElapsedText(text);
        }
      }
      frame = requestAnimationFrame(update);
    });
    return () => cancelAnimationFrame(frame);
  }, [status, inGap, score, rate, timeFrom, timeTo]);

  // Stopped, gap and paused values of the progress fill (playing is written by the loop above).
  useLayoutEffect(() => {
    if (status === 'stopped') fractionRef.current = 0;
    else if (inGap) fractionRef.current = 1;
    if (fillRef.current) fillRef.current.style.width = `${fractionRef.current * 100}%`;
  }, [status, inGap, isFullScreen]);

  // Entering full screen puts focus on Play (or Pause or Resume).
  useEffect(() => {
    if (isFullScreen) playButtonRef.current?.focus({ preventScroll: true });
  }, [isFullScreen]);

  // One application per request object (VC-023); `undefined` does nothing.
  useEffect(() => {
    if (rangeRequest) applyRangeRef.current(rangeRequest);
  }, [rangeRequest]);

  // Locking (edit mode in the lane) stops any run first, exactly like Stop (VC-046).
  useEffect(() => {
    if (locked) lockRef.current();
  }, [locked]);

  // After a range request has been applied and rendered (Play enabled again), Play gets focus.
  useEffect(() => {
    if (!focusPlayRef.current) return;
    focusPlayRef.current = false;
    playButtonRef.current?.focus();
  });

  useEffect(() => {
    nextPassRef.current = () => {
      const player = playerRef.current;
      if (!player) return;
      setGap(false);
      setPass((n) => n + 1);
      startPass(player);
    };
  });

  const part = score.parts.find((p) => p.id === partId);
  if (!part || selectNotes(part, voice).length === 0) return null;

  const range = resolveBarRange(score.measures, fromBar, toBar);
  const first = range.ok
    ? firstNote(
        selectNotes(part, voice),
        fromBar.trim() === '' ? 0 : range.fromQuarter,
        toBar.trim() === '' ? undefined : range.toQuarter,
      )
    : undefined;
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
      moved.length > 0 || mineNotes
        ? {
            ...(moved.length > 0 && {
              gains: Object.fromEntries(moved.map(([id, percent]) => [id, percent / 100])),
            }),
            ...(mineNotes && { mineNotes }),
          }
        : undefined;
    const player = options
      ? createPlayer(ctx, score, partId, voice, options)
      : voice === undefined
        ? createPlayer(ctx, score, partId)
        : createPlayer(ctx, score, partId, voice);
    player.setRate(rate);
    player.onEnded = () => {
      if (playerRef.current !== player) return;
      setBar(undefined);
      if (runningRef.current) {
        runningRef.current = false;
        onRunEndRef.current?.(true);
      }
      if (loopRef.current) {
        setGap(true);
        clearGapTimer();
        gapTimerRef.current = setTimeout(() => {
          gapTimerRef.current = undefined;
          nextPassRef.current();
        }, LOOP_GAP_SEC * 1000);
      } else {
        setStatus('stopped');
        setPass(0);
      }
    };
    playerRef.current = player;
    return player;
  };

  /** Starts a run (a first Play or a loop pass) over `rangeRef`. */
  const startPass = (player: MixPlayer) => {
    const { fromQuarter, toQuarter } = rangeRef.current;
    fractionRef.current = 0;
    setElapsedText('0:00');
    void Promise.resolve(getContext().resume()).catch(() => {});
    runningRef.current = true;
    if (toQuarter === undefined) {
      player.play(fromQuarter);
      onRunStart?.(player, fromQuarter, rate);
    } else {
      player.play(fromQuarter, toQuarter);
      onRunStart?.(player, fromQuarter, rate, toQuarter);
    }
  };

  const handleHearFirstNote = () => {
    if (!first) return;
    stopTone();
    const ctx = getContext();
    void Promise.resolve(ctx.resume()).catch(() => {});
    toneRef.current = playTone(ctx, first.midi);
  };

  const handlePlayPause = () => {
    stopTone();
    const player = getPlayer();
    if (inGapRef.current) {
      if (status === 'playing') {
        clearGapTimer();
        setStatus('paused');
      } else {
        // Resume in the gap: the next pass starts at once.
        setStatus('playing');
        nextPassRef.current();
      }
      return;
    }
    if (status === 'playing') {
      player.pause();
      setStatus('paused');
    } else if (status === 'paused') {
      void Promise.resolve(getContext().resume()).catch(() => {});
      player.play();
      setStatus('playing');
    } else {
      if (!range.ok) return;
      rangeRef.current =
        fromBar.trim() === '' && toBar.trim() === ''
          ? { fromQuarter: 0 }
          : {
              fromQuarter: range.fromQuarter,
              toQuarter: toBar.trim() === '' ? undefined : range.toQuarter,
            };
      setStatus('playing');
      setPass(1);
      startPass(player);
    }
    setBar(barAt(score, player.positionQuarter()));
  };

  const handleStop = () => {
    clearGapTimer();
    if (!inGapRef.current) playerRef.current?.stop();
    setGap(false);
    setPass(0);
    setStatus('stopped');
    setBar(undefined);
    endRun(false);
    onStop?.();
  };

  lockRef.current = () => {
    stopTone();
    if (status !== 'stopped' || inGapRef.current) handleStop();
  };

  applyRangeRef.current = ({ from, to }) => {
    if (status !== 'stopped' || inGapRef.current) handleStop();
    setFromBar(from);
    setToBar(to);
    setLoop(true);
    loopRef.current = true;
    focusPlayRef.current = true;
    // The fields may not change (same values again): re-render anyway, so the focus effect runs.
    setFocusTick((n) => n + 1);
  };

  const handleLoop = (on: boolean) => {
    setLoop(on);
    loopRef.current = on;
    if (!on && inGapRef.current) {
      // Turned off between passes: playback stops at once.
      clearGapTimer();
      setGap(false);
      setPass(0);
      setStatus('stopped');
    }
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
  const shownBar = status !== 'stopped' && !inGap ? bar : undefined;
  const totalText = formatClock(
    rangeTimes(buildTempoMap(score.tempos), rate, timeFrom, timeTo, undefined).totalSec,
  );

  return (
    <section aria-label="Playback" className="card transport">
      <div className="transport__buttons">
        <button
          type="button"
          ref={playButtonRef}
          className="btn btn--round btn--primary"
          onClick={handlePlayPause}
          disabled={locked || (status === 'stopped' && !range.ok)}
        >
          {status === 'playing' ? <PauseIcon /> : <PlayIcon />}
          <span className="visually-hidden">{label}</span>
        </button>{' '}
        <button
          type="button"
          className="btn btn--round btn--secondary"
          onClick={handleStop}
          disabled={locked || status === 'stopped'}
        >
          <StopIcon />
          <span className="visually-hidden">Stop</span>
        </button>
        {onEnterFullScreen && (
          <>
            {' '}
            <button
              type="button"
              className="btn btn--secondary transport__fullscreen"
              onClick={onEnterFullScreen}
              disabled={locked}
            >
              Full screen
            </button>
          </>
        )}
      </div>
      {fullScreen && (
        <FullScreenTop
          info={fullScreen}
          bar={shownBar}
          lastBar={score.measures.at(-1)?.number ?? '–'}
        />
      )}
      {fullScreen && (
        <div className="transport__fs">
          <span className="transport__fs-time" data-time="elapsed">
            {status === 'stopped' ? '0:00' : inGap ? totalText : elapsedText}
          </span>
          <div className="transport__progress" aria-hidden="true">
            <div className="transport__progress-fill" ref={fillRef} />
          </div>
          <span className="transport__fs-time" data-time="total">
            {totalText}
          </span>
          <span className="transport__fs-text transport__fs-tempo">{`Tempo ${tempoPercent}%`}</span>
          <span className="transport__fs-text transport__fs-loop">
            {loopText(loop, fromBar, toBar, score.measures)}
          </span>
        </div>
      )}
      <div className="transport__readouts">
        {status !== 'stopped' && !inGap && bar !== undefined && <p>{`Bar ${bar}`}</p>}
        {status !== 'stopped' && loop && pass > 0 && <p>{`Loop ${pass}`}</p>}
      </div>
      <div className="transport__first-note">
        <p>
          <span className="transport__first-note-label">First note:</span>{' '}
          <span className="transport__first-note-name">
            {first ? midiToNoteName(first.midi) : '–'}
          </span>
        </p>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={handleHearFirstNote}
          disabled={locked || status !== 'stopped' || first === undefined}
        >
          <SpeakerIcon />
          Hear first note
        </button>
      </div>
      <div className="transport__tempo">
        <label className="field">
          Tempo{' '}
          <input
            type="range"
            min={MIN_TEMPO_PERCENT}
            max={MAX_TEMPO_PERCENT}
            step={TEMPO_STEP_PERCENT}
            value={tempoPercent}
            disabled={locked}
            onChange={(e) => handleTempo(Number(e.target.value))}
          />
        </label>
        <p>{`Tempo: ${tempoPercent}% (${bpm} BPM)`}</p>
      </div>
      <fieldset className="transport__bars">
        <legend>Bars</legend>
        <label className="field">
          From bar{' '}
          <input
            type="text"
            size={4}
            value={fromBar}
            disabled={locked || status !== 'stopped'}
            onChange={(e) => setFromBar(e.target.value)}
          />
        </label>{' '}
        <label className="field">
          To bar{' '}
          <input
            type="text"
            size={4}
            value={toBar}
            disabled={locked || status !== 'stopped'}
            onChange={(e) => setToBar(e.target.value)}
          />
        </label>{' '}
        <label className="switch">
          <input
            type="checkbox"
            className="switch__input"
            checked={loop}
            disabled={locked}
            onChange={(e) => handleLoop(e.target.checked)}
          />{' '}
          Loop
        </label>
        {/* Always rendered, so the range error appearing never pushes the mix down (VC-025). */}
        <div className="transport__bars-message">
          {!range.ok && (
            <p role="alert" className="alert">
              {range.error}
            </p>
          )}
        </div>
      </fieldset>
      <fieldset className="mix-grid">
        <legend>Mix</legend>
        {tracks.map((track) => {
          const percent = volumeOf(volumes, track.id, mixOverride);
          return (
            <div key={track.id} className="mix-grid__row">
              <label className="field">
                {track.mine ? 'My part' : track.label}{' '}
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={VOLUME_STEP_PERCENT}
                  value={percent}
                  disabled={locked || mixOverride !== undefined}
                  onChange={(e) => handleVolume(track.id, Number(e.target.value))}
                />
              </label>{' '}
              <span className="mix-grid__value">{`${percent}%`}</span>
            </div>
          );
        })}
        <p className="mix-grid__hint">Use headphones so the microphone hears only you.</p>
      </fieldset>
    </section>
  );
}
