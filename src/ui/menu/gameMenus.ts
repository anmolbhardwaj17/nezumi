import type { MenuItem, MenuPage } from './model';
import { fullscreenRow, settingsRoot, type SettingsServices } from './settingsPages';
import { createMenuShell, type MenuInput, type MenuShell } from './shell';

export interface PauseFacts {
  /** Mission title, or null in free roam. */
  mission: string | null;
  objective: string | null;
  /** P5-053: the optional goal and how it stands (the footnote's "Extra" line), or null. */
  optional?: { text: string; state: 'open' | 'done' | 'lost' } | null;
  /** A mission is running, so there is a checkpoint to restart from. */
  canRestart: boolean;
  /** A cutscene is playing (P2-032): the menu offers Skip cutscene. */
  cutscene?: boolean;
  /** P2-017: the cooking minigame is open under the menu: it offers Leave the stove. */
  cooking?: boolean;
}

export interface PauseOptions {
  input: MenuInput;
  settings: SettingsServices;
  facts(): PauseFacts;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  /** P2-032: skips the cutscene that is playing (and resumes). */
  onSkipCutscene?(): void;
  /** P2-017: ends the cook early (the pause menu over the cooking). */
  onLeaveCooking?(): void;
}

/** Pause menu: Resume, Restart from checkpoint, Settings, Fullscreen, Quit to title. Created hidden; `show()` opens it on the first page. */
export function createPauseMenu(parent: HTMLElement, opts: PauseOptions): MenuShell {
  let shell: MenuShell;
  const settingsPage = settingsRoot(opts.settings, () => shell.stack, 'Paused');
  shell = createMenuShell(parent, {
    variant: 'pause',
    input: opts.input,
    hidden: true,
    handleCancel: false,
    fullscreenHint: !!opts.settings.fullscreen?.supported,
    root: (): MenuPage => {
      const f = opts.facts();
      const items: MenuItem[] = [
        { kind: 'button', id: 'resume', label: 'Resume', run: opts.onResume },
        ...(f.cutscene && opts.onSkipCutscene ? [{ kind: 'button', id: 'skip_cutscene', label: 'Skip cutscene', run: opts.onSkipCutscene } as MenuItem] : []),
        ...(f.cooking && opts.onLeaveCooking ? [{ kind: 'button', id: 'leave_stove', label: 'Leave the stove', help: 'Stop cooking. Nothing is used up.', run: opts.onLeaveCooking } as MenuItem] : []),
        f.canRestart
          ? { kind: 'button', id: 'restart', label: 'Restart checkpoint', run: opts.onRestart }
          : { kind: 'button', id: 'restart', label: 'Restart checkpoint', tag: 'No mission', disabled: true, run: () => undefined },
        { kind: 'button', id: 'settings', label: 'Settings', run: () => shell.stack.push(settingsPage) },
        ...(opts.settings.fullscreen ? [fullscreenRow(opts.settings.fullscreen, () => shell.refresh())] : []),
        { kind: 'button', id: 'quit', label: 'Quit to title', danger: true, run: opts.onQuit },
      ];
      const page: MenuPage = { id: 'pause', title: f.mission ?? 'Paused', kicker: f.mission ? 'Paused' : undefined, items };
      const lines: string[] = [];
      if (f.objective) lines.push(`Objective: ${f.objective}`);
      // P5-053: the optional goal under it, with how it stands.
      if (f.optional) lines.push(`Extra: ${f.optional.text}${f.optional.state === 'done' ? ' (done)' : f.optional.state === 'lost' ? ' (missed)' : ''}`);
      if (lines.length) page.footnote = lines.join('\n');
      return page;
    },
  });
  shell.root.setAttribute('aria-label', 'Pause menu');
  return shell;
}
