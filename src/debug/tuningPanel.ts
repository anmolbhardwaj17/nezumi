import { activeMove, activeMoveValues, movePresetEdited, movePresetName, onMovePreset, setMovePreset, setMoveValue } from '../actors/player/moveTuning';
import { MOVE_PRESET_NAMES, MOVE_PRESETS } from '../actors/player/movePresets';

/**
 * Movement tuning panel (P2-101, TECH.md "Movement presets"). Only with `?debug=1`; closed by default (never in an
 * automated shot unless a scenario opens it), opened and closed with `TUNING_PANEL_KEY`. It shows the active preset and
 * every value with a number field and a slider; an edit is live on the next sim step (`setMoveValue`). Buttons pick a
 * preset (not saved: the Controls setting is the player's), put the preset's own numbers back, and copy the table as JSON.
 */
export const TUNING_PANEL_KEY = 'F8';

export interface TuningPanel {
  readonly open: boolean;
  toggle(open?: boolean): void;
  destroy(): void;
}

/** Slider range for a value: 0 to three times it (at least 1), signed values both ways. */
export function sliderRange(v: number): { min: number; max: number; step: number } {
  const top = Math.max(1, Math.abs(v) * 3);
  const min = v < 0 ? -top : 0;
  const span = top - min;
  const step = span / 300;
  return { min, max: top, step: Number(step.toPrecision(2)) };
}

const fmt = (v: number): string => String(Math.round(v * 10000) / 10000);

export function createTuningPanel(doc: Document = document, win: Window = window): TuningPanel {
  const el = doc.createElement('div');
  el.id = 'debug-tuning-panel';
  el.style.cssText =
    'position:fixed;right:10px;top:10px;z-index:10000;display:none;width:380px;max-height:calc(100vh - 20px);overflow:auto;' +
    'font:12px/1.4 ui-monospace,Menlo,monospace;color:#e6eef0;background:rgba(10,14,20,.92);border:1px solid rgba(90,220,235,.45);' +
    'border-radius:4px;padding:8px 10px;box-sizing:border-box';
  doc.body.append(el);
  let open = false;
  const fields = new Map<string, { num: HTMLInputElement; range: HTMLInputElement }>();

  const head = doc.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px';
  const title = doc.createElement('div');
  title.style.cssText = 'font-weight:700;font-size:13px';
  head.append(title);
  const hint = doc.createElement('div');
  hint.textContent = `${TUNING_PANEL_KEY} closes`;
  hint.style.cssText = 'color:#8fa6ab;font-size:11px';
  head.append(hint);
  el.append(head);

  const bar = doc.createElement('div');
  bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px';
  const button = (label: string, id: string, run: () => void): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset['id'] = id;
    b.style.cssText = 'font:inherit;color:#e6eef0;background:#1d2a33;border:1px solid #3d5966;border-radius:3px;padding:2px 7px;cursor:pointer';
    b.addEventListener('click', run);
    bar.append(b);
    return b;
  };
  const presetButtons = MOVE_PRESET_NAMES.map((n) => button(n.charAt(0).toUpperCase() + n.slice(1), `preset_${n}`, () => void setMovePreset(n)));
  button('Reset to preset', 'reset', () => void setMovePreset(movePresetName()));
  const status = doc.createElement('div');
  status.style.cssText = 'color:#8fa6ab;font-size:11px;min-height:15px;margin-bottom:4px';
  button('Copy JSON', 'copy', () => {
    const json = JSON.stringify({ preset: movePresetName(), values: activeMove() }, null, 1);
    const done = (ok: boolean): void => {
      status.textContent = ok ? 'Copied the table as JSON.' : 'Copy failed: the browser refused the clipboard.';
    };
    try {
      void win.navigator.clipboard.writeText(json).then(
        () => done(true),
        () => done(false),
      );
    } catch {
      done(false);
    }
  });
  el.append(bar, status);

  const list = doc.createElement('div');
  el.append(list);
  let group = '';
  for (const [path] of activeMoveValues()) {
    const g = path.split('.')[0] ?? '';
    if (g !== group) {
      group = g;
      const h = doc.createElement('div');
      h.textContent = g;
      h.style.cssText = 'margin:7px 0 2px;color:#5adceb;font-weight:700;text-transform:uppercase;font-size:11px;letter-spacing:.06em';
      list.append(h);
    }
    const row = doc.createElement('label');
    row.dataset['key'] = path;
    row.style.cssText = 'display:grid;grid-template-columns:118px 72px 1fr;gap:6px;align-items:center;margin:1px 0';
    const name = doc.createElement('span');
    name.textContent = path.split('.')[1] ?? path;
    name.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    const num = doc.createElement('input');
    num.type = 'number';
    num.dataset['key'] = path;
    num.style.cssText = 'width:72px;box-sizing:border-box;font:inherit;color:#e6eef0;background:#0f171d;border:1px solid #33464f;border-radius:2px;padding:1px 3px';
    const range = doc.createElement('input');
    range.type = 'range';
    range.style.cssText = 'width:100%';
    const apply = (raw: string): void => {
      const v = Number(raw);
      if (raw.trim() !== '' && Number.isFinite(v)) setMoveValue(path, v);
    };
    num.addEventListener('change', () => apply(num.value));
    range.addEventListener('input', () => apply(range.value));
    row.append(name, num, range);
    list.append(row);
    fields.set(path, { num, range });
  }

  /** Redraws the numbers (a preset change, an edit, a reset); the field being typed in keeps its text. */
  const refresh = (): void => {
    const name = movePresetName();
    title.textContent = `Movement: ${name.charAt(0).toUpperCase() + name.slice(1)}${movePresetEdited() ? ' (edited)' : ''}`;
    presetButtons.forEach((b, i) => {
      b.style.background = MOVE_PRESET_NAMES[i] === name ? '#2f6170' : '#1d2a33';
    });
    const base = new Map<string, number>(Object.entries(MOVE_PRESETS[name]).flatMap(([g, v]) => Object.entries(v as Record<string, number>).map(([k, n]) => [`${g}.${k}`, n] as const)));
    for (const [path, v] of activeMoveValues()) {
      const f = fields.get(path);
      if (!f) continue;
      if (doc.activeElement !== f.num) f.num.value = fmt(v);
      const r = sliderRange(base.get(path) ?? v);
      f.range.min = String(Math.min(r.min, v));
      f.range.max = String(Math.max(r.max, v));
      f.range.step = String(r.step);
      if (doc.activeElement !== f.range) f.range.value = String(v);
      f.num.style.borderColor = Math.abs((base.get(path) ?? v) - v) > 1e-9 ? '#d79a3a' : '#33464f';
    }
  };
  const off = onMovePreset(() => {
    if (open) refresh();
  });

  // Typing in the panel must not walk the rat or open the pause menu (the game listens on window, bubbling).
  const stop = (e: Event): void => {
    const k = (e as KeyboardEvent).code;
    if (k !== TUNING_PANEL_KEY) e.stopPropagation();
  };
  el.addEventListener('keydown', stop);
  el.addEventListener('keyup', stop);

  const panel: TuningPanel = {
    get open() {
      return open;
    },
    toggle(want?: boolean): void {
      open = want ?? !open;
      el.style.display = open ? 'block' : 'none';
      if (open) refresh();
    },
    destroy(): void {
      off();
      win.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== TUNING_PANEL_KEY || e.repeat) return;
    e.preventDefault();
    panel.toggle();
  };
  win.addEventListener('keydown', onKey);
  return panel;
}
