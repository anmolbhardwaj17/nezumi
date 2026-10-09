import { describe, expect, it } from 'vitest';
import { FullscreenController, type FullscreenDoc, type FullscreenTarget } from './fullscreen';

/** A fake document: standard or webkit-only API, entering sets the element and fires the change event. */
function fake(kind: 'standard' | 'webkit', active: () => boolean | null = () => true) {
  const listeners = new Map<string, Set<() => void>>();
  let el: Element | null = null;
  const fire = (t: string): void => listeners.get(t)?.forEach((f) => f());
  const ev = kind === 'standard' ? 'fullscreenchange' : 'webkitfullscreenchange';
  const doc: FullscreenDoc & { [k: string]: unknown } = {
    addEventListener: (t, f) => void (listeners.get(t) ?? listeners.set(t, new Set()).get(t))?.add(f),
    removeEventListener: (t, f) => void listeners.get(t)?.delete(f),
  };
  const target: FullscreenTarget = {};
  const enter = (): Promise<void> => {
    el = {} as Element;
    fire(ev);
    return Promise.resolve();
  };
  const exit = (): Promise<void> => {
    el = null;
    fire(ev);
    return Promise.resolve();
  };
  if (kind === 'standard') {
    Object.defineProperty(doc, 'fullscreenElement', { get: () => el });
    doc.exitFullscreen = exit;
    target.requestFullscreen = enter;
  } else {
    Object.defineProperty(doc, 'webkitFullscreenElement', { get: () => el });
    doc.webkitExitFullscreen = exit;
    target.webkitRequestFullscreen = enter;
  }
  const locks: string[] = [];
  const fs = new FullscreenController(doc, target, { userActive: active, lockLandscape: () => (locks.push('landscape'), Promise.reject(new Error('not on desktop'))) });
  return { fs, locks };
}

describe('fullscreen (P2-075)', () => {
  it.each(['standard', 'webkit'] as const)('%s API: enter and leave, change events, landscape lock asked', async (kind) => {
    const { fs, locks } = fake(kind);
    const seen: boolean[] = [];
    fs.subscribe((on) => seen.push(on));
    expect(fs.supported).toBe(true);
    expect(await fs.toggle()).toBe(true);
    expect(fs.active).toBe(true);
    expect(locks).toEqual(['landscape']);
    expect(await fs.toggle()).toBe(true);
    expect(fs.active).toBe(false);
    expect(seen).toEqual([true, false]);
  });
  it('without a user gesture it does not call the API (no console error) and says why', async () => {
    const { fs } = fake('standard', () => false);
    expect(await fs.enter()).toBe(false);
    expect(fs.active).toBe(false);
    expect(fs.lastRefusal).toBe('gesture');
  });
  it('no API at all (iPhone Safari): unsupported, never throws', async () => {
    const fs = new FullscreenController({ addEventListener: () => undefined, removeEventListener: () => undefined }, {}, { userActive: () => true });
    expect(fs.supported).toBe(false);
    expect(await fs.enter()).toBe(false);
    expect(fs.lastRefusal).toBe('unsupported');
  });
});
