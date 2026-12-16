import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FULLSCREEN_LOCK_CLASS, useFullScreen } from './useFullScreen.ts';

/** A hand-written Fullscreen API on `document` and one element. */
function fakeFullscreenApi(el: HTMLElement, outcome: 'resolve' | 'reject' = 'resolve') {
  let current: Element | null = null;
  const fire = () => document.dispatchEvent(new Event('fullscreenchange'));
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => current,
  });
  const exitFullscreen = vi.fn(async () => {
    current = null;
    fire();
  });
  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: exitFullscreen,
  });
  const requestFullscreen = vi.fn(async () => {
    if (outcome === 'reject') throw new TypeError('not allowed');
    current = el;
    fire();
  });
  el.requestFullscreen = requestFullscreen;
  return {
    requestFullscreen,
    exitFullscreen,
    /** Leaves full screen from outside the app (the browser's own Esc or menu). */
    leaveFromOutside: () => {
      current = null;
      fire();
    },
  };
}

function removeFullscreenApi() {
  for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) {
    delete (document as unknown as Record<string, unknown>)[key];
  }
}

let el: HTMLElement;
let scrollTo: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  el = document.createElement('section');
  document.body.append(el);
  scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  el.remove();
  removeFullscreenApi();
  vi.restoreAllMocks();
  document.documentElement.classList.remove(FULLSCREEN_LOCK_CLASS);
});

const setup = (onExit = vi.fn()) => {
  const hook = renderHook(() => useFullScreen({ current: el }, { onExit }));
  return { ...hook, onExit };
};

const pressEsc = () =>
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });

const isLocked = () => document.documentElement.classList.contains(FULLSCREEN_LOCK_CLASS);

describe('useFullScreen', () => {
  it('API success → api, without the lock class', async () => {
    const api = fakeFullscreenApi(el);
    const { result } = setup();
    expect(result.current.mode).toBe('off');
    await act(async () => result.current.enter());
    expect(api.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(result.current.mode).toBe('api');
    expect(isLocked()).toBe(false);
  });

  it('API rejection → css, with the lock class', async () => {
    fakeFullscreenApi(el, 'reject');
    const { result } = setup();
    await act(async () => result.current.enter());
    expect(result.current.mode).toBe('css');
    expect(isLocked()).toBe(true);
  });

  it('a missing API → css', () => {
    const { result } = setup();
    act(() => result.current.enter());
    expect(result.current.mode).toBe('css');
    expect(isLocked()).toBe(true);
  });

  it('fullscreenEnabled false → css, requestFullscreen is not called', () => {
    const api = fakeFullscreenApi(el);
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
    const { result } = setup();
    act(() => result.current.enter());
    expect(api.requestFullscreen).not.toHaveBeenCalled();
    expect(result.current.mode).toBe('css');
  });

  it('an outside fullscreenchange → off, with scroll restore and the focus callback', async () => {
    const api = fakeFullscreenApi(el);
    window.scrollY = 500;
    const { result, onExit } = setup();
    await act(async () => result.current.enter());
    window.scrollY = 1237;
    act(() => api.leaveFromOutside());
    expect(result.current.mode).toBe('off');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 500);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('exit() in api mode calls document.exitFullscreen and goes off', async () => {
    const api = fakeFullscreenApi(el);
    const { result, onExit } = setup();
    await act(async () => result.current.enter());
    await act(async () => result.current.exit());
    expect(api.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(result.current.mode).toBe('off');
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Esc in css → off, with scroll restore, focus callback and no lock class', () => {
    window.scrollY = 320;
    const { result, onExit } = setup();
    act(() => result.current.enter());
    pressEsc();
    expect(result.current.mode).toBe('off');
    expect(isLocked()).toBe(false);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 320);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Esc does nothing when off; exit() when off does nothing', () => {
    const { result, onExit } = setup();
    pressEsc();
    act(() => result.current.exit());
    expect(result.current.mode).toBe('off');
    expect(onExit).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('calling enter twice is a no-op', async () => {
    const api = fakeFullscreenApi(el);
    const { result } = setup();
    await act(async () => {
      result.current.enter();
      result.current.enter();
    });
    await act(async () => result.current.enter());
    expect(api.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(result.current.mode).toBe('api');
  });

  it('calling enter twice in css mode keeps the first saved scroll position', () => {
    window.scrollY = 100;
    const { result } = setup();
    act(() => result.current.enter());
    window.scrollY = 0;
    act(() => result.current.enter());
    act(() => result.current.exit());
    expect(scrollTo).toHaveBeenLastCalledWith(0, 100);
  });

  it('unmounting in api mode exits full screen', async () => {
    const api = fakeFullscreenApi(el);
    const { result, unmount } = setup();
    await act(async () => result.current.enter());
    unmount();
    expect(api.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('unmounting in css mode removes the lock class', () => {
    const { result, unmount } = setup();
    act(() => result.current.enter());
    expect(isLocked()).toBe(true);
    unmount();
    expect(isLocked()).toBe(false);
  });
});
