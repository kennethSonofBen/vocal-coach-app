import { describe, expect, it } from 'vitest';
import { hitPercent, tuningMeter } from './meters.ts';

describe('tuningMeter', () => {
  it.each([
    [-50, 0, 'flat'],
    [-11, 39, 'flat'],
    [-10, 40, 'in-tune'],
    [0, 50, 'in-tune'],
    [10, 60, 'in-tune'],
    [11, 61, 'sharp'],
    [49, 99, 'sharp'],
    [80, 100, 'sharp'],
  ])('%d cents → %d%% %s', (cents, percent, zone) => {
    expect(tuningMeter(cents)).toEqual({ percent, zone });
  });

  it.each([NaN, Infinity, -Infinity])('non-finite input %d gives the centre', (cents) => {
    expect(tuningMeter(cents)).toEqual({ percent: 50, zone: 'in-tune' });
  });
});

describe('hitPercent', () => {
  it.each([
    [0, 0, 0],
    [3, 0, 0],
    [1, -1, 0],
    [0, 4, 0],
    [1, 3, 33],
    [2, 3, 67],
    [4, 4, 100],
  ])('%d of %d → %d', (hits, judged, expected) => {
    expect(hitPercent(hits, judged)).toBe(expected);
  });
});
