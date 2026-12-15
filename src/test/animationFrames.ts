// Manual requestAnimationFrame for tests: frames run only when the test calls `runFrame()`.
import { act } from '@testing-library/react';
import { vi } from 'vitest';

export function stubAnimationFrames() {
  let frames = new Map<number, FrameRequestCallback>();
  let next = 1;
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
    frames.set(next, f);
    return next++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  return {
    pending: () => frames.size,
    runFrame: () =>
      act(() => {
        const due = [...frames.values()];
        frames = new Map();
        due.forEach((f) => f(0));
      }),
  };
}
