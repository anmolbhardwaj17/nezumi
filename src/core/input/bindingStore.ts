import { parseBindings, serializeBindings, type BindingMap } from './bindings';

export const BINDINGS_KEY = 'nezumi.bindings';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Saved control overrides on top of the defaults. Never throws (private window, bad JSON). */
export function loadBindings(storage: StorageLike | null = browserStorage()): BindingMap {
  try {
    return parseBindings(storage?.getItem(BINDINGS_KEY));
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
