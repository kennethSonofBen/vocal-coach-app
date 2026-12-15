// A small fake AudioContext for tests: a manual clock plus recorded nodes and param automation.
// Structurally fits `AudioContextLike` from src/audio/partPlayer.ts.

export type ParamEvent =
  { kind: 'set'; value: number; time: number } | { kind: 'ramp'; value: number; time: number };

export class FakeAudioParam {
  value: number;
  readonly events: ParamEvent[] = [];
  constructor(value = 0) {
    this.value = value;
  }
  setValueAtTime(value: number, time: number) {
    this.events.push({ kind: 'set', value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ kind: 'ramp', value, time });
    return this;
  }
  /** Removes every event at or after `time`, like `AudioParam.cancelScheduledValues`. */
  cancelScheduledValues(time: number) {
    const kept = this.events.filter((e) => e.time < time);
    this.events.length = 0;
    this.events.push(...kept);
    return this;
  }
  /** Value at `time` following the recorded events (linear ramps), starting from `value`. */
  valueAt(time: number): number {
    let current = this.value;
    let currentTime = -Infinity;
    for (const e of [...this.events].sort((a, b) => a.time - b.time)) {
      if (e.time > time) {
        if (e.kind === 'ramp' && Number.isFinite(currentTime)) {
          const t = (time - currentTime) / (e.time - currentTime);
          return current + (e.value - current) * t;
        }
        return current;
      }
      current = e.value;
      currentTime = e.time;
    }
    return current;
  }
}

export class FakeAudioNode {
  readonly connections: (FakeAudioNode | FakeAudioParam)[] = [];
  disconnected = false;
  constructor(readonly kind: string) {}
  connect(destination: FakeAudioNode | FakeAudioParam) {
    this.connections.push(destination);
    return destination;
  }
  disconnect() {
    this.disconnected = true;
    this.connections.length = 0;
  }
}

export class FakeOscillator extends FakeAudioNode {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeAudioParam(440);
  readonly detune = new FakeAudioParam(0);
  startTime?: number;
  /** Time of the last `stop()` call (the one Web Audio applies). */
  stopTime?: number;
  readonly stopCalls: number[] = [];
  constructor() {
    super('oscillator');
  }
  start(when = 0) {
    this.startTime = when;
  }
  stop(when = 0) {
    this.stopCalls.push(when);
    this.stopTime = when;
  }
}

export class FakeGain extends FakeAudioNode {
  readonly gain = new FakeAudioParam(1);
  constructor() {
    super('gain');
  }
}

export class FakeBiquadFilter extends FakeAudioNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new FakeAudioParam(350);
  readonly Q = new FakeAudioParam(1);
  constructor() {
    super('biquad');
  }
}

/** Mic input node from `createMediaStreamSource`. */
export class FakeMediaStreamSource extends FakeAudioNode {
  constructor(readonly mediaStream: MediaStream) {
    super('media-stream-source');
  }
}

/** Analyser whose `getFloatTimeDomainData` copies from `signal` (zeros past its end). */
export class FakeAnalyser extends FakeAudioNode {
  fftSize = 2048;
  signal: Float32Array = new Float32Array(0);
  constructor() {
    super('analyser');
  }
  getFloatTimeDomainData(array: Float32Array) {
    array.fill(0);
    array.set(this.signal.subarray(0, array.length));
  }
}

export class FakeAudioContext {
  currentTime = 0;
  sampleRate = 48000;
  /** Unset by default, like browsers that do not report them. */
  outputLatency?: number;
  baseLatency?: number;
  readonly destination = new FakeAudioNode('destination');
  readonly oscillators: FakeOscillator[] = [];
  readonly gains: FakeGain[] = [];
  readonly filters: FakeBiquadFilter[] = [];
  readonly mediaStreamSources: FakeMediaStreamSource[] = [];
  readonly analysers: FakeAnalyser[] = [];
  resumeCalls = 0;
  closed = false;

  createOscillator() {
    const node = new FakeOscillator();
    this.oscillators.push(node);
    return node;
  }
  createGain() {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }
  createBiquadFilter() {
    const node = new FakeBiquadFilter();
    this.filters.push(node);
    return node;
  }
  createMediaStreamSource(mediaStream: MediaStream) {
    const node = new FakeMediaStreamSource(mediaStream);
    this.mediaStreamSources.push(node);
    return node;
  }
  createAnalyser() {
    const node = new FakeAnalyser();
    this.analysers.push(node);
    return node;
  }
  resume() {
    this.resumeCalls++;
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    return Promise.resolve();
  }
  /** Moves the audio clock forward by `seconds`. */
  advance(seconds: number) {
    this.currentTime += seconds;
  }
  /** Main (note) oscillators: the ones not used as vibrato LFOs. */
  noteOscillators() {
    return this.oscillators.filter((o) => o.type !== 'sine');
  }
}
