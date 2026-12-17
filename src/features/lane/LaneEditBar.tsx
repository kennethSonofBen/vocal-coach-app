// VC-046: the edit bar laid over the page just under the pitch lane while editing: the selected
// note and the change count, four moves, and Save changes / Stop editing. An overlay, so nothing
// under it moves. Buttons that can't act are `aria-disabled` (not `disabled`), so focus stays.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { laneEditKey } from './useLaneEdit.ts';

export interface LaneEditBarProps {
  /** "Bar 2: F4, was F♯4", or the read error. */
  info: string;
  /** "No notes changed", "1 note changed", …; empty with the read error. */
  count: string;
  error: boolean;
  canPrevious: boolean;
  canNext: boolean;
  canUp: boolean;
  canDown: boolean;
  canSave: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onUp: () => void;
  onDown: () => void;
  onSave: () => void;
  onStop: () => void;
}

const Icon = ({ d }: { d: string }) => (
  <svg className="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path
      d={d}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** A button that stays focusable when it can't act: `aria-disabled`, and clicks do nothing. */
function BarButton({
  name,
  enabled,
  onClick,
  className,
  children,
}: {
  name?: string;
  enabled: boolean;
  onClick: () => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-label={name}
      aria-disabled={enabled ? undefined : 'true'}
      onClick={() => {
        if (enabled) onClick();
      }}
    >
      {children}
    </button>
  );
}

export function LaneEditBar(props: LaneEditBarProps) {
  const { info, count, error, canPrevious, canNext, canUp, canDown, canSave } = props;
  const ref = useRef<HTMLDivElement>(null);

  // On entry, focus moves to the bar (VC-046 decision 8). The page scrolls only as far as needed
  // to show the bar ("nearest", so the bar sits at the bottom with the lane above it), not to
  // the centre a plain focus() picks, which can hide the lane on short screens.
  useEffect(() => {
    const bar = ref.current;
    bar?.focus({ preventScroll: true });
    bar?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    const action = laneEditKey(event.key);
    if (!action) return;
    event.preventDefault();
    if (action === 'escape') {
      if (!canSave) props.onStop();
      return;
    }
    if (error) return;
    if (action === 'previous' && canPrevious) props.onPrevious();
    else if (action === 'next' && canNext) props.onNext();
    else if (action === 'up' && canUp) props.onUp();
    else if (action === 'down' && canDown) props.onDown();
  };

  const move = 'btn btn--secondary lane-edit__move';
  return (
    <div className="lane-edit-anchor">
      <div
        ref={ref}
        className="lane-edit"
        role="group"
        aria-label="Edit notes in the lane"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="lane-edit__info">
          <p className="lane-edit__note" aria-live="polite" data-error={error ? 'true' : undefined}>
            {info}
          </p>
          <p className="lane-edit__count">{count}</p>
        </div>
        <div className="lane-edit__moves">
          <BarButton
            name="Previous note"
            className={move}
            enabled={!error && canPrevious}
            onClick={props.onPrevious}
          >
            <Icon d="M15 5l-7 7 7 7" />
          </BarButton>
          <BarButton
            name="Next note"
            className={move}
            enabled={!error && canNext}
            onClick={props.onNext}
          >
            <Icon d="M9 5l7 7-7 7" />
          </BarButton>
          <BarButton
            name="Semitone down"
            className={move}
            enabled={!error && canDown}
            onClick={props.onDown}
          >
            <Icon d="M12 5v14M6 13l6 6 6-6" />
          </BarButton>
          <BarButton
            name="Semitone up"
            className={move}
            enabled={!error && canUp}
            onClick={props.onUp}
          >
            <Icon d="M12 19V5M6 11l6-6 6 6" />
          </BarButton>
        </div>
        <div className="lane-edit__actions">
          <BarButton
            className="btn btn--primary"
            enabled={!error && canSave}
            onClick={props.onSave}
          >
            Save changes
          </BarButton>
          <button type="button" className="btn btn--secondary" onClick={props.onStop}>
            Stop editing
          </button>
        </div>
      </div>
    </div>
  );
}
