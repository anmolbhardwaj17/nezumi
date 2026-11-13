/**
 * P4-070: recovery from a load that hung or failed. Retry (and the automatic reload of a page whose build chunks are gone)
 * reloads the page and picks up from the save: before the reload the page writes what it was going to (a mission, maybe at
 * a checkpoint, the den, or plain Continue) to sessionStorage; the next boot reads it once and goes there instead of the
 * title. The save itself is already written (mission complete, checkpoint, page hide).
 */

export const RESUME_KEY = 'nezumi.resume';
export const AUTO_RELOAD_KEY = 'nezumi.autoReloadAt';
/** A resume note older than this is ignored (the player closed the tab and came back later: the title, as always). */
export const RESUME_MAX_AGE_MS = 10 * 60_000;
/** At most one automatic reload in this long (a broken deploy must not reload for ever: the panel shows instead). */
export const AUTO_RELOAD_GAP_MS = 60_000;

export type ResumeTarget = { kind: 'mission'; id: string; checkpoint?: number } | { kind: 'den' } | { kind: 'continue' };

export interface ResumeNote {
  target: ResumeTarget;
  /** Date.now() when written. */
  at: number;
  /** `retry` (the player pressed Retry), `auto` (a stale page reloaded itself) or `gfx` (P7-227: the WebGL context did not come back). */
  why: 'retry' | 'auto' | 'gfx';
  /** What went wrong, for the debug log after the reload. */
  stage: string;
  kind: 'stall' | 'error' | 'gfx';
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function writeResume(store: Store | null, note: ResumeNote): void {
  try {
    store?.setItem(RESUME_KEY, JSON.stringify(note));
  } catch {
    /* storage blocked: the reload lands on the title, Continue still works from the save */
  }
}

/** Reads and removes the resume note; null when there is none, it is too old or it does not parse. */
export function takeResume(store: Store | null, now: number): ResumeNote | null {
  let txt: string | null = null;
  try {
    txt = store?.getItem(RESUME_KEY) ?? null;
    store?.removeItem(RESUME_KEY);
  } catch {
    return null;
  }
  if (!txt) return null;
  try {
    const n = JSON.parse(txt) as Partial<ResumeNote>;
    if (typeof n.at !== 'number' || now - n.at > RESUME_MAX_AGE_MS || now < n.at - 5_000) return null;
    const t = n.target as Partial<ResumeTarget> | undefined;
    if (!t || (t.kind !== 'mission' && t.kind !== 'den' && t.kind !== 'continue')) return null;
    if (t.kind === 'mission' && typeof (t as { id?: unknown }).id !== 'string') return null;
    return { target: t as ResumeTarget, at: n.at, why: n.why === 'auto' || n.why === 'gfx' ? n.why : 'retry', stage: typeof n.stage === 'string' ? n.stage : '', kind: n.kind === 'error' || n.kind === 'gfx' ? n.kind : 'stall' };
  } catch {
    return null;
  }
}

/** True when an automatic reload may happen now (none in the last minute); marks it taken. */
export function takeAutoReload(store: Store | null, now: number): boolean {
  // No storage: no way to tell a reload loop from a first reload, so never reload by itself.
  if (!store) return false;
  try {
    const last = Number(store.getItem(AUTO_RELOAD_KEY) ?? NaN);
    if (Number.isFinite(last) && now - last < AUTO_RELOAD_GAP_MS && now >= last) return false;
    store.setItem(AUTO_RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/**
 * Where a recovery goes: the story flow that was running (a mission start: at the saved checkpoint when the save holds one
 * for it), else the running mission at its saved checkpoint, else Continue (the den or the unfinished mission).
 */
export function resumeTarget(o: { flow: { kind: 'mission'; id: string } | { kind: 'den' } | null; mission: string | null; resume: { mission: string; checkpoint: number } | null }): ResumeTarget {
  const at = (id: string): ResumeTarget => (o.resume && o.resume.mission === id ? { kind: 'mission', id, checkpoint: o.resume.checkpoint } : { kind: 'mission', id });
  if (o.flow) return o.flow.kind === 'den' ? { kind: 'den' } : at(o.flow.id);
  if (o.mission) return at(o.mission);
  return { kind: 'continue' };
}
