import './styles.css';
import { el } from './menu/dom';
import { createMenuShell, type MenuInput, type MenuShell } from './menu/shell';
import type { MenuItem, MenuPage, PageFactory } from './menu/model';
import { fullscreenRow, settingsRoot, type SettingsServices } from './menu/settingsPages';
import { createLogo } from './logo/logo';

export const TITLE_TAGLINE = 'Small rat. Big clan. Long night.';

export interface TitleScreen {
  readonly root: HTMLElement;
  readonly shell: MenuShell;
  /** Shows the title again (quit to title); the menu starts on its first page. */
  show(): void;
  /** Fade out (`instant`: gone at once, used under a story screen that already covers it). Resolves when gone (the element stays for `show`). */
  hide(instant?: boolean): Promise<void>;
  tick(): void;
  destroy(): void;
}

export interface TitleOptions {
  /** P7-194: package.json's version, shown small in the bottom right corner (`v0.0.1`). */
  version: string;
  /** The build stamp (ISO date and time) shown after the version, by its date only. */
  build?: string;
  /** Menu navigation goes through the action layer (ui_up, ui_down, ui_confirm, ...). */
  input: MenuInput;
  settings: SettingsServices;
  /** keyart_title url, or null to draw the plain ink background. */
  keyartUrl?: string | null;
  /** True when the save has any progress: Continue is on and New Game asks before erasing. */
  hasSave?: () => boolean;
  /** Start a fresh game (the host erases the save when needed). */
  onNewGame(): void;
  onContinue?(): void;
  /** P6-040: Extras > Credits plays the ending's credits roll. */
  onCredits?(): void;
  /** A touch device (the home screen tip shows where fullscreen is not supported). */
  touch?: boolean;
}

/** P7-194: the corner text: `v0.0.1 (2026-11-24)`; a version that is not a number is shown as it is. */
export function titleVersionText(version: string, build?: string): string {
  const v = /^\d/.test(version) ? `v${version}` : version;
  const day = build && /^\d{4}-\d{2}-\d{2}/.test(build) ? build.slice(0, 10) : null;
  return day ? `${v} (${day})` : v;
}

/** DOM title screen: full bleed key art (src/ui/keyart.ts, the rat on the right), ink menu panel on the quiet left side (STYLE_BIBLE UI). */
export function createTitleScreen(parent: HTMLElement, opts: TitleOptions): TitleScreen {
  const hasSave = (): boolean => opts.hasSave?.() === true;
  let shell: MenuShell;

  // P2-165: the logo (wordmark, tail, ネズミ seal; src/ui/logo) and the tagline sit over the dark left of the art, above the
  // panel; the root page's own head is empty so the menu starts right under them.
  const brand = el('div', 'title-brand');
  const h1 = el('h1', 'title-logo');
  h1.append(createLogo({ className: 'title-logo-mark', label: 'NEZUMI' }));
  brand.append(h1, el('p', 'title-sub', TITLE_TAGLINE));
  const header = (): HTMLElement => el('div', 'title-head');

  const confirmNew: PageFactory = () => ({
    id: 'title_confirm_new',
    title: 'Start over?',
    kicker: 'New game',
    focusId: 'no',
    items: [
      { kind: 'button', id: 'no', label: 'No, go back', run: () => void shell.stack.cancel() },
      { kind: 'button', id: 'yes', label: 'Yes, erase my progress', danger: true, run: opts.onNewGame },
    ],
    footnote: 'Your saved missions, cheese and wardrobe will be erased.',
  });

  // P6-040: Extras holds the credits roll (the ending's, src/data/credits.json), played over the title.
  const extras: PageFactory = () => ({
    id: 'title_extras',
    title: 'Extras',
    items: [
      { kind: 'button', id: 'credits', label: 'Credits', run: () => opts.onCredits?.() },
      { kind: 'button', id: 'back', label: 'Back', run: () => void shell.stack.cancel() },
    ],
  });

  const settingsPage = settingsRoot(opts.settings, () => shell.stack);

  const root: PageFactory = (): MenuPage => {
    const items: MenuItem[] = [
      { kind: 'button', id: 'new', label: 'New Game', run: () => (hasSave() ? shell.stack.push(confirmNew) : opts.onNewGame()) },
      hasSave()
        ? { kind: 'button', id: 'continue', label: 'Continue', run: () => opts.onContinue?.() }
        : { kind: 'button', id: 'continue', label: 'Continue', tag: 'No save', disabled: true, run: () => undefined },
      { kind: 'button', id: 'chapters', label: 'Chapter Select', tag: 'Soon', disabled: true, run: () => undefined },
      { kind: 'button', id: 'settings', label: 'Settings', run: () => shell.stack.push(settingsPage) },
      ...(opts.settings.fullscreen ? [fullscreenRow(opts.settings.fullscreen, () => shell.refresh())] : []),
      { kind: 'button', id: 'extras', label: 'Extras', run: () => shell.stack.push(extras) },
    ];
    const page: MenuPage = { id: 'title', title: 'NEZUMI', header, focusId: hasSave() ? 'continue' : 'new', items };
    // iPhone Safari has no page fullscreen: a home screen launch is the way (decisions.md 2026-10-08).
    if (opts.settings.fullscreen && !opts.settings.fullscreen.supported && opts.touch) page.footnote = 'For full screen, tap Share, then Add to Home Screen.';
    // P7-007: the one line tip on a phone or tablet that can go full screen.
    else if (opts.touch) page.footnote = 'Best held sideways, in full screen. Left thumb moves, right thumb looks.';
    return page;
  };

  shell = createMenuShell(parent, {
    variant: 'title',
    root,
    input: opts.input,
    keyartUrl: opts.keyartUrl ?? null,
    fullscreenHint: !!opts.settings.fullscreen?.supported,
    brand,
  });
  shell.root.setAttribute('aria-label', 'Title screen');
  shell.root.classList.add('title-screen');
  // P7-194: the version string in the screen's bottom right corner (it was the panel's foot, a full build stamp).
  const corner = el('div', 'title-version', titleVersionText(opts.version, opts.build));
  corner.setAttribute('aria-label', `Version ${corner.textContent}`);
  shell.root.append(corner);

  return {
    root: shell.root,
    shell,
    show: () => {
      shell.root.classList.remove('leaving');
      shell.show();
    },
    hide: (instant = false) =>
      new Promise<void>((resolve) => {
        if (instant) {
          shell.hide();
          resolve();
          return;
        }
        shell.root.classList.add('leaving');
        let done = false;
        const finish = (): void => {
          if (done) return;
          done = true;
          shell.hide();
          resolve();
        };
        shell.root.addEventListener('animationend', finish, { once: true });
        setTimeout(finish, 500);
      }),
    tick: () => shell.tick(),
    destroy: () => shell.destroy(),
  };
}
