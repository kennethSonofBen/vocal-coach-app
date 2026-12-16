import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ScoringSnapshot } from '../scoring/scoringController.ts';
import { HitSoFar } from './HitSoFar.tsx';

function stubController(initial: ScoringSnapshot) {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  return {
    controller: {
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      getSnapshot: () => snapshot,
    },
    set: (next: ScoringSnapshot) =>
      act(() => {
        snapshot = next;
        listeners.forEach((l) => l());
      }),
  };
}

describe('HitSoFar', () => {
  it('shows "–" until a note is judged, then the hit percent, and keeps it after the run', () => {
    const { controller, set } = stubController({ hits: 0, judged: 0, running: false });
    const { container } = render(<HitSoFar controller={controller} />);
    const value = () => container.querySelector('.fs-top__hit-value')?.textContent;
    expect(container).toHaveTextContent('Hit so far –');
    set({ hits: 0, judged: 0, running: true });
    expect(value()).toBe('–');
    set({ hits: 5, judged: 6, running: true });
    expect(value()).toBe('83%');
    set({ hits: 5, judged: 6, running: false });
    expect(container).toHaveTextContent('Hit so far 83%');
  });
});
