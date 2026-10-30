import type { MissionResults } from '../../missions/runtime/results';
import { el, iconImg } from './dom';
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

export interface ResultsOptions {
  input: MenuInput;
  imageUrl(id: string): string | null;
  onRetry(): void;
  onQuit(): void;
  /**
   * The core mission the story goes on with after `missionId` was completed (`nextStoryAfter`, P2-160); null hides Next.
   * `built: false` shows Next disabled with "Coming soon" (the same job Ginko's card names).
   */
  nextMission(missionId: string): { id: string; title: string; built: boolean } | null;
  onNext(id: string): void;
  /** P2-026: back to the den hub between missions. Left out: no Back to den row. */
  onDen?(): void;
}

export interface ResultsScreen {
  readonly shell: MenuShell;
  /** P4-071: `fadeMs` fades the card in that long (the end beat's crossfade); 180 ms otherwise. */
  show(results: MissionResults, fadeMs?: number): void;
  hide(): void;
  readonly current: MissionResults | null;
}

const row = (term: string, value: string, extra?: HTMLElement | null, cls = ''): HTMLElement => {
  const r = el('div', `results-row ${cls}`.trim());
  const dt = el('dt', '', term);
  const dd = el('dd');
  if (extra) dd.append(extra);
  dd.append(el('span', '', value));
  r.append(dt, dd);
  return r;
};

/** Mission results: grade, time, detections, cheese, optional objective, then Next mission, Back to den, Retry, Quit to title. */
export function createResultsScreen(parent: HTMLElement, opts: ResultsOptions): ResultsScreen {
  let results: MissionResults | null = null;

  const header = (): HTMLElement => {
    const r = results;
    const wrap = el('div', 'results-head');
    if (!r) return wrap;
    const done = r.outcome === 'complete';
    wrap.append(el('p', `menu-kicker ${done ? '' : 'bad'}`, done ? 'Mission complete' : r.failReason === 'caught' ? 'Caught' : 'Mission failed'), el('h2', 'menu-title', r.title));
    const body = el('div', 'results-body');
    const grade = el('div', `results-grade g-${done ? r.grade : 'F'}`, done ? r.grade : 'X');
    grade.setAttribute('aria-label', done ? `Grade ${r.grade}` : 'Failed');
    const list = el('dl', 'results-list');
    list.append(row('Time', r.timeText, null, r.newBest && done ? 'best' : ''));
    if (r.newBest && done) list.lastElementChild?.append(el('em', 'results-best', 'New best'));
    list.append(row('Seen', r.detections === 0 ? 'Never' : `${r.detections} time${r.detections === 1 ? '' : 's'}`));
    // P2-113: every catch restarted at a checkpoint; each one is also a detection above.
    list.append(row('Times caught', String(r.timesCaught ?? 0), null, (r.timesCaught ?? 0) > 0 ? 'miss' : ''));
    list.append(row('Hidden cheese', `${r.cheese.found} of ${r.cheese.total}`, iconImg(opts.imageUrl('icon_cheese'), 22, '')));
    list.append(row('Objectives', `${r.objectives.done} of ${r.objectives.total}`, iconImg(opts.imageUrl('icon_objective'), 22, '')));
    if (r.optional) list.append(row(r.optional.text, r.optional.done ? 'Done' : 'Missed', null, r.optional.done ? 'ok' : 'miss'));
    if (done) list.append(row('Cheese earned', `+${r.cheeseGained}`, iconImg(opts.imageUrl('icon_cheese'), 22, ''), 'earn'));
    // P2-021: a first completion's new rank and unlocks (Miso's shop opens its first cosmetics after M04).
    if (done && r.rankUp) list.append(row('New rank', r.rankUp, null, 'ok'));
    if (done && r.unlocked && r.unlocked.length) list.append(row('Unlocked', r.unlocked.join(', '), null, 'ok'));
    body.append(grade, list);
    wrap.append(body);
    return wrap;
  };

  const shell = createMenuShell(parent, {
    variant: 'results',
    input: opts.input,
    hidden: true,
    root: (): MenuPage => {
      const done = results?.outcome === 'complete';
      const next = done && results ? opts.nextMission(results.missionId) : null;
      const items: MenuItem[] = [];
      if (next?.built) items.push({ kind: 'button', id: 'next', label: `Next: ${next.title}`, run: () => opts.onNext(next.id) });
      else if (next) items.push({ kind: 'button', id: 'next', label: `Next: ${next.title}`, tag: 'Coming soon', disabled: true, run: () => undefined });
      // P2-026: the den hub is the way forward when no next mission is built (focused then), and always one row away.
      if (opts.onDen) items.push({ kind: 'button', id: 'den', label: 'Back to den', run: opts.onDen });
      items.push({ kind: 'button', id: 'retry', label: done ? 'Play again' : 'Retry', run: opts.onRetry });
      items.push({ kind: 'button', id: 'quit', label: 'Quit to title', run: opts.onQuit });
      const forward = opts.onDen ? 'den' : 'quit';
      return { id: 'results', title: results?.title ?? 'Results', header, items, ...(done && !next?.built ? { focusId: forward } : {}) };
    },
  });
  shell.root.setAttribute('aria-label', 'Mission results');
  return {
    shell,
    get current() {
      return results;
    },
    show(r, fadeMs) {
      results = r;
      if (fadeMs !== undefined) shell.root.style.setProperty('--shell-in', `${Math.max(0, Math.round(fadeMs))}ms`);
      else shell.root.style.removeProperty('--shell-in');
      shell.show();
    },
    hide() {
      shell.hide();
    },
  };
}
