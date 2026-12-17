import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createAudioContextHolder } from './audio/audioContext.ts';
import { mixTracks } from './audio/mixPlayer.ts';
import type { RunResult } from './audio/scoring.ts';
import { buildTempoMap } from './audio/tempoMap.ts';
import { HitSoFar } from './features/fullscreen/HitSoFar.tsx';
import { useFullScreen } from './features/fullscreen/useFullScreen.ts';
import { LatencyCalibration } from './features/calibration/LatencyCalibration.tsx';
import { LaneEditBar } from './features/lane/LaneEditBar.tsx';
import { PitchLane } from './features/lane/PitchLane.tsx';
import { useLaneEdit } from './features/lane/useLaneEdit.ts';
import { Lyrics } from './features/lyrics/Lyrics.tsx';
import { MicrophonePanel } from './features/microphone/MicrophonePanel.tsx';
import { useMicrophone } from './features/microphone/useMicrophone.ts';
import { PitchPanel } from './features/pitch/PitchPanel.tsx';
import { analyserSize, type PitchReading } from './features/pitch/usePitch.ts';
import { PlaybackControls } from './features/playback/PlaybackControls.tsx';
import {
  applyRun,
  initialProgress,
  PROGRESSION_STAGES,
} from './features/progression/progression.ts';
import { ProgressionPanel } from './features/progression/ProgressionPanel.tsx';
import { ScorePicker, type EditTarget } from './features/score/ScorePicker.tsx';
import { loadLatencyOffset, saveLatencyOffset } from './features/scoring/latencyStorage.ts';
import { AdvicePanel } from './features/scoring/AdvicePanel.tsx';
import { createScoringController } from './features/scoring/scoringController.ts';
import { ScoringPanel } from './features/scoring/ScoringPanel.tsx';
import { breathNotes, breathPoints } from './score/breaths.ts';
import { lyricLines, lyricSyllables } from './score/lyrics.ts';
import type { Score } from './score/types.ts';
import { selectNotes } from './score/voices.ts';

interface ScoreSelection {
  score: Score;
  partId: string;
  /** Selected voice of the part; undefined means all voices. */
  voice?: string;
}

export interface AppProps {
  /** Creates the shared AudioContext; tests pass a fake (jsdom has no Web Audio). */
  createAudioContext?: () => AudioContext;
  /** Called once per finished run (completed or stopped); VC-013 uses completed runs. */
  onRunResult?: (result: RunResult) => void;
}

/** The notes that are played and scored: the selected voice, or the whole part. */
function selectedNotes({ score, partId, voice }: ScoreSelection) {
  const part = score.parts.find((p) => p.id === partId);
  return part ? selectNotes(part, voice) : [];
}

const createBrowserAudioContext = () => new AudioContext();

function App({ createAudioContext = createBrowserAudioContext, onRunResult }: AppProps) {
  const [selection, setSelection] = useState<ScoreSelection>();
  const mic = useMicrophone();
  // One context for playback and mic analysis, so both share a clock (VC-011). Created lazily.
  const [audio] = useState(() => createAudioContextHolder(createAudioContext));
  useEffect(() => () => audio.close(), [audio]);

  // The latency adjustment lives here, so it survives ScoringPanel remounts (VC-013), and is
  // saved in the browser, so it holds across sessions (VC-024).
  const [userOffsetMs, setUserOffsetMs] = useState(loadLatencyOffset);
  const changeOffset = (ms: number) => {
    setUserOffsetMs(ms);
    saveLatencyOffset(ms);
  };
  const [progressive, setProgressive] = useState(false);
  const [progress, setProgress] = useState(initialProgress);
  // The run summary's "Loop bar(s) …" request for the transport (VC-023); a new object per click.
  const [loopRequest, setLoopRequest] = useState<{ from: string; to: string }>();
  // What "Edit in lane" edits and saves: the loaded score's bytes (VC-046).
  const [editTarget, setEditTarget] = useState<EditTarget>();

  // One scoring controller for the app's lifetime. The user offset and the run-end handler are
  // read when used (like refs), so changing them needs no new controller.
  const [{ scoring, setLatest }] = useState(() => {
    let latest: { userOffsetMs: number; onRunEnd?: (result: RunResult) => void } = {
      userOffsetMs: 0,
    };
    return {
      scoring: createScoringController({
        getLatencyInputs: () => {
          const ctx = audio.peek();
          if (!ctx) return { analysisWindowSec: 0 };
          return {
            outputLatency: ctx.outputLatency,
            baseLatency: ctx.baseLatency,
            analysisWindowSec: analyserSize(ctx.sampleRate) / ctx.sampleRate,
          };
        },
        getUserOffsetMs: () => latest.userOffsetMs,
        onRunEnd: (result) => latest.onRunEnd?.(result),
      }),
      setLatest: (next: typeof latest) => {
        latest = next;
      },
    };
  });
  const progressAvailable =
    selection !== undefined &&
    mixTracks(selection.score, selection.partId, selection.voice).length > 1;
  // A run still in its grace period is finished on unmount, so no timer reports it later.
  useEffect(() => () => scoring.flush(), [scoring]);
  useEffect(() => {
    setLatest({
      userOffsetMs,
      onRunEnd: (result) => {
        if (progressive && progressAvailable) setProgress((p) => applyRun(p, result).progress);
        onRunResult?.(result);
      },
    });
  });

  /** A new score, part or voice (or none): a pending run is finished first, so its result
   * cannot advance the new selection, then the stage starts over. */
  const changeSelection = (next: ScoreSelection | undefined) => {
    // Edits in the lane belong to the old selection: discarded (VC-046).
    laneEdit.stop();
    scoring.flush();
    scoring.clearLane();
    // The old run's strip and loop request don't belong to the new selection (VC-023).
    scoring.clearReport();
    setLoopRequest(undefined);
    setProgress(initialProgress());
    setSelection(next);
  };

  const mixOverride =
    progressive && progressAvailable ? PROGRESSION_STAGES[progress.stage] : undefined;

  const handleReading = (reading: PitchReading | null) => {
    // A null reading carries no time; it describes "now".
    const time = reading?.contextTime ?? audio.peek()?.currentTime;
    if (time !== undefined) scoring.addReading(reading, time);
  };

  // Full screen (VC-038): the `.practice` element itself, laid out by CSS, so nothing remounts.
  const practiceRef = useRef<HTMLDivElement>(null);
  const fullScreen = useFullScreen(practiceRef, {
    onExit: () =>
      practiceRef.current
        ?.querySelector<HTMLButtonElement>('.transport__fullscreen')
        ?.focus({ preventScroll: true }),
  });
  const isFullScreen = fullScreen.mode !== 'off';

  const micOn = mic.status === 'on' && !!mic.stream;
  const selectedPart = selection?.score.parts.find((p) => p.id === selection.partId);
  const laneNotes = useMemo(() => (selection ? selectedNotes(selection) : []), [selection]);
  const getContextTime = useCallback(() => audio.peek()?.currentTime, [audio]);
  const syllables = useMemo(
    () => (selection ? lyricSyllables(laneNotes, selection.score.measures) : []),
    [laneNotes, selection],
  );
  const lines = useMemo(() => lyricLines(syllables), [syllables]);
  // Where to breathe (VC-039), from the performed notes of the selected part or voice.
  const breaths = useMemo(
    () =>
      selection
        ? breathPoints(
            laneNotes,
            selection.score.measures,
            syllables,
            buildTempoMap(selection.score.tempos),
          )
        : [],
    [laneNotes, selection, syllables],
  );
  // The notes drawn, scored and played as the guide voice: each breath taken from a note is a
  // real gap (VC-039 fix). Lyrics and the breaths themselves come from the written notes.
  const sungNotes = useMemo(() => breathNotes(laneNotes, breaths), [laneNotes, breaths]);
  const laneEdit = useLaneEdit(editTarget, sungNotes);
  const partChip =
    selectedPart &&
    `${selectedPart.name}${selection?.voice !== undefined ? `, voice ${selection.voice}` : ''}`;
  const lane = selection && selectedPart && (
    <PitchLane
      controller={scoring}
      notes={laneEdit.drawn}
      measures={selection.score.measures}
      partLabel={
        selection.voice !== undefined
          ? `${selectedPart.name} voice ${selection.voice}`
          : selectedPart.name
      }
      getContextTime={getContextTime}
      breaths={breaths}
      onEditStart={laneEdit.start}
      edit={
        laneEdit.active
          ? {
              selected: laneEdit.selected,
              onSelect: laneEdit.select,
              low: laneEdit.low,
              high: laneEdit.high,
              onKeyDown: laneEdit.onKeyDown,
            }
          : undefined
      }
      editBar={
        <LaneEditBar
          info={laneEdit.info}
          count={laneEdit.count}
          error={laneEdit.error}
          canPrevious={laneEdit.canPrevious}
          canNext={laneEdit.canNext}
          canUp={laneEdit.canUp}
          canDown={laneEdit.canDown}
          canSave={laneEdit.canSave}
          onPrevious={laneEdit.previous}
          onNext={laneEdit.next}
          onUp={() => laneEdit.move(1)}
          onDown={() => laneEdit.move(-1)}
          onSave={laneEdit.save}
          onStop={laneEdit.stop}
        />
      }
    >
      {syllables.length > 0 && (
        <Lyrics
          controller={scoring}
          syllables={syllables}
          lines={lines}
          getContextTime={getContextTime}
          breaths={breaths}
        />
      )}
    </PitchLane>
  );

  return (
    <>
      <header className="app-header">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true" />
          <h1>Vocal Coach</h1>
        </div>
        {selection && selectedPart && (
          <div className="app-header__selection">
            <span className="app-header__title">{selection.score.title}</span>
            <span className="chip">{partChip}</span>
          </div>
        )}
        <MicrophonePanel mic={mic} />
      </header>
      <main className="app-main">
        <ScorePicker
          onSelect={(score, partId, voice) => changeSelection({ score, partId, voice })}
          onClear={() => {
            setEditTarget(undefined);
            changeSelection(undefined);
          }}
          onEditTarget={setEditTarget}
          omrUrl={import.meta.env.VITE_OMR_URL}
        />
        {(micOn || selection) && (
          <div
            className="practice"
            ref={practiceRef}
            data-fullscreen={isFullScreen ? fullScreen.mode : undefined}
          >
            <div className="practice__main">
              {micOn && mic.stream ? (
                <PitchPanel
                  stream={mic.stream}
                  audio={audio}
                  onReading={handleReading}
                  fullScreen={isFullScreen}
                >
                  {lane}
                </PitchPanel>
              ) : (
                <div className="card placeholder">
                  {/* As tall as the Pitch card's head, so the lane stays put when the mic turns
                      on or off (VC-025). */}
                  <p className="placeholder__message">
                    Your pitch shows here while the mic listens.
                  </p>
                  {lane}
                </div>
              )}
              {selection && <AdvicePanel controller={scoring} />}
            </div>
            <div className="practice__side">
              {selection && (
                <ScoringPanel
                  controller={scoring}
                  userOffsetMs={userOffsetMs}
                  onUserOffsetMsChange={changeOffset}
                  measures={selection.score.measures}
                  onLoopBars={(range) => setLoopRequest({ ...range })}
                >
                  <LatencyCalibration
                    audio={audio}
                    stream={micOn ? mic.stream : undefined}
                    controller={scoring}
                    onMeasured={changeOffset}
                  />
                </ScoringPanel>
              )}
              {selection && (
                <ProgressionPanel
                  enabled={progressive}
                  available={progressAvailable}
                  progress={progress}
                  onToggle={setProgressive}
                  onReset={() => setProgress(initialProgress())}
                />
              )}
            </div>
            {selection && (
              <PlaybackControls
                score={selection.score}
                partId={selection.partId}
                voice={selection.voice}
                mineNotes={sungNotes}
                audio={audio}
                onRunStart={(player, fromQuarter, rate, toQuarter) =>
                  scoring.startRun({
                    player,
                    notes: sungNotes,
                    map: buildTempoMap(selection.score.tempos),
                    rate,
                    fromQuarter,
                    toQuarter,
                  })
                }
                onRunEnd={(completed) => scoring.endRun(completed)}
                onStop={() => {
                  // A pass in its grace period (Stop in a loop gap) is reported first.
                  scoring.flush();
                  scoring.clearLane();
                }}
                mixOverride={mixOverride}
                rangeRequest={loopRequest}
                onEnterFullScreen={fullScreen.enter}
                locked={laneEdit.active}
                fullScreen={
                  isFullScreen
                    ? {
                        title: selection.score.title ?? '',
                        partLabel: partChip ?? '',
                        status: <HitSoFar controller={scoring} />,
                        onExit: fullScreen.exit,
                      }
                    : undefined
                }
              />
            )}
          </div>
        )}
      </main>
    </>
  );
}

export default App;
