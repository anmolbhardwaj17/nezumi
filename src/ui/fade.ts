import type { FadeApi } from '../world/regionRuntime';

/**
 * Full screen black overlay for region transitions (walking through a pipe, a door gap, a drain). It never blocks
 * pointer events. If the page cannot animate (hidden tab) the promise still resolves after `ms`.
 */
export function createFade(root: HTMLElement): FadeApi {
  const el = document.createElement('div');
  el.id = 'fade-overlay';
  Object.assign(el.style, { position: 'fixed', inset: '0', background: '#05070b', opacity: '0', pointerEvents: 'none', zIndex: '40' });
  root.appendChild(el);
  return {
    to(opacity, ms) {
      el.style.transition = `opacity ${ms}ms ease-in-out`;
      el.style.opacity = String(opacity);
      return new Promise((resolve) => setTimeout(resolve, ms));
    },
  };
}
