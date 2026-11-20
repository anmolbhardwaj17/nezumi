import * as THREE from 'three';

/**
 * Debug only: counts BufferGeometry objects that were created and not yet disposed, independent of what was drawn.
 * `renderer.info.memory.geometries` only counts geometry that has been rendered, so it wobbles by a few from frame to frame
 * (rain splashes, fade overlays, whatever is in view) and cannot back an exact leak check. This count can.
 *
 * It hooks the `uuid` assignment in the BufferGeometry constructor (a prototype accessor, so every subclass is seen) and
 * wraps `dispose`. Geometries created before `installGeometryRegistry()` runs are never counted, so the first import in
 * main.ts must be this module's install call. `setSuppressDispose(true)` is the negative control for the leak check: it
 * turns dispose into a no-op so a check that claims to detect leaks has to fail.
 */
let created = 0;
let disposed = 0;
let installed = false;
let suppress = false;
let captureStacks = false;
const liveSites = new Map<object, string>();
const tracked = new WeakSet<object>();
const gone = new WeakSet<object>();

export function installGeometryRegistry(): void {
  if (installed) return;
  installed = true;
  const proto = THREE.BufferGeometry.prototype as unknown as { dispose: () => void };
  Object.defineProperty(proto, 'uuid', {
    configurable: true,
    enumerable: false,
    get(): undefined {
      return undefined;
    },
    set(this: object, v: string) {
      Object.defineProperty(this, 'uuid', { value: v, writable: true, configurable: true, enumerable: true });
      if (!tracked.has(this)) {
        tracked.add(this);
        created++;
        if (captureStacks) liveSites.set(this, new Error().stack ?? '');
      }
    },
  });
  const orig = proto.dispose;
  proto.dispose = function (this: object): void {
    if (suppress) return;
    if (tracked.has(this) && !gone.has(this)) {
      gone.add(this);
      disposed++;
    }
    orig.call(this);
  };
}

/** Created and not disposed since install, or -1 when the registry is not installed. */
export function liveGeometryCount(): number {
  return installed ? created - disposed : -1;
}

export function setSuppressDispose(on: boolean): void {
  suppress = on;
}

export function setCaptureStacks(on: boolean): void {
  captureStacks = on;
}

/** Undisposed geometries grouped by constructor name and creation site (needs captureStacks before they are created); `deep` frames of the stack. */
export function liveGeometrySummary(deep = 1): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [g, stack] of liveSites) {
    if (gone.has(g)) continue;
    const frames = stack.split('\n').slice(2, 16).map((l) => l.trim().replace(/^at /, '').replace(/\(.*\/(assets|src)\//, '('));
    const first = Math.max(0, frames.findIndex((f) => !/^(new )?\w*Geometry\b/.test(f)));
    // P7-339: `deep` > 1 keeps that many frames from the creating site on (who called the builder), joined by ' < '.
    const site = frames.length ? frames.slice(first, first + Math.max(1, deep)).join(' < ') : '?';
    const key = `${g.constructor.name} @ ${site}`;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}
