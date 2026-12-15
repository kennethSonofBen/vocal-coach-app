import { describe, expect, it } from 'vitest';
import { LATENCY_OFFSET_KEY, loadLatencyOffset, saveLatencyOffset } from './latencyStorage.ts';

/** An in-memory storage with the given value under the key. */
const memory = (value?: string) => {
  const data = new Map<string, string>();
  if (value !== undefined) data.set(LATENCY_OFFSET_KEY, value);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, v: string) => void data.set(key, v),
  };
};

const throwing = {
  getItem: (): string | null => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('quota');
  },
};

describe('loadLatencyOffset', () => {
  it('uses the key vocal-coach.latencyOffsetMs', () => {
    expect(LATENCY_OFFSET_KEY).toBe('vocal-coach.latencyOffsetMs');
  });

  it('returns the stored number', () => {
    expect(loadLatencyOffset(memory('120'))).toBe(120);
    expect(loadLatencyOffset(memory('-150'))).toBe(-150);
  });

  it('clamps to -200..500', () => {
    expect(loadLatencyOffset(memory('900'))).toBe(500);
    expect(loadLatencyOffset(memory('-1000'))).toBe(-200);
  });

  it.each([undefined, '', 'abc', 'NaN', 'Infinity', '12px'])('returns 0 for %j', (value) => {
    expect(loadLatencyOffset(memory(value))).toBe(0);
  });

  it('returns 0 when the storage throws', () => {
    expect(loadLatencyOffset(throwing)).toBe(0);
  });

  it('reads localStorage by default', () => {
    localStorage.setItem(LATENCY_OFFSET_KEY, '70');
    expect(loadLatencyOffset()).toBe(70);
  });
});

describe('saveLatencyOffset', () => {
  it('writes the value, which loads back', () => {
    const storage = memory();
    saveLatencyOffset(130, storage);
    expect(storage.data.get(LATENCY_OFFSET_KEY)).toBe('130');
    expect(loadLatencyOffset(storage)).toBe(130);
  });

  it('ignores storage errors', () => {
    expect(() => saveLatencyOffset(10, throwing)).not.toThrow();
  });
});
