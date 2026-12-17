// VC-046: the edit bar. Its group, focus on entry, the info and count lines, aria-disabled
// buttons that keep focus and do nothing, and its keys.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LaneEditBar, type LaneEditBarProps } from './LaneEditBar.tsx';

function setup(overrides: Partial<LaneEditBarProps> = {}) {
  const props: LaneEditBarProps = {
    info: 'Bar 2: F4, was F♯4',
    count: '1 note changed',
    error: false,
    canPrevious: true,
    canNext: true,
    canUp: true,
    canDown: true,
    canSave: true,
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    onUp: vi.fn(),
    onDown: vi.fn(),
    onSave: vi.fn(),
    onStop: vi.fn(),
    ...overrides,
  };
  const utils = render(<LaneEditBar {...props} />);
  return {
    ...utils,
    props,
    rerender: (p: Partial<LaneEditBarProps>) => utils.rerender(<LaneEditBar {...props} {...p} />),
  };
}

const group = () => screen.getByRole('group', { name: 'Edit notes in the lane' });
const button = (name: string) => screen.getByRole('button', { name });
const key = (k: string) => fireEvent.keyDown(document.activeElement ?? group(), { key: k });

describe('VC-046: LaneEditBar', () => {
  it('is a focused group with the info and count lines', () => {
    setup();
    expect(group()).toHaveFocus();
    expect(group().tabIndex).toBe(-1);
    expect(group().parentElement).toHaveClass('lane-edit-anchor');
    expect(screen.getByText('Bar 2: F4, was F♯4')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('1 note changed')).toBeInTheDocument();
  });

  it('has the four moves and the two actions, in order', () => {
    setup();
    expect(
      screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual([
      'Previous note',
      'Next note',
      'Semitone down',
      'Semitone up',
      'Save changes',
      'Stop editing',
    ]);
    expect(button('Save changes')).toHaveClass('btn--primary');
    expect(button('Stop editing')).toHaveClass('btn--secondary');
  });

  it('calls each handler on click', () => {
    const { props } = setup();
    fireEvent.click(button('Previous note'));
    fireEvent.click(button('Next note'));
    fireEvent.click(button('Semitone down'));
    fireEvent.click(button('Semitone up'));
    fireEvent.click(button('Save changes'));
    fireEvent.click(button('Stop editing'));
    for (const handler of [
      props.onPrevious,
      props.onNext,
      props.onDown,
      props.onUp,
      props.onSave,
      props.onStop,
    ]) {
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it('marks buttons that cannot act aria-disabled; they keep focus and do nothing', () => {
    const { props } = setup({ canNext: false, canSave: false, canUp: false });
    for (const name of ['Next note', 'Save changes', 'Semitone up']) {
      const b = button(name);
      expect(b).toHaveAttribute('aria-disabled', 'true');
      expect(b).toBeEnabled();
      b.focus();
      fireEvent.click(b);
      expect(b).toHaveFocus();
    }
    expect(props.onNext).not.toHaveBeenCalled();
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onUp).not.toHaveBeenCalled();
    expect(button('Previous note')).not.toHaveAttribute('aria-disabled');
  });

  it('maps the arrows to select and move, preventing the page scroll', () => {
    const { props } = setup();
    for (const [k, handler] of [
      ['ArrowLeft', props.onPrevious],
      ['ArrowRight', props.onNext],
      ['ArrowUp', props.onUp],
      ['ArrowDown', props.onDown],
    ] as const) {
      const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
      group().dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it('arrows that cannot act do nothing', () => {
    const { props } = setup({ canPrevious: false, canDown: false });
    key('ArrowLeft');
    key('ArrowDown');
    expect(props.onPrevious).not.toHaveBeenCalled();
    expect(props.onDown).not.toHaveBeenCalled();
  });

  it('Escape stops when nothing changed, and does nothing otherwise', () => {
    const changed = setup();
    key('Escape');
    expect(changed.props.onStop).not.toHaveBeenCalled();
    changed.unmount();
    const unchanged = setup({ count: 'No notes changed', canSave: false });
    key('Escape');
    expect(unchanged.props.onStop).toHaveBeenCalledTimes(1);
  });

  it('with the read error, only Stop editing can act', () => {
    const { props } = setup({
      error: true,
      info: 'This score could not be read for editing.',
      count: '',
    });
    expect(screen.getByText('This score could not be read for editing.')).toBeInTheDocument();
    for (const name of [
      'Previous note',
      'Next note',
      'Semitone down',
      'Semitone up',
      'Save changes',
    ]) {
      expect(button(name)).toHaveAttribute('aria-disabled', 'true');
    }
    expect(button('Stop editing')).not.toHaveAttribute('aria-disabled');
    key('ArrowUp');
    fireEvent.click(button('Save changes'));
    expect(props.onUp).not.toHaveBeenCalled();
    expect(props.onSave).not.toHaveBeenCalled();
    fireEvent.click(button('Stop editing'));
    expect(props.onStop).toHaveBeenCalledTimes(1);
  });
});
