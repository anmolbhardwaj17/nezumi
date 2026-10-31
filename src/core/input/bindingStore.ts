import { migrateBindings } from './bindingMigrate';
import { parseBindings, serializeBindings, type BindingMap } from './bindings';

export const BINDINGS_KEY = 'nezumi.bindings';
/** P5-068: the line a bindings migration left for the Key bindings screen (shown once, `takeBindingNotice`). */
export const BINDINGS_NOTICE_KEY = 'nezumi.bindings.notice';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Saved control overrides on top of the defaults. Never throws (private window, bad JSON). An older file is upgraded
 * (`migrateBindings`) and stored back at once; a notice it leaves waits for the Key bindings screen.
 */
export function loadBindings(storage: StorageLike | null = browserStorage()): BindingMap {
  try {
    const raw = storage?.getItem(BINDINGS_KEY);
    const mig = migrateBindings(raw);
    if (!mig) return parseBindings(raw);
    try {
      storage?.setItem(BINDINGS_KEY, mig.json);
      if (mig.notice) storage?.setItem(BINDINGS_NOTICE_KEY, mig.notice);
    } catch {
      /* storage blocked: the upgraded map still works for this visit */
    }
    return parseBindings(mig.json);
  } catch {
    return parseBindings(null);
  }
}

export function saveBindings(map: BindingMap, storage: StorageLike | null = browserStorage()): void {
  try {
    storage?.setItem(BINDINGS_KEY, serializeBindings(map));
  } catch {
    /* storage blocked: the in-memory map keeps working */
  }
}

/** P5-068: the migration's notice for the Key bindings screen, removed as it is read (one time), or ''. Never throws. */
export function takeBindingNotice(storage: StorageLike | null = browserStorage()): string {
  try {
    const n = storage?.getItem(BINDINGS_NOTICE_KEY) ?? '';
    if (n) storage?.removeItem?.(BINDINGS_NOTICE_KEY);
    return n;
  } catch {
    return '';
  }
}
