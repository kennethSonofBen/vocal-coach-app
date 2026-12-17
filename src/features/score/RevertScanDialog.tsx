import { useEffect, useId, useRef, type KeyboardEvent } from 'react';

export interface RevertScanDialogProps {
  /** "Discard edits": put the scan back. */
  onConfirm: () => void;
  /** "Keep my edits" or Escape: change nothing. */
  onCancel: () => void;
}

const DESCRIPTION =
  'This puts back the score as it was scanned. Your lyric, part name and tempo edits will be lost. To keep them, use Download .mxl first.';

/** Asks before "Revert to scan" throws away a scan's edits (VC-045). */
export function RevertScanDialog({ onConfirm, onCancel }: RevertScanDialogProps) {
  const keepButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    keepButton.current?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onCancel();
  };

  return (
    <div className="dialog-backdrop">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="dialog revert-dialog"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="dialog__title">
          Revert to the scan?
        </h2>
        <div className="dialog__body">
          <p id={descId} className="revert-dialog__text">
            {DESCRIPTION}
          </p>
        </div>
        <div className="dialog__actions">
          <button ref={keepButton} type="button" className="btn" onClick={onCancel}>
            Keep my edits
          </button>
          <button type="button" className="btn btn--primary" onClick={onConfirm}>
            Discard edits
          </button>
        </div>
      </div>
    </div>
  );
}
