import { Transition, Variants } from 'motion/react';

/**
 * Architectural Bench Motion Vocabulary
 * -------------------------------------
 * Compositor-only (transform + opacity), fast deceleration, zero elastic bounce.
 * Honors `prefers-reduced-motion: reduce` everywhere.
 */

export const EASE_PRECISION = [0.2, 0.8, 0.2, 1] as const;

export const DURATIONS = {
  press: 0.11,
  fast: 0.15,
  ui: 0.18,
  panel: 0.21,
  settle: 0.22
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getPrecisionTransition(
  duration: number = DURATIONS.ui,
  reduced?: boolean
): Transition {
  if (reduced ?? prefersReducedMotion()) {
    return { duration: 0.01 };
  }
  return {
    duration,
    ease: EASE_PRECISION
  };
}

/**
 * 1. toolSwitch: Active rail indicator transition & tool header/overlay reveal
 */
export const TOOL_INDICATOR_TRANSITION: Transition = {
  duration: DURATIONS.ui,
  ease: EASE_PRECISION
};

export const toolSwitchVariants: Variants = {
  initial: { opacity: 0, y: 4 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATIONS.fast, ease: EASE_PRECISION }
  },
  exit: {
    opacity: 0,
    y: -3,
    transition: { duration: 0.12, ease: EASE_PRECISION }
  }
};

/**
 * 2. inspectorOpen / inspectorClose: Side panel slide without unmounting canvas
 */
export const inspectorDrawerVariants: Variants = {
  closed: {
    opacity: 0,
    x: 20,
    transition: { duration: DURATIONS.fast, ease: EASE_PRECISION }
  },
  open: {
    opacity: 1,
    x: 0,
    transition: { duration: DURATIONS.panel, ease: EASE_PRECISION }
  }
};

export const inspectorMobileSheetVariants: Variants = {
  closed: {
    opacity: 0,
    y: 24,
    transition: { duration: DURATIONS.fast, ease: EASE_PRECISION }
  },
  open: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATIONS.panel, ease: EASE_PRECISION }
  }
};

/**
 * 3. jobOpen: Continuous transition for Job Picker popover, Command Palette & Job Chip settle
 */
export const jobPickerVariants: Variants = {
  closed: {
    opacity: 0,
    scale: 0.98,
    y: -4,
    transition: { duration: DURATIONS.fast, ease: EASE_PRECISION }
  },
  open: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: DURATIONS.ui, ease: EASE_PRECISION }
  }
};

export const jobBackdropVariants: Variants = {
  closed: { opacity: 0, transition: { duration: 0.14 } },
  open: { opacity: 1, transition: { duration: 0.16 } }
};

/**
 * 4. entitySelect: Crisp inspector bind crossfade when switching selected plane / edge / wall
 */
export const entitySelectVariants: Variants = {
  initial: { opacity: 0.65, y: 3 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATIONS.fast, ease: EASE_PRECISION }
  }
};

/**
 * 5. recomputeSettle: Tactile settle pulse on dependent flashings, metrics, and geometry statuses
 */
export const recomputeSettleVariants: Variants = {
  initial: { opacity: 0.72, scale: 0.99 },
  settled: {
    opacity: 1,
    scale: 1,
    transition: { duration: DURATIONS.settle, ease: EASE_PRECISION }
  }
};

/**
 * 6. pressable: Subtle tactile press & release across precision controls
 */
export function getPressableProps(reduced: boolean | null | undefined = false) {
  if (reduced) return {};
  return {
    whileTap: { scale: 0.975 },
    transition: { duration: DURATIONS.press, ease: EASE_PRECISION }
  };
}
