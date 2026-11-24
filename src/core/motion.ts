/**
 * P7-196: one answer to "should this move less?". The Reduce motion setting (`access.reduceMotion`, pushed here by
 * `applySettings`) or the system's reduced motion preference. Read by the render system (lens drops, flickers), the
 * gameplay effects, the fades and cards (`prefersReducedMotion` in src/ui/loading/inkScreen.ts), and the catch cam.
 * The fight feel and the camera shake read the setting itself (`settings.access.reduceMotion`), as P7-111 did.
 */
let setting = false;

/** Called by `applySettings` with the stored Reduce motion setting. */
export function setReduceMotionSetting(on: boolean): void {
  setting = on;
}

/** The stored Reduce motion setting as last applied. */
export function reduceMotionSetting(): boolean {
  return setting;
}

/** The system's reduced motion preference (false where there are no media queries). Never throws. */
export function osReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** The setting or the system preference. */
export function motionReduced(): boolean {
  return setting || osReducedMotion();
}
