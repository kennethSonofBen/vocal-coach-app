import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, type FakeGain } from '../test/fakeAudioContext.ts';
import { LEAD_SEC } from './mixPlayer.ts';
import { playReferenceTone, REFERENCE_TONE_SEC } from './referenceTone.ts';
import { ATTACK_SEC, FORMANTS, PEAK_GAIN, RELEASE_SEC, VOICE_WAVEFORM } from './voiceTone.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** The gain the oscillator feeds: its envelope. */
const envelopeOf = (ctx: FakeAudioContext) => ctx.oscillators[0].connections[0] as FakeGain;

describe('playReferenceTone', () => {
  it('starts one sawtooth oscillator at the note frequency, LEAD_SEC from now', () => {
    const ctx = new FakeAudioContext();
    ctx.currentTime = 2;
    playReferenceTone(ctx, 55);
    expect(ctx.oscillators).toHaveLength(1); // steady: no vibrato LFO
    const osc = ctx.oscillators[0];
    expect(VOICE_WAVEFORM).toBe('sawtooth');
    expect(osc.type).toBe(VOICE_WAVEFORM);
    expect(osc.frequency.value).toBeCloseTo(196.0, 1);
    expect(osc.startTime).toBeCloseTo(2 + LEAD_SEC);
    expect(osc.stopTime).toBeCloseTo(2 + LEAD_SEC + REFERENCE_TONE_SEC);
  });

  it('lasts 1.5 s with the attack/release envelope at PEAK_GAIN', () => {
    expect(REFERENCE_TONE_SEC).toBe(1.5);
    const ctx = new FakeAudioContext();
    playReferenceTone(ctx, 60);
    const gain = envelopeOf(ctx).gain;
    const start = LEAD_SEC;
    const end = LEAD_SEC + REFERENCE_TONE_SEC;
    expect(gain.valueAt(start)).toBe(0);
    expect(gain.valueAt(start + ATTACK_SEC)).toBeCloseTo(PEAK_GAIN);
    expect(gain.valueAt(end - RELEASE_SEC)).toBeCloseTo(PEAK_GAIN);
    expect(gain.valueAt(end - RELEASE_SEC / 2)).toBeCloseTo(PEAK_GAIN / 2);
    expect(gain.valueAt(end)).toBe(0);
  });

  it('goes through the "ah" formant filters into the destination', () => {
    const ctx = new FakeAudioContext();
    playReferenceTone(ctx, 60);
    expect(ctx.filters.map((f) => [f.type, f.frequency.value, f.Q.value])).toEqual(
      FORMANTS.map((f) => ['bandpass', f.frequency, f.q]),
    );
    const envelope = envelopeOf(ctx);
    const input = envelope.connections[0] as FakeGain;
    expect(input.connections).toEqual(ctx.filters);
    const formantGains = ctx.filters.map((f) => f.connections[0] as FakeGain);
    expect(formantGains.map((g) => g.gain.value)).toEqual(FORMANTS.map((f) => f.gain));
    const output = formantGains[0].connections[0] as FakeGain;
    for (const g of formantGains) expect(g.connections).toEqual([output]);
    expect(output.connections).toEqual([ctx.destination]);
  });

  it('disconnects every node after the natural end', () => {
    const ctx = new FakeAudioContext();
    const tone = playReferenceTone(ctx, 60);
    const nodes = [...ctx.oscillators, ...ctx.gains, ...ctx.filters];
    vi.advanceTimersByTime((LEAD_SEC + REFERENCE_TONE_SEC) * 1000 - 10);
    expect(nodes.some((n) => n.disconnected)).toBe(false);
    vi.advanceTimersByTime(100);
    expect(nodes.every((n) => n.disconnected)).toBe(true);
    tone.stop(); // after the natural end: nothing
    expect(ctx.oscillators[0].stopCalls).toHaveLength(1);
  });

  it('stop() silences at once and disconnects; a second stop() does nothing', () => {
    const ctx = new FakeAudioContext();
    const tone = playReferenceTone(ctx, 60);
    ctx.advance(0.5);
    tone.stop();
    const osc = ctx.oscillators[0];
    expect(osc.stopTime).toBe(0.5);
    const nodes = [...ctx.oscillators, ...ctx.gains, ...ctx.filters];
    expect(nodes.every((n) => n.disconnected)).toBe(true);
    tone.stop();
    expect(osc.stopCalls).toHaveLength(2); // the scheduled stop and the one from stop()
    expect(vi.getTimerCount()).toBe(0);
  });
});
