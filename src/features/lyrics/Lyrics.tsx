import { Fragment, useEffect, useState, useSyncExternalStore } from 'react';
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
}

/** The derived view, tied to the syllables and the lane it was computed for (a new part or a
 * cleared lane resets it). */
interface Stored {
  syllables: Syllable[];
  lane: LaneData | undefined;
  view: LyricView;
}

/** The shown lyric line and the next one, with the syllable at the playhead highlighted. */
export function Lyrics({ controller, syllables, lines, getContextTime }: LyricsProps) {
  const { running } = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const lane = useSyncExternalStore(controller.subscribe, controller.getLane);
  const [stored, setStored] = useState<Stored>({
    syllables,
    lane,
    view: INITIAL_LYRIC_VIEW,
  });
  const view =
    stored.syllables === syllables && stored.lane === lane ? stored.view : INITIAL_LYRIC_VIEW;

  // While a run is running, follow the playhead; state changes only when the view does.
  useEffect(() => {
    if (!running) return;
    let last: { lane: LaneData | undefined; view: LyricView } | undefined;
    let id = 0;
    const tick = () => {
      const time = getContextTime();
      const position = time === undefined ? undefined : controller.positionAtTime(time);
      if (position !== undefined) {
        const next = lyricView(lines, syllables, position);
        const currentLane = controller.getLane();
        if (!last || last.lane !== currentLane || !sameLyricView(last.view, next)) {
          last = { lane: currentLane, view: next };
          setStored((prev) =>
            prev.syllables === syllables &&
            prev.lane === currentLane &&
            sameLyricView(prev.view, next)
              ? prev
              : { syllables, lane: currentLane, view: next },
          );
        }
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running, controller, getContextTime, syllables, lines]);

  const renderLine = (index: number) =>
    lines[index]?.words.map((word, w) => (
      <Fragment key={w}>
        {w > 0 && ' '}
        <span className="lyrics__word">
          {word.map((i) => (
            <span key={i} className="lyrics__syllable" data-state={viewState(view, i, running)}>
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
