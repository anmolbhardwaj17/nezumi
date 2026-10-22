import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { RenderSystem } from '../../render/renderSystem';
import { whiteClip, type WhiteClip } from '../../debug/whiteClip';
import type { CatSystem } from './cat';
import type { CatGaitWant } from './catMover';
import { LEGS } from './catGait';
import type { CatWalker } from './catWalker';

/**
 * P4-008 debug commands for the moving cats (`debug.region(cmd, args)`), read only or staging for scenarios and stills
 * (never whitelisted for the autopilot):
 *   catNav                                  the cat nav: surfaces, links (kind, gap, rise), refused moves with reasons
 *   catPath {from, to}                      a path query (moves with gaps and rises, or why there is none)
 *   catWalker {id?}                         moving cats: position, mode, speed, gait, the last order's path, links flown
 *   catGo {id?, to, gait?}                  an order: go to `to` at walk, run or stalk (returns the path)
 *   catPlace {id?, at, yaw}                 put it there standing
 *   catStage {id?, at, yaw, to?, gait?, t}  frame sequence staging: from `at`, the order, `t` s of fixed steps, held
 *   catHold {id?, on}                       hold or release the pose
 *   catProbe {id?}                          the posed mesh (CPU skinned): each paw's lowest point over the surface under
 *                                           it, the lowest vertex of all, the bell's world centre
 *   catClip {id?, op: 'start' | 'read'}     white clip of the cat in the next frame (rendered with and without it)
 *   catSpawn {id, look, at, yaw, pace?}     a moving cat of a look (`shiro`, `kit_shiro`) for stills (P4-011 `pace`: its gait
 *                                           speed scale, the kitten's 0.5); catRemove {id}
 */
export interface CatDebugHost {
  render: RenderSystem;
  /** Patches a new cat's materials for the camera's see-through dither (as a mission's spawned cat). */
  patch(o: THREE.Object3D): void;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const v3 = (a: unknown): Vec3Tuple | null => (Array.isArray(a) && a.length === 3 ? [Number(a[0]), Number(a[1]), Number(a[2])] : null);

let clipJob: { id: string; result: (WhiteClip & { width: number; height: number }) | null; cancel: (() => void) | null } | null = null;

function grab(canvas: HTMLCanvasElement): { data: Uint8ClampedArray; w: number; h: number } | null {
  const w = canvas.width;
  const h = canvas.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(canvas, 0, 0);
  return { data: g.getImageData(0, 0, w, h).data, w, h };
}

/** The posed mesh's vertices on the CPU (skinned), in world space. */
function skinnedWorld(w: CatWalker): { pos: Float32Array; bones: Uint16Array; weights: Float32Array } {
  const mesh = w.model.mesh;
  w.object.updateMatrixWorld(true);
  mesh.skeleton.update();
  const g = mesh.geometry;
  const P = g.getAttribute('position');
  const out = new Float32Array(P.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    mesh.getVertexPosition(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  return { pos: out, bones: si.array as Uint16Array, weights: sw.array as Float32Array };
}

export function shiroDebug(cmd: string, a: Record<string, unknown>, cats: CatSystem, host: CatDebugHost): unknown {
  const nav = cats.nav;
  const walker = (): CatWalker | undefined => cats.walker(typeof a['id'] === 'string' ? a['id'] : undefined);
  if (cmd === 'catNav') return nav ? nav.describe() : null;
  if (cmd === 'catPath') {
    const from = v3(a['from']);
    const to = v3(a['to']);
    if (!nav || !from || !to) return null;
    const p = nav.path(from, to);
    return {
      found: p.found,
      cost: p.cost,
      ...(p.reason ? { reason: p.reason } : {}),
      ...(p.needs ? { needs: p.needs } : {}),
      moves: p.steps.map((s) => ({ via: s.via, surface: s.surface, to: s.pos.map(r3), ...(s.from ? { from: s.from.map(r3) } : {}), ...(s.gap !== undefined ? { gap: s.gap } : {}), ...(s.rise !== undefined ? { rise: s.rise } : {}), ...(s.link ? { link: s.link } : {}) })),
    };
  }
  if (cmd === 'catWalker') return cats.walkerInfo(typeof a['id'] === 'string' ? a['id'] : undefined);
  if (cmd === 'catSpawn') {
    const at = v3(a['at']);
    const look = a['look'];
    if (!at || typeof a['id'] !== 'string' || (look !== 'shiro' && look !== 'kit_shiro')) return null;
    const w = cats.spawnWalker({ id: a['id'], look, at, yaw: typeof a['yaw'] === 'number' ? a['yaw'] : 0 });
    if (w && typeof a['pace'] === 'number' && a['pace'] > 0) w.mover.pace = a['pace'];
    if (w) host.patch(w.object);
    return w ? w.info() : null;
  }
  if (cmd === 'catRemove') return typeof a['id'] === 'string' ? cats.removeWalker(a['id']) : false;
  const w = walker();
  if (!w) return cmd === 'catGo' || cmd === 'catPlace' || cmd === 'catStage' || cmd === 'catHold' || cmd === 'catProbe' || cmd === 'catClip' ? null : undefined;
  if (cmd === 'catGo') {
    const to = v3(a['to']);
    if (!to) return null;
    w.frozen = false;
    w.go(to, (a['gait'] as CatGaitWant | undefined) ?? 'walk');
    return w.info().path;
  }
  if (cmd === 'catPlace') {
    const at = v3(a['at']);
    if (!at) return null;
    w.frozen = false;
    w.place(at, typeof a['yaw'] === 'number' ? a['yaw'] : w.yaw);
    return w.info();
  }
  if (cmd === 'catStage') {
    const at = v3(a['at']);
    if (!at) return null;
    const look = a['look'] as { yaw: number; pitch: number } | undefined;
    w.look = look ?? null;
    w.stage(at, typeof a['yaw'] === 'number' ? a['yaw'] : 0, v3(a['to']), (a['gait'] as CatGaitWant | undefined) ?? 'walk', typeof a['t'] === 'number' ? a['t'] : 0);
    return w.info();
  }
  if (cmd === 'catHold') {
    w.frozen = a['on'] !== false;
    return { id: w.spec.id, frozen: w.frozen };
  }
  if (cmd === 'catProbe') {
    w.sync(1);
    const s = skinnedWorld(w);
    const info = w.info();
    const floor = info.pos[1];
    const legBones: Record<string, string[]> = { LF: ['wristL'], RF: ['wristR'], LH: ['hockL'], RH: ['hockR'] };
    const names = w.model.mesh.skeleton.bones.map((b) => b.name.replace(/^cat:/, ''));
    const paws: Record<string, { low: number; stance: boolean; toe: number[] }> = {};
    let lowest = Infinity;
    for (let i = 0; i < s.pos.length / 3; i++) lowest = Math.min(lowest, s.pos[i * 3 + 1] as number);
    for (const leg of LEGS) {
      const want = new Set((legBones[leg] as string[]).map((n) => names.indexOf(n)));
      let low = Infinity;
      for (let i = 0; i < s.pos.length / 3; i++) {
        let k = 0;
        for (let j = 0; j < 4; j++) if (want.has(s.bones[i * 4 + j] as number)) k += s.weights[i * 4 + j] as number;
        if (k > 0.5) low = Math.min(low, s.pos[i * 3 + 1] as number);
      }
      const toe = w.toeWorld(leg);
      paws[leg] = { low: r3(low - floor), stance: !!info.paws[leg]?.stance, toe: [r3(toe.x), r3(toe.y), r3(toe.z)] };
    }
    // The bell rides the neck bones: its world centre is the middle of its skinned brass and paper vertices.
    let bellWorld: number[] | null = null;
    const surf = w.model.shape.surf;
    let n = 0;
    const c = [0, 0, 0];
    for (let i = 0; i < surf.length; i++) {
      if ((surf[i] as number) < 1.5) continue;
      for (let k = 0; k < 3; k++) c[k] = (c[k] as number) + (s.pos[i * 3 + k] as number);
      n++;
    }
    if (n) bellWorld = c.map((x) => r3(x / n));
    return { id: w.spec.id, mode: info.mode, floor, lowest: r3(lowest - floor), paws, bell: bellWorld, stats: w.model.stats() };
  }
  if (cmd === 'catClip') {
    if (a['op'] === 'read') return clipJob && clipJob.id === w.spec.id ? (clipJob.result ?? { pending: true }) : null;
    clipJob?.cancel?.();
    const job: NonNullable<typeof clipJob> = { id: w.spec.id, result: null, cancel: null };
    clipJob = job;
    let first: ReturnType<typeof grab> = null;
    job.cancel = host.render.afterNextRender((canvas) => {
      first = grab(canvas);
      w.object.visible = false;
      job.cancel = host.render.afterNextRender((canvas2) => {
        const second = grab(canvas2);
        w.object.visible = true;
        job.cancel = null;
        if (first && second && first.w === second.w && first.h === second.h) job.result = { ...whiteClip(first.data, second.data), width: first.w, height: first.h };
      });
    });
    return { armed: true };
  }
  return undefined;
}
