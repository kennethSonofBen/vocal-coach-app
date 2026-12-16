import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
  // A value saved by one test (e.g. the latency adjustment) must not leak into the next.
  // Node-environment tests (omr-service) have no window.
  if (typeof window !== 'undefined') window.localStorage.clear();
});
