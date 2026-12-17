import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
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
import { laneOrder } from '../../score/laneEdit.ts';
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
  /** Shows "Edit in lane" over the lane's top-right corner, which calls this (VC-046). */
  onEditStart?: () => void;
  /** Edit mode (VC-046): the notes are drawn as they are, the selected one (an index into the
   * sounding notes by start) at the playhead, and a click on a bar selects it. */
  edit?: LaneEditView;
  /** The edit bar, laid over the page just under the lane while editing. */
  editBar?: ReactNode;
}

export interface LaneEditView {
  selected: number;
  onSelect: (index: number) => void;
  /** Lowest and highest MIDI drawn while editing: the pitch range covers them. */
  low: number;
  high: number;
  /** Keys pressed in the lane block (arrows select and move, Escape stops). */
  onKeyDown?: (event: KeyboardEvent) => void;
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
  onEditStart,
  edit,
  editBar,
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
  const editLow = edit?.low;
  const editHigh = edit?.high;
  // While editing, the range also covers every pitch drawn so far, so it never shrinks.
  const range = useMemo(
    () =>
      laneRange(
        editLow === undefined || editHigh === undefined ? midis : [...midis, editLow, editHigh],
      ),
    [midis, editLow, editHigh],
  );
  const editing = edit !== undefined;
  const order = useMemo(() => (editing ? laneOrder(notes) : []), [editing, notes]);

  // Leaving edit mode returns focus to "Edit in lane" when focus was in the lane or lost with
  // the edit bar (not when another control, e.g. a part, ended it).
  const blockRef = useRef<HTMLDivElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) {
      const active = document.activeElement;
      if (!active || active === document.body || blockRef.current?.contains(active)) {
        editButtonRef.current?.focus();
      }
    }
    wasEditing.current = editing;
  }, [editing]);
  const width = useMemo(() => laneWidth(measures), [measures]);
  const labels = useMemo(() => pitchLabels(midis, range), [midis, range]);

  let position: number;
  let bars;
  let newest;
  const selectedNote = edit ? order[edit.selected] : undefined;
  if (edit) {
    position = selectedNote?.startQuarter ?? 0;
    bars = previewBars(order);
  } else if (lane) {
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
  // The selected note sits at the playhead in edit mode, also with reduced motion.
  const span = laneWindow(position, edit ? 'scroll' : mode, width);
  const live = edit ? -1 : liveBarIndex(bars, newest);
  const shownLane = edit ? undefined : lane;
  const segments = shownLane ? traceSegments(shownLane.trace, span, range, position) : [];
  const lines = barLines(measures, span);
  const playheadX = laneX(position, span);
  const showDot =
    !!shownLane?.running &&
    newest !== undefined &&
    newest.midi !== null &&
    position - newest.quarter < DOT_MAX_LAG;
  // The cue shows only while a run is running (not paused, stopped, in the preview or a gap):
  // "Breathe next" during the beat before a breath, "Breathe" during the breath itself.
  const cuePhase = running && !!shownLane?.running ? breathCuePhase(breaths, position) : undefined;
  const cue = cuePhase?.index ?? -1;
  // "Edit in lane" hides while a run plays, on the cue's own condition: at 320 and 375 px it
  // would cover the cue and the upcoming high notes (VC-046 amendment). It keeps its space.
  const playing = running && !!shownLane?.running;
  const shownBreaths = breaths
    .map((point, index) => ({ point, index, end: breathTintEnd(point) }))
    .filter(({ point, end }) => end > span.from && point.fromQuarter < span.to);

  return (
    <div
      className="pitch-lane-block"
      ref={blockRef}
      tabIndex={edit ? -1 : undefined}
      onKeyDown={edit?.onKeyDown}
    >
      <div className="pitch-lane" data-editing={edit ? 'true' : undefined}>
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
                data-selected={edit && i === edit.selected ? 'true' : undefined}
                onPointerDown={edit ? () => edit.onSelect(i) : undefined}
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
        {onEditStart && (
          <button
            type="button"
            ref={editButtonRef}
            className="btn btn--secondary pitch-lane__edit"
            data-hidden={playing ? 'true' : undefined}
            aria-disabled={edit ? 'true' : undefined}
            onClick={() => {
              if (!edit) onEditStart();
            }}
          >
            Edit in lane
          </button>
        )}
      </div>
      {edit && editBar}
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
