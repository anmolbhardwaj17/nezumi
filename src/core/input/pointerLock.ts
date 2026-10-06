export interface PointerLockHandle {
  isLocked(): boolean;
  release(): void;
  dispose(): void;
}

/**
 * Requests pointer lock when `target` is clicked and `canRequest()` allows it (not on menus).
 * Never throws: headless browsers and denied requests are ignored silently.
 */
export function attachPointerLock(target: HTMLElement, canRequest: () => boolean): PointerLockHandle {
  const onClick = (): void => {
    if (!canRequest() || document.pointerLockElement) return;
    try {
      const r: unknown = target.requestPointerLock();
      if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => undefined);
    } catch {
      /* unsupported or blocked */
    }
  };
  const onError = (): void => undefined; // expected in headless or when the user exits quickly
  target.addEventListener('click', onClick);
  document.addEventListener('pointerlockerror', onError);
  return {
    isLocked: () => document.pointerLockElement === target,
    release: () => {
      try {
        document.exitPointerLock();
      } catch {
        /* ignore */
      }
    },
    dispose: () => {
      target.removeEventListener('click', onClick);
      document.removeEventListener('pointerlockerror', onError);
    },
  };
}
