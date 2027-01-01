import React, { useEffect } from 'react';
import {
  MOTION_DURATION_MS,
  MOTION_EASING,
  useAnimatedPresence,
} from '../utils/useAnimatedPresence';

interface BaseMotionProps {
  isOpen: boolean;
  onClose?: () => void;
  children: React.ReactNode;
  className?: string;
  backdropClassName?: string;
  containerClassName?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  role?: 'dialog' | 'menu' | 'region';
  zIndexClass?: string;
  closeOnEscape?: boolean;
  closeOnBackdropClick?: boolean;
}

function useEscapeToClose(isOpen: boolean, onClose?: () => void, enabled = true) {
  useEffect(() => {
    if (!isOpen || !onClose || !enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, enabled]);
}

/**
 * Animated bottom sheet wrapper (slides up from bottom with fading backdrop).
 * Stays mounted until the 220ms exit animation finishes.
 */
export const AnimatedSheet: React.FC<BaseMotionProps> = ({
  isOpen,
  onClose,
  children,
  className = '',
  backdropClassName = 'bg-black/70',
  containerClassName = 'items-end w-full justify-center',
  style,
  ariaLabel,
  ariaLabelledBy,
  role = 'dialog',
  zIndexClass = 'z-50',
  closeOnEscape = true,
  closeOnBackdropClick = true,
}) => {
  const { shouldRender, isActive } = useAnimatedPresence(isOpen, MOTION_DURATION_MS);
  useEscapeToClose(isOpen, onClose, closeOnEscape);

  if (!shouldRender) return null;

  return (
    <div className={`fixed inset-0 ${zIndexClass} flex ${containerClassName}`} role="presentation">
      <div
        className={`fixed inset-0 ${backdropClassName} transition-opacity`}
        style={{
          opacity: isActive ? 1 : 0,
          transitionDuration: `${MOTION_DURATION_MS}ms`,
          transitionTimingFunction: MOTION_EASING,
          pointerEvents: isActive ? 'auto' : 'none',
        }}
        onClick={closeOnBackdropClick ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        role={role}
        aria-modal={role === 'dialog' ? true : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={`relative z-10 will-change-transform ${className}`}
        style={{
          ...style,
          opacity: isActive ? 1 : 0,
          transform: isActive ? 'translate3d(0, 0, 0)' : 'translate3d(0, 100%, 0)',
          transitionProperty: 'transform, opacity',
          transitionDuration: `${MOTION_DURATION_MS}ms`,
          transitionTimingFunction: MOTION_EASING,
          pointerEvents: isActive ? 'auto' : 'none',
        }}
      >
        {children}
      </div>
    </div>
  );
};

interface AnimatedDrawerProps extends BaseMotionProps {
  side?: 'left' | 'right';
}

/**
 * Animated side drawer wrapper (slides smoothly from left or right edge with fading backdrop).
 * Stays mounted until the 220ms exit animation finishes.
 */
export const AnimatedDrawer: React.FC<AnimatedDrawerProps> = ({
  isOpen,
  onClose,
  children,
  side = 'left',
  className = '',
  backdropClassName = 'bg-black/65 backdrop-blur-[1px]',
  containerClassName = '',
  style,
  ariaLabel,
  role = 'dialog',
  zIndexClass = 'z-50',
  closeOnEscape = true,
  closeOnBackdropClick = true,
}) => {
  const { shouldRender, isActive } = useAnimatedPresence(isOpen, MOTION_DURATION_MS);
  useEscapeToClose(isOpen, onClose, closeOnEscape);

  if (!shouldRender) return null;

  const offscreenTransform = side === 'left' ? 'translate3d(-100%, 0, 0)' : 'translate3d(100%, 0, 0)';
  const edgeClass = side === 'left' ? 'left-0' : 'right-0';

  return (
    <div className={`fixed inset-0 ${zIndexClass} ${containerClassName}`} role="presentation">
      <div
        className={`fixed inset-0 ${backdropClassName} transition-opacity`}
        style={{
          opacity: isActive ? 1 : 0,
          transitionDuration: `${MOTION_DURATION_MS}ms`,
          transitionTimingFunction: MOTION_EASING,
          pointerEvents: isActive ? 'auto' : 'none',
        }}
        onClick={closeOnBackdropClick ? onClose : undefined}
        aria-hidden="true"
      />
      <aside
        role={role}
        aria-modal={role === 'dialog' ? true : undefined}
        aria-label={ariaLabel}
        className={`fixed inset-y-0 ${edgeClass} z-10 flex flex-col will-change-transform ${className}`}
        style={{
          ...style,
          opacity: isActive ? 1 : 0,
          transform: isActive ? 'translate3d(0, 0, 0)' : offscreenTransform,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${MOTION_DURATION_MS}ms`,
          transitionTimingFunction: MOTION_EASING,
          pointerEvents: isActive ? 'auto' : 'none',
        }}
      >
        {children}
      </aside>
    </div>
  );
};

/**
 * Animated full-screen panel overlay (smooth vertical slide + fade).
 * Used for Orchestrator Studio, Settings/Plugins, and other full-screen tools.
 */
export const AnimatedOverlay: React.FC<BaseMotionProps> = ({
  isOpen,
  onClose,
  children,
  className = '',
  style,
  ariaLabel,
  role = 'dialog',
  zIndexClass = 'z-50',
  closeOnEscape = true,
}) => {
  const { shouldRender, isActive } = useAnimatedPresence(isOpen, MOTION_DURATION_MS);
  useEscapeToClose(isOpen, onClose, closeOnEscape);

  if (!shouldRender) return null;

  return (
    <div
      role={role}
      aria-modal={role === 'dialog' ? true : undefined}
      aria-label={ariaLabel}
      className={`fixed inset-0 ${zIndexClass} overflow-hidden will-change-transform ${className}`}
      style={{
        ...style,
        opacity: isActive ? 1 : 0,
        transform: isActive ? 'translate3d(0, 0, 0)' : 'translate3d(0, 16px, 0)',
        transitionProperty: 'transform, opacity',
        transitionDuration: `${MOTION_DURATION_MS}ms`,
        transitionTimingFunction: MOTION_EASING,
        pointerEvents: isActive ? 'auto' : 'none',
      }}
    >
      {children}
    </div>
  );
};

/**
 * Animated centered modal dialog (scales and fades in/out with backdrop fade).
 */
export const AnimatedModal: React.FC<BaseMotionProps> = ({
  isOpen,
  onClose,
  children,
  className = '',
  backdropClassName = 'bg-black/75 backdrop-blur-sm',
  containerClassName = 'p-3 sm:p-4',
  style,
  ariaLabel,
  ariaLabelledBy,
  role = 'dialog',
  zIndexClass = 'z-50',
  closeOnEscape = true,
  closeOnBackdropClick = true,
}) => {
  const { shouldRender, isActive } = useAnimatedPresence(isOpen, MOTION_DURATION_MS);
  useEscapeToClose(isOpen, onClose, closeOnEscape);

  if (!shouldRender) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center ${containerClassName}`}
      role="presentation"
    >
      <div
        className={`fixed inset-0 ${backdropClassName}`}
        style={{
          opacity: isActive ? 1 : 0,
          transitionProperty: 'opacity',
          transitionDuration: `${MOTION_DURATION_MS}ms`,
          transitionTimingFunction: MOTION_EASING,
          pointerEvents: isActive ? 'auto' : 'none',
        }}
        onClick={closeOnBackdropClick ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={`relative z-10 will-change-transform ${className}`}
        style={{
          ...style,
          opacity: isActive ? 1 : 0,
          transform: isActive ? 'translate3d(0, 0, 0) scale(1)' : 'translate3d(0, 16px, 0) scale(0.96)',
          transitionProperty: 'transform, opacity',
          transitionDuration: `${MOTION_DURATION_MS}ms`,
          transitionTimingFunction: MOTION_EASING,
          pointerEvents: isActive ? 'auto' : 'none',
        }}
      >
        {children}
      </div>
    </div>
  );
};

interface AnimatedPopoverProps extends BaseMotionProps {
  showBackdrop?: boolean;
  originClassName?: string;
  direction?: 'down' | 'up';
}

/**
 * Animated anchored popover menu (scales and fades smoothly both on open and close).
 */
export const AnimatedPopover: React.FC<AnimatedPopoverProps> = ({
  isOpen,
  onClose,
  children,
  className = '',
  backdropClassName = 'bg-transparent',
  style,
  ariaLabel,
  role = 'menu',
  zIndexClass = 'z-40',
  closeOnEscape = true,
  closeOnBackdropClick = true,
  showBackdrop = true,
  originClassName = 'origin-top-right',
  direction = 'down',
}) => {
  const { shouldRender, isActive } = useAnimatedPresence(isOpen, MOTION_DURATION_MS);
  useEscapeToClose(isOpen, onClose, closeOnEscape);

  if (!shouldRender) return null;

  const closedTransform =
    direction === 'up'
      ? 'translate3d(0, 8px, 0) scale(0.96)'
      : 'translate3d(0, -8px, 0) scale(0.96)';

  return (
    <>
      {showBackdrop && (
        <div
          className={`fixed inset-0 z-30 ${backdropClassName}`}
          style={{
            opacity: isActive ? 1 : 0,
            transitionProperty: 'opacity',
            transitionDuration: `${MOTION_DURATION_MS}ms`,
            transitionTimingFunction: MOTION_EASING,
            pointerEvents: isActive ? 'auto' : 'none',
          }}
          onClick={closeOnBackdropClick ? onClose : undefined}
          aria-hidden="true"
        />
      )}
      <div
        role={role}
        aria-label={ariaLabel}
        className={`${zIndexClass} ${originClassName} will-change-transform ${className}`}
        style={{
          ...style,
          opacity: isActive ? 1 : 0,
          transform: isActive ? 'translate3d(0, 0, 0) scale(1)' : closedTransform,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${MOTION_DURATION_MS}ms`,
          transitionTimingFunction: MOTION_EASING,
          pointerEvents: isActive ? 'auto' : 'none',
        }}
      >
        {children}
      </div>
    </>
  );
};
