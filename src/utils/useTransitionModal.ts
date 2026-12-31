import { useEffect, useState } from 'react';

/**
 * Provides smooth two-way enter and exit transitions for modals, drawers, and bottom sheets.
 * Keeps the component mounted in the DOM until the exit animation completes.
 */
export function useTransitionModal(isOpen: boolean, durationMs = 220) {
  const [mounted, setMounted] = useState(isOpen);
  const [active, setActive] = useState(false);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (isOpen) {
      setMounted(true);
      const raf1 = requestAnimationFrame(() => {
        const raf2 = requestAnimationFrame(() => {
          setActive(true);
        });
        return () => cancelAnimationFrame(raf2);
      });
      return () => cancelAnimationFrame(raf1);
    } else {
      setActive(false);
      timer = setTimeout(() => {
        setMounted(false);
      }, durationMs);
      return () => clearTimeout(timer);
    }
  }, [isOpen, durationMs]);

  return { mounted, active };
}
