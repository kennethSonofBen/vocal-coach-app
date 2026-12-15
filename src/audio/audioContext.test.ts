import { describe, expect, it, vi } from 'vitest';
import { createAudioContextHolder } from './audioContext.ts';

const fakeContext = () => ({ close: vi.fn(() => Promise.resolve()) });

describe('AC11: createAudioContextHolder', () => {
  it('returns { get, peek, close }', () => {
    const holder = createAudioContextHolder(fakeContext);
    expect(holder).toEqual({
      get: expect.any(Function),
      peek: expect.any(Function),
      close: expect.any(Function),
    });
  });

  it('get() calls create once on first use and returns the same context afterwards', () => {
    const create = vi.fn(fakeContext);
    const holder = createAudioContextHolder(create);
    expect(create).not.toHaveBeenCalled();
    const ctx = holder.get();
    expect(create).toHaveBeenCalledTimes(1);
    expect(holder.get()).toBe(ctx);
    expect(holder.get()).toBe(ctx);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('peek() returns undefined without creating, then the created context', () => {
    const create = vi.fn(fakeContext);
    const holder = createAudioContextHolder(create);
    expect(holder.peek()).toBeUndefined();
    expect(holder.peek()).toBeUndefined();
    expect(create).not.toHaveBeenCalled();
    const ctx = holder.get();
    expect(holder.peek()).toBe(ctx);
  });

  it('close() before get() is safe and creates nothing', () => {
    const create = vi.fn(fakeContext);
    const holder = createAudioContextHolder(create);
    expect(() => holder.close()).not.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it('close() closes a created context, and a second close() does not close it again', () => {
    const holder = createAudioContextHolder(fakeContext);
    const ctx = holder.get();
    holder.close();
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(() => holder.close()).not.toThrow();
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(holder.peek()).toBeUndefined();
  });
});
