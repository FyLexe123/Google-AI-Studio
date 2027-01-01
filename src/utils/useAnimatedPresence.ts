import { useEffect, useRef, useState } from 'react';

export const MOTION_DURATION_MS = 220;
export const MOTION_EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';

export interface AnimatedPresenceState {
  shouldRender: boolean;
  isClosing: boolean;
  isActive: boolean;
}

/**
 * Keeps popovers, bottom sheets, drawers, and modals mounted in the DOM
 * during their 220ms exit animation before unmounting.
 */
export function useAnimatedPresence(
  isOpen: boolean,
  duration = MOTION_DURATION_MS
): AnimatedPresenceState {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isClosing, setIsClosing] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const wasRenderedRef = useRef(isOpen);

  useEffect(() => {
    let raf1: number | undefined;
    let raf2: number | undefined;
    let timer: number | undefined;

    const reduced =
      typeof document !== 'undefined' &&
      (document.documentElement.getAttribute('data-reduced-motion') === 'true' ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const effectiveDuration = reduced ? 16 : duration;

    if (isOpen) {
      wasRenderedRef.current = true;
      setShouldRender(true);
      setIsClosing(false);
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setIsActive(true);
        });
      });
    } else {
      setIsActive(false);
      if (wasRenderedRef.current) {
        setIsClosing(true);
        timer = window.setTimeout(() => {
          wasRenderedRef.current = false;
          setShouldRender(false);
          setIsClosing(false);
        }, effectiveDuration);
      } else {
        setShouldRender(false);
        setIsClosing(false);
      }
    }

    return () => {
      if (raf1 !== undefined) window.cancelAnimationFrame(raf1);
      if (raf2 !== undefined) window.cancelAnimationFrame(raf2);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [isOpen, duration]);

  return {
    shouldRender: shouldRender || isOpen,
    isClosing,
    isActive,
  };
}
