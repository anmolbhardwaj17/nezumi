import type * as THREE from 'three';

/**
 * P7-346 debug probe (`region('programChurn', {on})`): which materials make three look their program up again (getProgram:
 * getParameters, the cache key string, its lookup) during play. A lookup that finds the program it had compiles nothing, but
 * done every frame it costs CPU and makes garbage (the cache key is a long joined string). three calls the material's
 * `customProgramCacheKey` once per lookup, so the probe wraps it on every material under the roots and counts the calls.
 * For each call it also keeps the renderer's stored state of the material (`renderer.properties`), so the field that keeps
 * changing between lookups (tone mapping, the lights' version, the env map, fog, ...) is named.
 */
export interface ChurnRow {
  material: string;
  users: string[];
  calls: number;
  /** State fields that differed between consecutive lookups, with how often. */
  changed: Record<string, number>;
  /** Who bumped `material.version` (needsUpdate), the first distinct call stacks. */
  bumps?: string[];
}

type Props = Record<string, unknown>;
const FIELDS = ['toneMapping', 'lightsStateVersion', 'outputColorSpace', 'envMap', 'fog', 'numClippingPlanes', 'instancing', 'skinning', 'vertexAlphas', 'vertexTangents', 'morphTargets', 'batching', '__version'] as const;

export function startProgramChurn(roots: THREE.Object3D[], props: (m: THREE.Material) => Props): () => { frames: number; rows: ChurnRow[] } {
  const wrapped = new Map<THREE.Material, { own: boolean; orig: () => string; calls: number; last: string | null; changed: Record<string, number>; users: Set<string>; fn: unknown; bumps: Set<string>; version: number }>();
  const snap = (m: THREE.Material): string => {
    const p = props(m);
    const out: unknown[] = [];
    for (const f of FIELDS) {
      const v = p[f];
      out.push(v && typeof v === 'object' ? ((v as { uuid?: string }).uuid ?? 'obj') : v);
    }
    out.push(m.version);
    return JSON.stringify(out);
  };
  const wrap = (m: THREE.Material, user: string): void => {
    const have = wrapped.get(m);
    if (have) {
      if (have.users.size < 4) have.users.add(user);
      return;
    }
    const own = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey');
    const orig = m.customProgramCacheKey;
    const rec = { own, orig, calls: 0, last: null as string | null, changed: {} as Record<string, number>, users: new Set([user]), fn: null as unknown, bumps: new Set<string>(), version: m.version };
    wrapped.set(m, rec);
    // Who bumps the version (needsUpdate): a few distinct stacks, then the accessor is left as it is until the stop.
    Object.defineProperty(m, 'version', {
      configurable: true,
      get: () => rec.version,
      set: (v: number) => {
        if (rec.bumps.size < 3) rec.bumps.add((new Error().stack ?? '').split('\n').slice(2, 7).map((l) => l.trim().replace(/^at /, '').replace(/https?:\/\/[^ )]*\//, '')).join(' < '));
        rec.version = v;
      },
    });
    m.customProgramCacheKey = rec.fn = function (this: THREE.Material): string {
      rec.calls++;
      const s = snap(m);
      if (rec.last !== null && s !== rec.last) {
        const a = JSON.parse(rec.last) as unknown[];
        const b = JSON.parse(s) as unknown[];
        [...FIELDS, 'material.version'].forEach((f, i) => {
          if (a[i] !== b[i]) rec.changed[f] = (rec.changed[f] ?? 0) + 1;
        });
      }
      rec.last = s;
      return orig.call(this);
    };
  };
  for (const root of roots) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      const chain: string[] = [];
      for (let q: THREE.Object3D | null = o; q && chain.length < 3; q = q.parent) chain.push(q.name || q.type);
      for (const m of mats) wrap(m, chain.join('<'));
    });
  }
  let frames = 0;
  let on = true;
  const count = (): void => {
    if (!on) return;
    frames++;
    requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
  return () => {
    on = false;
    for (const [m, rec] of wrapped) {
      delete (m as unknown as Record<string, unknown>)['version'];
      (m as unknown as { version: number }).version = rec.version;
      // A patch chained on top of the probe since (another onBeforeCompile owner) keeps the probe in its chain: leave it.
      if (m.customProgramCacheKey !== rec.fn) continue;
      if (rec.own) m.customProgramCacheKey = rec.orig;
      else delete (m as unknown as Record<string, unknown>)['customProgramCacheKey'];
    }
    const rows = [...wrapped.entries()]
      .filter(([, r]) => r.calls > 0)
      .sort((x, y) => y[1].calls - x[1].calls)
      .slice(0, 40)
      .map(([m, r]) => ({ material: `${m.type}${m.name ? `(${m.name})` : ''}`, users: [...r.users], calls: r.calls, changed: r.changed, ...(r.bumps.size ? { bumps: [...r.bumps] } : {}) }));
    return { frames, rows };
  };
}
