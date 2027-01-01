import {
  MOTION_DURATION_MS,
  MOTION_EASING,
  useAnimatedPresence,
} from './useAnimatedPresence';

export { MOTION_DURATION_MS, MOTION_EASING, useAnimatedPresence };

/**
 * Compatibility wrapper backed by useAnimatedPresence(isOpen, durationMs).
 */
export function useTransitionModal(isOpen: boolean, durationMs = MOTION_DURATION_MS) {
  const { shouldRender, isActive, isClosing } = useAnimatedPresence(isOpen, durationMs);
  return { mounted: shouldRender, active: isActive, isClosing };
}
