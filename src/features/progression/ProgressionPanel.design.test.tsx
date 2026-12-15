import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProgressionPanel, type ProgressionPanelProps } from './ProgressionPanel.tsx';

const renderPanel = (props: Partial<ProgressionPanelProps> = {}) =>
  render(
    <ProgressionPanel
      enabled
      available
      progress={{ stage: 0 }}
      onToggle={vi.fn()}
      onReset={vi.fn()}
      {...props}
    />,
  );

const segments = () => document.querySelectorAll('.stage-bar .stage-bar__segment');
const done = () => document.querySelectorAll('.stage-bar .stage-bar__segment--done');

describe('VC-021: progression card', () => {
  it('titled "Progressive mode", with a switch-styled checkbox', () => {
    renderPanel();
    expect(screen.getByRole('heading', { level: 2, name: 'Progressive mode' })).toBeVisible();
    const box = screen.getByRole('checkbox', { name: 'Progressive accompaniment' });
    expect(box).toHaveClass('switch__input');
    expect(box.closest('label')).toHaveClass('switch');
    expect(screen.getByRole('button', { name: 'Start over' })).toHaveClass('btn--secondary');
  });

  it.each([0, 2, 4])('stage index %d fills stage + 1 of 5 segments', (stage) => {
    renderPanel({ progress: { stage } });
    expect(document.querySelector('.stage-bar')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('.stage-bar')).toHaveTextContent(/^$/);
    expect(segments()).toHaveLength(5);
    expect(done()).toHaveLength(stage + 1);
  });

  it('no stage bar when off or unavailable', () => {
    const { unmount } = renderPanel({ enabled: false });
    expect(document.querySelector('.stage-bar')).toBeNull();
    unmount();
    renderPanel({ available: false });
    expect(document.querySelector('.stage-bar')).toBeNull();
  });
});
