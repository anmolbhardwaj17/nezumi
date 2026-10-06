import './styles.css';
import type { InputManager } from '../core/input';

export interface TitleScreen {
  readonly root: HTMLElement;
  /** Fade out and remove. Resolves when gone. */
  hide(): Promise<void>;
  destroy(): void;
}

export interface TitleOptions {
  version: string;
  /** Menu navigation and confirm go through the action layer (ui_up, ui_down, ui_confirm). */
  input: InputManager;
  onStart(): void;
}

interface MenuItem {
  label: string;
  tag?: string;
  enabled: boolean;
  action?: () => void;
}

/** DOM title screen in the STYLE_BIBLE UI style: ink panel, thin neon-cyan border, bone text. */
export function createTitleScreen(parent: HTMLElement, opts: TitleOptions): TitleScreen {
  const root = document.createElement('section');
  root.className = 'title-screen';
  root.setAttribute('aria-label', 'Title screen');

  const items: MenuItem[] = [
    { label: 'Start', enabled: true, action: opts.onStart },
    { label: 'Continue', tag: 'No save', enabled: false },
    { label: 'Settings', tag: 'Soon', enabled: false },
  ];

  const panel = document.createElement('div');
  panel.className = 'title-panel';

  // ネズミ is "nezumi" (rat) in katakana.
  const jp = el('p', 'title-jp', 'ネズミ');
  jp.lang = 'ja';
  const h1 = el('h1', 'title-main', 'NEZUMI');
  const sub = el('p', 'title-sub', 'One small rat. One long night.');
  const menu = el('ul', 'title-menu');
  const buttons: HTMLButtonElement[] = [];
  for (const item of items) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'title-btn';
    b.append(el('span', 'pip'), el('span', 'label', item.label));
    if (item.tag) b.append(el('span', 'tag', item.tag));
    if (!item.enabled) b.setAttribute('aria-disabled', 'true');
    b.addEventListener('click', () => item.enabled && item.action?.());
    li.append(b);
    menu.append(li);
    buttons.push(b);
  }
  const foot = el('div', 'title-foot');
  foot.append(el('span', '', 'Enter to select'), el('span', '', `Build ${opts.version}`));

  panel.append(jp, h1, sub, menu, foot);
  root.append(panel);
  parent.append(root);

  const focusIndex = (): number => buttons.indexOf(document.activeElement as HTMLButtonElement);
  const move = (d: number): void => {
    buttons[(Math.max(focusIndex(), 0) + d + buttons.length) % buttons.length]?.focus();
  };
  const confirm = (): void => {
    const idx = focusIndex();
    const item = items[idx < 0 ? 0 : idx];
    if (item?.enabled) item.action?.();
  };
  // Native Enter/Space on a focused button would also click it; the action layer does the activation.
  const onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'ArrowUp') e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  const offs = [
    opts.input.onPress('ui_down', () => move(1)),
    opts.input.onPress('ui_up', () => move(-1)),
    opts.input.onPress('ui_confirm', confirm),
  ];
  buttons[0]?.focus({ preventScroll: true });

  let destroyed = false;
  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    window.removeEventListener('keydown', onKey);
    for (const off of offs) off();
    root.remove();
  };
  return {
    root,
    hide: () =>
      new Promise<void>((resolve) => {
        root.classList.add('leaving');
        const done = (): void => {
          destroy();
          resolve();
        };
        root.addEventListener('animationend', done, { once: true });
        setTimeout(done, 500);
      }),
    destroy,
  };
}

function el(tag: string, cls = '', text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
