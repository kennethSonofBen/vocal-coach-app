// VC-045: the confirm dialog of "Revert to scan".
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RevertScanDialog } from './RevertScanDialog.tsx';

const DESCRIPTION =
  'This puts back the score as it was scanned. Your lyric, part name and tempo edits will be lost. To keep them, use Download .mxl first.';

const setup = () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<RevertScanDialog onConfirm={onConfirm} onCancel={onCancel} />);
  return { onConfirm, onCancel };
};
const dialog = () => screen.getByRole('alertdialog', { name: 'Revert to the scan?' });

describe('RevertScanDialog', () => {
  it('is a modal alertdialog with its name and description, laid over the page', () => {
    setup();
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog()).toHaveAccessibleDescription(DESCRIPTION);
    expect(dialog()).toHaveClass('dialog');
    expect(dialog().parentElement).toHaveClass('dialog-backdrop');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has Keep my edits then Discard edits, focus on Keep my edits', () => {
    setup();
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Keep my edits', 'Discard edits']);
    expect(buttons[0]).toHaveClass('btn');
    expect(buttons[0]).not.toHaveClass('btn--primary');
    expect(buttons[1]).toHaveClass('btn', 'btn--primary');
    expect(buttons[0].parentElement).toHaveClass('dialog__actions');
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('Keep my edits calls onCancel only', () => {
    const { onConfirm, onCancel } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Keep my edits' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Escape calls onCancel only', () => {
    const { onConfirm, onCancel } = setup();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('other keys do nothing', () => {
    const { onConfirm, onCancel } = setup();
    fireEvent.keyDown(dialog(), { key: 'Enter' });
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Discard edits calls onConfirm only', () => {
    const { onConfirm, onCancel } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Discard edits' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });
});
