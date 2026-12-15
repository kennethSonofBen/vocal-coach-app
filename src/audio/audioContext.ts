// One lazily created AudioContext shared by playback and mic analysis, so both use the same clock.

export interface Closable {
  close(): Promise<void>;
}

export interface AudioContextHolder<T extends Closable> {
  /** The context, created on first use. */
  get(): T;
  /** The context if it exists, without creating it. */
  peek(): T | undefined;
  /** Closes the context if it was created. Safe to call twice; a later `get()` creates a new one. */
  close(): void;
}

export function createAudioContextHolder<T extends Closable>(
  create: () => T,
): AudioContextHolder<T> {
  let ctx: T | undefined;
  return {
    get: () => (ctx ??= create()),
    peek: () => ctx,
    close: () => {
      const current = ctx;
      ctx = undefined;
      if (current) void Promise.resolve(current.close()).catch(() => {});
    },
  };
}
