import { midiToFrequency } from './notes.ts';
import { LEAD_SEC } from './mixPlayer.ts';
import type { AudioContextLike, AudioNodeLike } from './partPlayer.ts';
import {
  ATTACK_SEC,
  FORMANTS,
  MASTER_GAIN,
  PEAK_GAIN,
  RELEASE_SEC,
  VOICE_WAVEFORM,
} from './voiceTone.ts';

/** Length of the reference tone, from its start to the end of its release. */
export const REFERENCE_TONE_SEC = 1.5;

/** Extra time after the release before the nodes are disconnected. */
const DRAIN_MARGIN_SEC = 0.05;

export interface ReferenceTone {
  /** Silences the tone at once; does nothing after it already stopped or ended. */
  stop(): void;
}

/**
 * Plays `midi` once as a steady "ah" (sawtooth through the formant filters, no vibrato), starting
 * `LEAD_SEC` from now and lasting `REFERENCE_TONE_SEC`. Ignores the mix: always at `PEAK_GAIN`.
 */
export function playReferenceTone(ctx: AudioContextLike, midi: number): ReferenceTone {
  const start = ctx.currentTime + LEAD_SEC;
  const stopAt = start + REFERENCE_TONE_SEC;
  const releaseStart = stopAt - RELEASE_SEC;

  const output = ctx.createGain();
  output.gain.value = MASTER_GAIN;
  output.connect(ctx.destination);
  const input = ctx.createGain();
  const nodes: AudioNodeLike[] = [output, input];
  for (const formant of FORMANTS) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = formant.frequency;
    filter.Q.value = formant.q;
    const gain = ctx.createGain();
    gain.gain.value = formant.gain;
    input.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    nodes.push(filter, gain);
  }

  const envelope = ctx.createGain();
  envelope.gain.value = 0;
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(PEAK_GAIN, start + ATTACK_SEC);
  envelope.gain.setValueAtTime(PEAK_GAIN, releaseStart);
  envelope.gain.linearRampToValueAtTime(0, stopAt);
  envelope.connect(input);

  const osc = ctx.createOscillator();
  osc.type = VOICE_WAVEFORM;
  osc.frequency.value = midiToFrequency(midi);
  osc.connect(envelope);
  osc.start(start);
  osc.stop(stopAt);
  nodes.push(envelope, osc);

  let done = false;
  const disconnect = () => {
    done = true;
    for (const node of nodes) node.disconnect();
  };
  const drainTimer = setTimeout(disconnect, (stopAt - ctx.currentTime + DRAIN_MARGIN_SEC) * 1000);

  return {
    stop() {
      if (done) return;
      clearTimeout(drainTimer);
      osc.stop(ctx.currentTime);
      disconnect();
    },
  };
}
