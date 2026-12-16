import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** `api`: the browser's Fullscreen API; `css`: the fixed-position fallback (iPhone Safari). */
export type FullScreenMode = 'off' | 'api' | 'css';

export interface UseFullScreenOptions {
  /** Called after leaving full screen, once the page is back and scrolled (focus goes here). */
  onExit?: () => void;
}

export interface FullScreen {
  mode: FullScreenMode;
  enter: () => void;
  exit: () => void;
}

/** Class on `<html>` while the CSS fallback covers the viewport (`overflow: hidden`). */
export const FULLSCREEN_LOCK_CLASS = 'fullscreen-lock';

const apiAvailable = (el: HTMLElement) =>
  document.fullscreenEnabled === true && typeof el.requestFullscreen === 'function';

/**
 * Makes `ref`'s element full screen (VC-038): the Fullscreen API where it works, else a CSS
 * fallback. Esc, the Exit button and leaving from outside the app all return to the page, with
 * its scroll position restored.
 */
export function useFullScreen(
  ref: RefObject<HTMLElement | null>,
  { onExit }: UseFullScreenOptions = {},
): FullScreen {
  const [mode, setMode] = useState<FullScreenMode>('off');
  // Live copies, read by event handlers: `pending` while requestFullscreen is in flight.
  const modeRef = useRef<FullScreenMode>('off');
  const pendingRef = useRef(false);
  const savedScrollRef = useRef(0);
  const onExitRef = useRef(onExit);
  const wasOnRef = useRef(false);
  useEffect(() => {
    onExitRef.current = onExit;
  });

  const change = useCallback((next: FullScreenMode) => {
    modeRef.current = next;
    setMode(next);
  }, []);

  const enter = useCallback(() => {
    const el = ref.current;
    if (!el || modeRef.current !== 'off' || pendingRef.current) return;
    savedScrollRef.current = window.scrollY;
    if (!apiAvailable(el)) {
      change('css');
      return;
    }
    pendingRef.current = true;
    let request: Promise<void>;
    try {
      request = Promise.resolve(el.requestFullscreen());
    } catch (error) {
      request = Promise.reject(error);
    }
    request.then(
      () => {
        pendingRef.current = false;
        if (document.fullscreenElement === el && modeRef.current === 'off') change('api');
      },
      () => {
        pendingRef.current = false;
        if (modeRef.current === 'off') change('css');
      },
    );
  }, [ref, change]);

  const exit = useCallback(() => {
    if (modeRef.current === 'api') {
      if (document.fullscreenElement) {
        void Promise.resolve(document.exitFullscreen()).catch(() => change('off'));
      } else {
        change('off');
      }
    } else if (modeRef.current === 'css') {
      change('off');
    }
  }, [change]);

  // Entering or leaving the browser's full screen, from the app or from outside it.
  useEffect(() => {
    const handleChange = () => {
      const el = ref.current;
      if (el && document.fullscreenElement === el) {
        if (modeRef.current === 'off') change('api');
      } else if (modeRef.current === 'api') {
        change('off');
      }
    };
    document.addEventListener('fullscreenchange', handleChange);
    return () => document.removeEventListener('fullscreenchange', handleChange);
  }, [ref, change]);

  // Esc leaves the CSS mode; in API mode the browser handles it, unless it has not.
  useEffect(() => {
    if (mode === 'off') return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (mode === 'api' && !document.fullscreenElement) return;
      exit();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [mode, exit]);

  // The fallback locks the page behind it.
  useEffect(() => {
    if (mode !== 'css') return;
    const root = document.documentElement;
    root.classList.add(FULLSCREEN_LOCK_CLASS);
    return () => root.classList.remove(FULLSCREEN_LOCK_CLASS);
  }, [mode]);

  // Back on the page: restore the scroll position (the browser moves it), then focus.
  useLayoutEffect(() => {
    if (mode !== 'off') {
      wasOnRef.current = true;
      return;
    }
    if (!wasOnRef.current) return;
    wasOnRef.current = false;
    const y = savedScrollRef.current;
    window.scrollTo(0, y);
    // Chromium can still move the scroll position after `fullscreenchange`; set it again.
    requestAnimationFrame(() => {
      if (modeRef.current === 'off' && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    });
    onExitRef.current?.();
  }, [mode]);

  // Unmounting while full screen leaves it.
  useEffect(
    () => () => {
      document.documentElement.classList.remove(FULLSCREEN_LOCK_CLASS);
      if ((modeRef.current === 'api' || pendingRef.current) && document.fullscreenElement) {
        void Promise.resolve(document.exitFullscreen()).catch(() => {});
      }
      modeRef.current = 'off';
    },
    [],
  );

  return { mode, enter, exit };
}
