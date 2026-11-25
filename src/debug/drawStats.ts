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

/** Triangles one draw makes, clamped like the renderer (a group past the end of a swapped shadow index draws none: -1). */
function trianglesOf(geo: THREE.BufferGeometry, group: { start?: number; count?: number } | null, obj: THREE.Object3D): number {
  const total = geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0);
  const start = Math.max(geo.drawRange.start, group && typeof group.start === 'number' ? group.start : 0);
  const end = Math.min(total, geo.drawRange.start + geo.drawRange.count, group && typeof group.count === 'number' ? (group.start ?? 0) + group.count : Infinity);
  if (end < start) return -1;
  const inst = (obj as THREE.InstancedMesh).isInstancedMesh ? (obj as THREE.InstancedMesh).count : 1;
  return Math.round(((end - start) / 3) * inst);
}

/**
 * Resolves after `frames` render frames with the breakdown of the last one. Browser only. `root` (P7-391) counts only the
 * drawables under it (the player's rat and what it wears).
 */
export function captureDrawStats(scene: THREE.Scene, mainCamera: THREE.Camera, frames = 2, root: THREE.Object3D = scene): Promise<DrawStats> {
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
    const tris = trianglesOf(geo, group, obj);
    if (tris < 0) return; // the renderer skips this draw
    const label = labelOf(obj, mat);
    const key = `${pass}|${label}`;
    const row = rows.get(key) ?? { pass, label, calls: 0, triangles: 0 };
    row.calls++;
    row.triangles += tris;
    rows.set(key, row);
  };
  const restore: Array<() => void> = [];
  root.traverse((o) => {
    const d = o as Drawable;
    if (!(d as THREE.Mesh).isMesh && !(d as THREE.Points).isPoints && !(d as THREE.Line).isLine && !(d as unknown as THREE.Sprite).isSprite) return;
    const ownRender = Object.prototype.hasOwnProperty.call(d, 'onBeforeRender');
    const ownShadow = Object.prototype.hasOwnProperty.call(d, 'onBeforeShadow');
    const prevRender = d.onBeforeRender;
    const prevShadow = d.onBeforeShadow;
    d.onBeforeRender = function (this: THREE.Object3D, r, s, cam, geo, mat, group) {
      // Counted after the object's own hook: a far actor swaps in its coarser index there (P7-417).
      prevRender.call(this, r, s, cam, geo, mat, group);
      add(passOf(cam), d, geo, mat, group);
    };
    d.onBeforeShadow = function (this: THREE.Object3D, r, obj, cam, shadowCam, geo, depthMat, group) {
      // Counted after the object's own hook: a merged prop mesh swaps in its shadow index there (P7-323).
      prevShadow.call(this, r, obj, cam, shadowCam, geo, depthMat, group);
      add('shadow', d, geo, depthMat, group);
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
    // P7-324: the colour too (a flickering candle's intensity changes between calls; match a light by its colour).
    const line = `${l.type}:${l.name || l.parent?.name || '?'} ${l.intensity.toFixed(2)} #${l.color.getHexString()}${l.castShadow ? ' shadow' : ''}${l.visible ? '' : ' hidden'}`;
    if (re && re.test(line)) l.visible = visible;
    out.push(line);
  });
  return out;
}

/**
 * Debug only (P4-023, `region('nanPixels')`): renders the scene once into a float target from the live camera and returns
 * the pixels that are not finite (top left origin, drawing buffer pixels), with the label of the drawable under the first
 * few (a ray pick). One NaN pixel spreads through the bloom's mip chain into a hard edged black rectangle, so this is the
 * first thing to run on a black block (lightcheck `FAIL black block`).
 */
export function findNanPixels(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, max = 12): { size: [number, number]; count: number; pixels: Array<{ x: number; y: number; hit: string | null; at: [number, number, number] | null }> } {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const w = size.x;
  const h = size.y;
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType });
  const prev = renderer.getRenderTarget();
  const buf = new Float32Array(w * h * 4);
  try {
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
  } finally {
    renderer.setRenderTarget(prev);
    rt.dispose();
  }
  const ray = new THREE.Raycaster();
  const pixels: Array<{ x: number; y: number; hit: string | null; at: [number, number, number] | null }> = [];
  let count = 0;
  for (let i = 0; i < w * h; i++) {
    if (Number.isFinite(buf[i * 4] ?? 0) && Number.isFinite(buf[i * 4 + 1] ?? 0) && Number.isFinite(buf[i * 4 + 2] ?? 0)) continue;
    count++;
    if (pixels.length >= max) continue;
    const x = i % w;
    const y = h - 1 - Math.floor(i / w);
    ray.setFromCamera(new THREE.Vector2(((x + 0.5) / w) * 2 - 1, -(((y + 0.5) / h) * 2 - 1)), camera);
    const first = ray.intersectObject(scene, true).find((r) => r.object.visible && (r.object as THREE.Mesh).isMesh);
    const m = first ? (first.object as THREE.Mesh).material : null;
    pixels.push({ x, y, hit: first ? labelOf(first.object, Array.isArray(m) ? (m[0] ?? null) : (m ?? null)) : null, at: first ? [+first.point.x.toFixed(3), +first.point.y.toFixed(3), +first.point.z.toFixed(3)] : null });
  }
  return { size: [w, h], count, pixels };
}

/**
 * Debug only (P7-344, `region('pickAt', {points: [[x, y], ...]})`): every drawable a ray from the live camera through each
 * screen point (CSS pixels, top left origin) passes, nearest first, with its label, distance and whether it is visible
 * and transparent. Finds which object paints a band or blot in a shot (hide the candidates with `drawToggle`).
 */
export function pickAt(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, points: Array<[number, number]>, max = 8): Array<{ at: [number, number]; hits: Array<{ label: string; d: number; visible: boolean; transparent: boolean; side: number }> }> {
  const el = renderer.domElement;
  const w = el.clientWidth || 1;
  const h = el.clientHeight || 1;
  const ray = new THREE.Raycaster();
  ray.params.Line = { threshold: 0.002 };
  ray.params.Points = { threshold: 0.002 };
  return points.map(([x, y]) => {
    ray.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, -((y / h) * 2 - 1)), camera);
    const hits = ray.intersectObject(scene, true).filter((r) => (r.object as THREE.Mesh).isMesh).slice(0, max).map((r) => {
      const m = (r.object as THREE.Mesh).material;
      const mat = Array.isArray(m) ? (m[0] ?? null) : (m ?? null);
      let vis = true;
      for (let p: THREE.Object3D | null = r.object; p; p = p.parent) if (!p.visible) vis = false;
      return { label: labelOf(r.object, mat), d: +r.distance.toFixed(3), visible: vis, transparent: !!mat?.transparent, side: mat?.side ?? 0 };
    });
    return { at: [x, y] as [number, number], hits };
  });
}
