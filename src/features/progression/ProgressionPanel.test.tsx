import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProgressionPanel, type ProgressionPanelProps } from './ProgressionPanel.tsx';

const renderPanel = (props: Partial<ProgressionPanelProps> = {}) => {
  const all: ProgressionPanelProps = {
    enabled: true,
    available: true,
    progress: { stage: 0 },
    onToggle: vi.fn(),
    onReset: vi.fn(),
    ...props,
  };
  render(<ProgressionPanel {...all} />);
  return all;
};
const region = () => screen.getByRole('region', { name: 'Progression' });

describe('ProgressionPanel', () => {
  it('off: only the checkbox, which reports toggles', () => {
    const { onToggle } = renderPanel({ enabled: false });
    const box = screen.getByRole('checkbox', { name: 'Progressive accompaniment' });
    expect(box).not.toBeChecked();
    expect(region()).not.toHaveTextContent('Stage');
    fireEvent.click(box);
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('on: stage, next step, last run and Start over', () => {
    const { onReset } = renderPanel({ progress: { stage: 1, lastRatio: 0.756 } });
    expect(region()).toHaveTextContent('Stage 2 of 5: accompaniment 25%');
    expect(region()).toHaveTextContent('to raise the accompaniment to 50%.');
    expect(region()).toHaveTextContent('Last run: 76% (need 80%)');
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(onReset).toHaveBeenCalled();
  });

  it('no last run line before a scored run; stage 5 says the part is muted', () => {
    renderPanel({ progress: { stage: 4 } });
    expect(region()).toHaveTextContent('Stage 5 of 5: accompaniment 100%, your part muted');
    expect(region()).toHaveTextContent('Final stage: your part is muted.');
    expect(region()).not.toHaveTextContent('Last run');
  });

  it('unavailable: disabled checkbox and a hint', () => {
    renderPanel({ available: false });
    expect(screen.getByRole('checkbox', { name: 'Progressive accompaniment' })).toBeDisabled();
    expect(region()).toHaveTextContent('Progressive accompaniment needs a score with other parts.');
    expect(region()).not.toHaveTextContent('Stage');
  });
});

describe('VC-025 ProgressionPanel reserved slots', () => {
  it('with the mode on, the last-run line is rendered but empty before the first run', () => {
    renderPanel({ progress: { stage: 0 } });
    const line = region().querySelector('.progression-card__last-run');
    expect(line).not.toBeNull();
    expect(line).toBeEmptyDOMElement();
    expect(region()).not.toHaveTextContent('Last run');
  });

  it('the last-run line holds the text after a run', () => {
    renderPanel({ progress: { stage: 1, lastRatio: 0.5 } });
    expect(region().querySelector('.progression-card__last-run')).toHaveTextContent(
      'Last run: 50% (need 80%)',
    );
  });

  it('no last-run line when the mode is off', () => {
    renderPanel({ enabled: false, progress: { stage: 1, lastRatio: 0.5 } });
    expect(region().querySelector('.progression-card__last-run')).toBeNull();
  });
});
