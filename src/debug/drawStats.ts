import * as THREE from 'three';

/**
 * Draw call breakdown for one rendered frame (P2-119, debug only: `region('drawStats')`). Wraps `onBeforeRender` and
 * `onBeforeShadow` of every drawable in the scene for the next frame, then restores them. Each draw is counted under its
 * pass (`main` for the live camera, `shadow`, or `other:<n>` for any other camera such as a planar reflection) and under
 * a label: the nearest named ancestor path plus the material type. Triangles are index (or position) count / 3 times the
 * instance count, like `renderer.info`.
 */
export interface DrawStatRow {
  pass: string;
  label: string;
  calls: number;
  triangles: number;
}

export interface DrawStats {
  passes: Record<string, { calls: number; triangles: number }>;
  rows: DrawStatRow[];
}

type Drawable = THREE.Mesh | THREE.Points | THREE.Line;

export function labelOf(o: THREE.Object3D, material: THREE.Material | null): string {
  const names: string[] = [];
  for (let p: THREE.Object3D | null = o; p && names.length < 3; p = p.parent) if (p.name) names.push(p.name);
  const mat = material ? `${material.type}${material.name ? `:${material.name}` : ''}` : '?';
  return `${names.reverse().join('/') || o.type} [${mat}]`;
}

function trianglesOf(geo: THREE.BufferGeometry, group: { count?: number } | null, obj: THREE.Object3D): number {
  const count = group && typeof group.count === 'number' ? group.count : geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0);
  const inst = (obj as THREE.InstancedMesh).isInstancedMesh ? (obj as THREE.InstancedMesh).count : 1;
  return Math.round((Math.min(count, geo.drawRange.count) / 3) * inst);
}

/** Resolves after `frames` render frames with the breakdown of the last one. Browser only. */
export function captureDrawStats(scene: THREE.Scene, mainCamera: THREE.Camera, frames = 2): Promise<DrawStats> {
  const rows = new Map<string, DrawStatRow>();
  const cams = new Map<THREE.Camera, string>();
  let recording = false;
  const passOf = (cam: THREE.Camera): string => {
    if (cam === mainCamera) return 'main';
    let k = cams.get(cam);
    if (!k) {
      k = `other:${cams.size}`;
      cams.set(cam, k);
    }
    return k;
  };
  const add = (pass: string, obj: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material | null, group: { count?: number } | null): void => {
    if (!recording) return;
    const label = labelOf(obj, mat);
    const key = `${pass}|${label}`;
    const row = rows.get(key) ?? { pass, label, calls: 0, triangles: 0 };
    row.calls++;
    row.triangles += trianglesOf(geo, group, obj);
    rows.set(key, row);
  };
  const restore: Array<() => void> = [];
  scene.traverse((o) => {
    const d = o as Drawable;
    if (!(d as THREE.Mesh).isMesh && !(d as THREE.Points).isPoints && !(d as THREE.Line).isLine) return;
    const ownRender = Object.prototype.hasOwnProperty.call(d, 'onBeforeRender');
    const ownShadow = Object.prototype.hasOwnProperty.call(d, 'onBeforeShadow');
    const prevRender = d.onBeforeRender;
    const prevShadow = d.onBeforeShadow;
    d.onBeforeRender = function (this: THREE.Object3D, r, s, cam, geo, mat, group) {
      add(passOf(cam), d, geo, mat, group);
      prevRender.call(this, r, s, cam, geo, mat, group);
    };
    d.onBeforeShadow = function (this: THREE.Object3D, r, obj, cam, shadowCam, geo, depthMat, group) {
      add('shadow', d, geo, depthMat, group);
      prevShadow.call(this, r, obj, cam, shadowCam, geo, depthMat, group);
    };
    restore.push(() => {
      if (ownRender) d.onBeforeRender = prevRender;
      else delete (d as { onBeforeRender?: unknown }).onBeforeRender;
      if (ownShadow) d.onBeforeShadow = prevShadow;
      else delete (d as { onBeforeShadow?: unknown }).onBeforeShadow;
    });
  });
  return new Promise((resolve) => {
    let left = frames;
    const tick = (): void => {
      left--;
      if (left === 1) {
        rows.clear();
        recording = true;
      }
      if (left > 0) {
        requestAnimationFrame(tick);
        return;
      }
      recording = false;
      for (const fn of restore) fn();
      const passes: DrawStats['passes'] = {};
      for (const r of rows.values()) {
        const p = (passes[r.pass] ??= { calls: 0, triangles: 0 });
        p.calls += r.calls;
        p.triangles += r.triangles;
      }
      resolve({ passes, rows: [...rows.values()].sort((a, b) => b.calls - a.calls || b.triangles - a.triangles) });
    };
    requestAnimationFrame(tick);
  });
}

/**
 * GPU cost ablation (P2B-003, debug only: `region('drawToggle', {match, visible})`): hides every drawable whose drawStats
 * label (`labelOf`, with its first material) matches the RegExp source `match`, or shows the ones hidden before when
 * `visible` is true. Pair with `debug.perf` to see what a group of draws costs on the GPU. Returns the labels changed.
 */
const toggledOff = new Set<THREE.Object3D>();
export function toggleDraws(scene: THREE.Scene, match: string, visible: boolean): string[] {
  const re = new RegExp(match);
  const out: string[] = [];
  if (visible) {
    for (const o of toggledOff) {
      const mat = Array.isArray((o as THREE.Mesh).material) ? ((o as THREE.Mesh).material as THREE.Material[])[0] ?? null : ((o as THREE.Mesh).material as THREE.Material | undefined) ?? null;
      const label = labelOf(o, mat);
      if (!re.test(label)) continue;
      o.visible = true;
      toggledOff.delete(o);
      out.push(label);
    }
    return out;
  }
  scene.traverse((o) => {
    const d = o as Drawable;
    if (!(d as THREE.Mesh).isMesh && !(d as THREE.Points).isPoints && !(d as THREE.Line).isLine) return;
    if (!o.visible) return;
    const m = (d as THREE.Mesh).material;
    const mat = Array.isArray(m) ? (m[0] ?? null) : (m ?? null);
    const label = labelOf(o, mat);
    if (!re.test(label)) return;
    o.visible = false;
    toggledOff.add(o);
    out.push(label);
  });
  return out;
}

/**
 * Debug only (P2B-003, `region('lightToggle', {match, visible})`): the scene's lights as `type:name intensity shadow`, and
 * with `match` hides (visible false) or shows the lights whose line matches. Changing the light count recompiles every
 * lit program: use it only to measure what a light costs, never in play.
 */
export function toggleLights(scene: THREE.Scene, match: string | null, visible: boolean): string[] {
  const re = match ? new RegExp(match) : null;
  const out: string[] = [];
  scene.traverse((o) => {
    const l = o as THREE.Light;
    if (!l.isLight) return;
    const line = `${l.type}:${l.name || l.parent?.name || '?'} ${l.intensity.toFixed(2)}${l.castShadow ? ' shadow' : ''}${l.visible ? '' : ' hidden'}`;
    if (re && re.test(line)) l.visible = visible;
    out.push(line);
  });
  return out;
}
