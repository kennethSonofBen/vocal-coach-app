import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { breathCue, type BreathPoint } from '../../score/breaths.ts';
import {
  INITIAL_LYRIC_VIEW,
  lyricView,
  sameLyricView,
  viewState,
  type LyricLine,
  type LyricView,
  type Syllable,
} from '../../score/lyrics.ts';
import type { LaneData, ScoringController } from '../scoring/scoringController.ts';

export interface LyricsProps {
  controller: Pick<ScoringController, 'subscribe' | 'getSnapshot' | 'getLane' | 'positionAtTime'>;
  syllables: Syllable[];
  lines: LyricLine[];
  getContextTime: () => number | undefined;
  /** Where to breathe (VC-039): a ’ after the syllable before each breath. */
  breaths?: BreathPoint[];
}

const NO_BREATHS: BreathPoint[] = [];

/** The derived view, tied to the syllables and the lane it was computed for (a new part or a
 * cleared lane resets it). */
interface Stored {
  syllables: Syllable[];
  lane: LaneData | undefined;
  view: LyricView;
  /** Index in `breaths` of the lit breath cue, or -1 (VC-039). */
  cue: number;
}

/** The shown lyric line and the next one, with the syllable at the playhead highlighted. */
export function Lyrics({
  controller,
  syllables,
  lines,
  getContextTime,
  breaths = NO_BREATHS,
}: LyricsProps) {
  const { running } = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const lane = useSyncExternalStore(controller.subscribe, controller.getLane);
  const [stored, setStored] = useState<Stored>({
    syllables,
    lane,
    view: INITIAL_LYRIC_VIEW,
    cue: -1,
  });
  const fresh = stored.syllables === syllables && stored.lane === lane;
  const view = fresh ? stored.view : INITIAL_LYRIC_VIEW;
  const cueSyllable = running && fresh ? breaths[stored.cue]?.afterSyllable : undefined;
  const breathAfter = useMemo(() => new Set(breaths.map((b) => b.afterSyllable)), [breaths]);

  // While a run is running, follow the playhead; state changes only when the view does.
  useEffect(() => {
    if (!running) return;
    let last: { lane: LaneData | undefined; view: LyricView; cue: number } | undefined;
    let id = 0;
    const tick = () => {
      const time = getContextTime();
      const position = time === undefined ? undefined : controller.positionAtTime(time);
      if (position !== undefined) {
        const next = lyricView(lines, syllables, position);
        const cue = breathCue(breaths, position);
        const currentLane = controller.getLane();
        if (
          !last ||
          last.lane !== currentLane ||
          last.cue !== cue ||
          !sameLyricView(last.view, next)
        ) {
          last = { lane: currentLane, view: next, cue };
          setStored((prev) =>
            prev.syllables === syllables &&
            prev.lane === currentLane &&
            prev.cue === cue &&
            sameLyricView(prev.view, next)
              ? prev
              : { syllables, lane: currentLane, view: next, cue },
          );
        }
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running, controller, getContextTime, syllables, lines, breaths]);

  const renderLine = (index: number) =>
    lines[index]?.words.map((word, w) => (
      <Fragment key={w}>
        {w > 0 && ' '}
        <span className="lyrics__word">
          {word.map((i) => (
            <span
              key={i}
              className="lyrics__syllable"
              data-state={viewState(view, i, running)}
              data-breath={breathAfter.has(i) ? 'true' : undefined}
              data-cue={cueSyllable === i ? 'true' : undefined}
            >
              {syllables[i].text}
            </span>
          ))}
        </span>
      </Fragment>
    ));

  return (
    <div className="lyrics">
      <p className="lyrics__line" data-line="current">
        {renderLine(view.shownLine)}
      </p>
      <p className="lyrics__line" data-line="next">
        {renderLine(view.shownLine + 1)}
      </p>
    </div>
  );
}
