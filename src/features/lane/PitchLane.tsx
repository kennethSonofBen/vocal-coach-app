import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  BAR_LABEL_Y,
  barLines,
  LANE_HEIGHT,
  LANE_WIDTH,
  laneBars,
  laneRange,
  laneWidth,
  laneWindow,
  laneX,
  laneY,
  liveBarIndex,
  pitchLabels,
  PLOT_LIMIT,
  PLOT_TOP,
  previewBars,
  traceSegments,
  type LaneMode,
} from '../../audio/lane.ts';
import { breathCuePhase, breathTintEnd, type BreathPoint } from '../../score/breaths.ts';
import type { Measure, Note } from '../../score/types.ts';
import type { LaneData, ScoringController } from '../scoring/scoringController.ts';

export interface PitchLaneProps {
  controller: Pick<ScoringController, 'subscribe' | 'getSnapshot' | 'getLane' | 'positionAtTime'>;
  notes: Note[];
  measures: Measure[];
  /** e.g. "Voice" or "Choir voice 2". */
  partLabel: string;
  getContextTime: () => number | undefined;
  /** Shown between the lane and its legend (the lyrics, VC-027). */
  children?: ReactNode;
  /** Where to breathe (VC-039): tints and marks in the lane, and a cue before each one. */
  breaths?: BreathPoint[];
}

const NO_BREATHS: BreathPoint[] = [];

const BAR_HEIGHT = 20;
/** The newest trace point must be this close behind the playhead for the dot to show. */
const DOT_MAX_LAG = 1;

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const percent = (value: number, of: number) => `${(value / of) * 100}%`;

/** The last playhead position seen for a run. */
interface View {
  lane: LaneData | undefined;
  position: number | undefined;
}

/** The part's notes as bars and the sung pitch as a line, scrolling with the playhead. */
export function PitchLane({
  controller,
  notes,
  measures,
  partLabel,
  getContextTime,
  children,
  breaths = NO_BREATHS,
}: PitchLaneProps) {
  const { running } = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [mode] = useState<LaneMode>(() => (reducedMotion() ? 'page' : 'scroll'));
  const [view, setView] = useState<View>({ lane: undefined, position: undefined });
  // Read as an external store, so clearing the lane (Stop, VC-034) redraws the preview.
  const lane = useSyncExternalStore(controller.subscribe, controller.getLane);

  // One render per animation frame while a run is running; no frame is requested otherwise.
  useEffect(() => {
    if (!running) return;
    let id = 0;
    const tick = () => {
      const lane = controller.getLane();
      const time = getContextTime();
      const position = time === undefined ? undefined : controller.positionAtTime(time);
      setView((prev) => ({
        lane,
        position: position ?? (prev.lane === lane ? prev.position : undefined),
      }));
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running, controller, getContextTime]);

  const sounding = useMemo(() => notes.filter((n) => n.durationQuarter > 0), [notes]);
  const midis = useMemo(() => sounding.map((n) => n.midi), [sounding]);
  const range = useMemo(() => laneRange(midis), [midis]);
  const width = useMemo(() => laneWidth(measures), [measures]);
  const labels = useMemo(() => pitchLabels(midis, range), [midis, range]);

  let position: number;
  let bars;
  let newest;
  if (lane) {
    position = view.lane === lane && view.position !== undefined ? view.position : lane.fromQuarter;
    newest = lane.trace.at(-1);
    bars = laneBars(lane.targets, lane.judgements, {
      heardUpTo: newest?.quarter ?? -Infinity,
      running: lane.running,
    });
  } else {
    position = sounding.length > 0 ? Math.min(...sounding.map((n) => n.startQuarter)) : 0;
    bars = previewBars(sounding);
  }
  const span = laneWindow(position, mode, width);
  const live = liveBarIndex(bars, newest);
  const segments = lane ? traceSegments(lane.trace, span, range, position) : [];
  const lines = barLines(measures, span);
  const playheadX = laneX(position, span);
  const showDot =
    !!lane?.running &&
    newest !== undefined &&
    newest.midi !== null &&
    position - newest.quarter < DOT_MAX_LAG;
  // The cue shows only while a run is running (not paused, stopped, in the preview or a gap):
  // "Breathe next" during the beat before a breath, "Breathe" during the breath itself.
  const cuePhase = running && !!lane?.running ? breathCuePhase(breaths, position) : undefined;
  const cue = cuePhase?.index ?? -1;
  const shownBreaths = breaths
    .map((point, index) => ({ point, index, end: breathTintEnd(point) }))
    .filter(({ point, end }) => end > span.from && point.fromQuarter < span.to);

  return (
    <div className="pitch-lane-block">
      <div className="pitch-lane">
        <svg
          viewBox={`0 0 ${LANE_WIDTH} ${LANE_HEIGHT}`}
          width="100%"
          height="100%"
          // Stretched to the lane's fixed height (VC-038); strokes don't scale (CSS).
          preserveAspectRatio="none"
          role="img"
          aria-label={`Pitch lane: the ${partLabel} line as bars, your sung pitch as a line over it`}
        >
          {labels.map((label) => (
            <line
              key={label.midi}
              className="pitch-lane__grid"
              x1={0}
              x2={LANE_WIDTH}
              y1={label.y}
              y2={label.y}
            />
          ))}
          {lines.map((line, i) => (
            <line
              key={i}
              className="pitch-lane__barline"
              x1={line.x}
              x2={line.x}
              y1={0}
              y2={PLOT_LIMIT}
            />
          ))}
          {shownBreaths.map(({ point, index, end }) => {
            const x = laneX(point.fromQuarter, span);
            return (
              <rect
                key={index}
                className="pitch-lane__breath"
                data-source={point.source}
                data-cue={index === cue ? 'true' : undefined}
                x={x}
                y={0}
                width={laneX(end, span) - x}
                height={PLOT_LIMIT}
              />
            );
          })}
          {bars.map((bar, i) => {
            if (bar.endQuarter <= span.from || bar.startQuarter >= span.to) return null;
            const x = laneX(bar.startQuarter, span);
            return (
              <rect
                key={i}
                className="pitch-lane__bar"
                data-status={bar.status}
                data-live={i === live ? 'true' : undefined}
                x={x}
                y={laneY(bar.midi, range) - BAR_HEIGHT / 2}
                width={laneX(bar.endQuarter, span) - x}
                height={BAR_HEIGHT}
                rx={6}
              />
            );
          })}
          {segments.map((points, i) => (
            <polyline key={i} className="pitch-lane__trace" points={points} />
          ))}
          <line
            className="pitch-lane__playhead"
            x1={playheadX}
            x2={playheadX}
            y1={0}
            y2={PLOT_LIMIT}
          />
        </svg>
        <div className="pitch-lane__labels" aria-hidden="true">
          {labels.map((label) => (
            <span
              key={label.midi}
              className="pitch-lane__label"
              data-kind="pitch"
              data-label={label.text}
              style={{
                left: percent(8, LANE_WIDTH),
                top: percent(label.y, LANE_HEIGHT),
              }}
            />
          ))}
          {lines.map((line, i) => (
            <span
              key={`bar-${i}`}
              className="pitch-lane__label"
              data-kind="bar"
              data-label={line.text}
              style={{
                left: percent(line.x + 6, LANE_WIDTH),
                top: percent(BAR_LABEL_Y, LANE_HEIGHT),
              }}
            />
          ))}
          {/* The ’ over each breath; the glyph comes from CSS, so the DOM has no text (VC-039). */}
          {shownBreaths.map(({ point, index, end }) => (
            <span
              key={`breath-${index}`}
              className="pitch-lane__breath-mark"
              data-label="’"
              data-cue={index === cue ? 'true' : undefined}
              style={{
                left: percent(laneX((point.fromQuarter + end) / 2, span), LANE_WIDTH),
                top: percent(PLOT_TOP / 2, LANE_HEIGHT),
              }}
            />
          ))}
        </div>
        {/* Always present when there are breaths, so lighting it moves nothing (VC-039). */}
        {breaths.length > 0 && (
          <span
            className="pitch-lane__breath-cue"
            data-label="Breathe"
            data-label-next="Breathe next"
            data-active={cuePhase ? 'true' : 'false'}
            data-phase={cuePhase?.phase ?? 'none'}
            aria-hidden="true"
          />
        )}
        {/* HTML, so it stays round on the stretched svg (VC-038). */}
        {showDot && newest?.midi != null && (
          <span
            className="pitch-lane__dot"
            aria-hidden="true"
            style={{
              left: percent(playheadX, LANE_WIDTH),
              top: percent(laneY(newest.midi, range), LANE_HEIGHT),
            }}
          />
        )}
      </div>
      {children}
      <ul className="pitch-lane__legend">
        <li>
          <span className="pitch-lane__swatch" data-kind="hit" aria-hidden="true" />
          Hit
        </li>
        <li>
          <span className="pitch-lane__swatch" data-kind="miss" aria-hidden="true" />
          Missed
        </li>
        <li>
          <span className="pitch-lane__swatch" data-kind="upcoming" aria-hidden="true" />
          Coming up
        </li>
        <li>
          <span className="pitch-lane__swatch" data-kind="voice" aria-hidden="true" />
          Your voice
        </li>
      </ul>
    </div>
  );
}
