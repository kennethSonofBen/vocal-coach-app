// A small fake MediaStream/MediaStreamTrack for tests (jsdom has neither).

export class FakeMediaStreamTrack {
  readonly kind: 'audio' | 'video';
  readyState: MediaStreamTrackState = 'live';
  stopCalls = 0;
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(kind: 'audio' | 'video' = 'audio') {
    this.kind = kind;
  }

  stop() {
    this.stopCalls++;
    this.readyState = 'ended';
  }

  addEventListener(type: string, listener: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }

  /** Simulates the browser ending the track (device unplugged, permission revoked). */
  end() {
    this.readyState = 'ended';
    for (const listener of [...(this.listeners.get('ended') ?? [])]) listener();
  }

  listenerCount(type: string) {
    return this.listeners.get(type)?.size ?? 0;
  }
}

export class FakeMediaStream {
  readonly tracks: FakeMediaStreamTrack[];

  constructor(tracks: FakeMediaStreamTrack[] = [new FakeMediaStreamTrack('audio')]) {
    this.tracks = tracks;
  }

  getTracks() {
    return [...this.tracks];
  }

  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio');
  }

  /** Typed as a real MediaStream for code under test. */
  asMediaStream() {
    return this as unknown as MediaStream;
  }
}

export function fakeMediaStream(): FakeMediaStream {
  return new FakeMediaStream();
}
