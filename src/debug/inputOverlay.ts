import type { InputManager } from '../core/input';

/** ?debug=1 overlay: lists active actions and the move/look vectors. Pointer-events none, bottom-right (the HUD light gem owns the bottom-left). */
export interface InputOverlay {
  update(): void;
  destroy(): void;
}

export function createInputOverlay(input: InputManager): InputOverlay {
  const el = document.createElement('div');
  el.id = 'debug-input-overlay';
  el.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:9999;pointer-events:none;font:11px/1.35 ui-monospace,Menlo,monospace;' +
    'color:#bfe9ee;background:rgba(8,12,18,.72);border:1px solid rgba(90,220,235,.35);padding:4px 7px;border-radius:3px;min-width:120px;white-space:pre';
  document.body.append(el);
  let last = '';
  return {
    update(): void {
      const s = input.snapshot();
      const f = (n: number): string => n.toFixed(2).padStart(5);
      const text =
        `input  ${s.active.length ? s.active.join(' ') : '-'}\n` +
        `move ${f(s.move.x)} ${f(s.move.y)}  look ${f(s.look.x)} ${f(s.look.y)}`;
      if (text !== last) {
        el.textContent = text;
        last = text;
      }
    },
    destroy: () => el.remove(),
  };
}
