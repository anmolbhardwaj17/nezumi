/**
 * P7-227: the short note over the blank canvas while the WebGL context is lost ("Restoring graphics"), then "Graphics
 * restored" for a moment. Above the black fade and the HUD, never takes input.
 */
export interface GfxNote {
  set(text: string | null): void;
  readonly text: string | null;
}

export function createGfxNote(root: HTMLElement): GfxNote {
  const el = document.createElement('div');
  el.className = 'gfx-note';
  el.setAttribute('role', 'status');
  el.hidden = true;
  const dot = document.createElement('span');
  dot.className = 'gfx-note-dot';
  const label = document.createElement('span');
  label.className = 'gfx-note-text';
  el.append(dot, label);
  root.appendChild(el);
  let text: string | null = null;
  return {
    set(t) {
      if (t === text) return;
      text = t;
      el.hidden = t === null;
      label.textContent = t ?? '';
      el.classList.toggle('back', t !== null && t.startsWith('Graphics restored'));
    },
    get text() {
      return text;
    },
  };
}
