import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { RenderSystem } from '../../render/renderSystem';
import { whiteClip, type WhiteClip } from '../../debug/whiteClip';
import type { CatSystem } from './cat';
import type { CatGaitWant } from './catMover';
import { LEGS } from './catGait';
import type { CatWalker } from './catWalker';
import type { AmbushSpot, ShiroMemory, ShiroState } from './shiroBrain';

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
 *   catBackdrop {id?, on, at, toCam}        a plain wall and floor behind a cat (side silhouette stills; `on` false removes it)
 *   catFurOff {id?, on}                     P6-077: hide the coat's locks (the fur's frame cost)
 *   catEyeMask {id?, on}                    P6-065: draw the eye opening magenta and the catch light green (the cat_match pixel assert)
 *   catProbe {id?}                          the posed mesh (CPU skinned): each paw's lowest point over the surface under
 *                                           it, the lowest vertex of all, the bell's world centre
 *   catClip {id?, op: 'start' | 'read'}     white clip of the cat in the next frame (rendered with and without it)
 *   catHeld {id?, at, yaw, hold, t?}        P4-054: a held pose still (`sit` or `curl`), driven t s (default 1), then held
 *   catSpawn {id, look, at, yaw, pace?, wet?}  a moving cat of a look (`shiro`, `kit_shiro`, `market`) for stills (P4-011 `pace`: its gait
 *                                           speed scale, the kitten's 0.5; P6-062 `wet`: the wet coat); catRemove {id}
 *   catAnatomy {look, pose? | gait?, phase?}  P6-062 the read only anatomy probe (`catAnatomyProbe.ts`, GAME.md "Cat anatomy"):
 *                                           every row of harness/verify/cat_anatomy_targets.json for a look, or one still's or gait
 *                                           frame's static measures; it poses its own model, never a cat in the scene, so the
 *                                           autopilot may read it (dispatched by `regionRuntime` even with no cats in the region)
 */
export { catAnatomyCommand } from './catAnatomyProbe';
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

let catBackdropGroup: THREE.Group | null = null;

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
    if (!at || typeof a['id'] !== 'string' || (look !== 'shiro' && look !== 'kit_shiro' && look !== 'market')) return null;
    const w = cats.spawnWalker({ id: a['id'], look, at, yaw: typeof a['yaw'] === 'number' ? a['yaw'] : 0, ...(a['wet'] === true && look === 'shiro' ? { wet: true } : {}) });
    if (w && typeof a['pace'] === 'number' && a['pace'] > 0) w.mover.pace = a['pace'];
    if (w) host.patch(w.object);
    return w ? w.info() : null;
  }
  if (cmd === 'catRemove') return typeof a['id'] === 'string' ? cats.removeWalker(a['id']) : false;
  const w = walker();
  if (!w) return cmd === 'catGo' || cmd === 'catPlace' || cmd === 'catStage' || cmd === 'catHold' || cmd === 'catEyeMask' || cmd === 'catBackdrop' || cmd === 'catFurOff' || cmd === 'catProbe' || cmd === 'catClip' || cmd === 'catHeld' ? null : undefined;
  if (cmd === 'catBackdrop') {
    // P6-077 round 3: a plain wall and floor (and a soft key from the camera side) behind a cat for true side silhouette stills.
    const parent = w.object.parent;
    if (!parent) return false;
    if (catBackdropGroup) {
      catBackdropGroup.parent?.remove(catBackdropGroup);
      catBackdropGroup = null;
    }
    if (a['on'] === false) return true;
    const at = a['at'] as [number, number, number];
    const toCam = a['toCam'] as [number, number];
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x9b978f, fog: false });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), mat);
    wall.position.set(at[0], 3, at[2]);
    wall.rotation.y = Math.atan2(toCam[0], toCam[1]);
    g.add(wall);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), mat);
    floor.position.set(at[0] + toCam[0] * 6, 0.003, at[2] + toCam[1] * 6);
    floor.rotation.x = -Math.PI / 2;
    g.add(floor);
    const key = new THREE.DirectionalLight(0xfff4e0, 1.6);
    key.position.set(at[0] + toCam[0] * 3, 3, at[2] + toCam[1] * 3);
    key.target.position.set(at[0], 0.2, at[2]);
    g.add(key, key.target);
    parent.add(g);
    catBackdropGroup = g;
    return true;
  }
  if (cmd === 'catFurOff') {
    w.model.setFurVisible(a['on'] !== true);
    return true;
  }
  if (cmd === 'catEyeMask') {
    w.model.setEyeMask(a['on'] === true);
    return true;
  }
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
  if (cmd === 'catHeld') {
    // P4-054: a held pose still (sit, curl) at `at` facing `yaw`: driven `t` s (default 1) of fixed steps, then held.
    const at = v3(a['at']);
    const hold = a['hold'] === 'curl' ? 'curl' : 'sit';
    if (!at) return null;
    w.frozen = false;
    w.place(at, typeof a['yaw'] === 'number' ? a['yaw'] : w.yaw);
    const t = typeof a['t'] === 'number' ? a['t'] : 1;
    for (let k = 0; k < Math.round(t * 60); k++) w.drive(at, w.yaw, 1 / 60, { hold });
    w.frozen = true;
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
    const hp = w.model.bonePos('head');
    const eyeL = w.model.bonePos('eyeL');
    const eyeR = w.model.bonePos('eyeR');
    return { id: w.spec.id, mode: info.mode, floor, lowest: r3(lowest - floor), paws, bell: bellWorld, head: [r3(hp.x), r3(hp.y), r3(hp.z)], eyes: [(eyeL.x + eyeR.x) / 2, (eyeL.y + eyeR.y) / 2, (eyeL.z + eyeR.z) / 2].map(r3), stats: w.model.stats() };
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

/**
 * P4-009 Shiro the hunter (`debug.region('shiro', args)`): read only with no `op` (every hunter's facts, the moving cat's
 * walker info, the learned hide spots); staging ops for scenarios and stills (never whitelisted for the autopilot):
 *   {op: 'hunt', id?, at?, yaw?, state?, known?}  the hunter brain on the moving cat (placed at `at`), started in `state`,
 *                                                  thinking Haru is at `known` (default where he is)
 *   {op: 'stop', id?}                              the brain off (a plain moving cat again)
 *   {op: 'plan', goal?, spots?, clear?}            a prediction plan outside a mission: `goal` an anchor or a point (default
 *                                                  the objective marker), `spots` [{id, at, yaw?, face?, exits: [anchor]}]
 *   {op: 'forget'}                                 clears the learned hide spots
 *   {op: 'pose', id?, pose, at, yaw, t?, to?}      stills: `stalk` (the stalk gait toward `to` for `t` s), `ambush` (the
 *                                                  crouch), `tell` (the crouch with the pounce tell); held
 *   {op: 'release', id?}                           lets a held pose go
 */
export interface ShiroDebugHost {
  anchor(name: string): Vec3Tuple | null;
  setPlan(plan: { goal: Vec3Tuple | null; spots: AmbushSpot[] } | null): void;
  objective(): Vec3Tuple | null;
  memory: ShiroMemory;
}

export function shiroHuntDebug(a: Record<string, unknown>, cats: CatSystem, host: ShiroDebugHost): unknown {
  const id = typeof a['id'] === 'string' ? a['id'] : 'shiro';
  const pt = (x: unknown): Vec3Tuple | null => (typeof x === 'string' ? host.anchor(x) : v3(x));
  const op = a['op'];
  const read = (): unknown => ({ hunters: cats.hunterInfo(), walkers: cats.walkerInfo(), memory: host.memory.snapshot() });
  if (op === undefined) return read();
  const w = cats.walker(id);
  if (op === 'hunt') {
    if (!w) return null;
    const at = pt(a['at']);
    if (at) w.place(at, typeof a['yaw'] === 'number' ? a['yaw'] : w.yaw);
    const h = cats.hunt(id, (a['state'] as ShiroState | undefined) ?? 'stalk', pt(a['known']) ?? undefined);
    return h ? h.info() : null;
  }
  if (op === 'stop') return cats.stopHunt(id);
  if (op === 'plan') {
    if (a['clear'] === true) {
      host.setPlan(null);
      return true;
    }
    const goal = a['goal'] === undefined ? host.objective() : pt(a['goal']);
    const spots: AmbushSpot[] = [];
    for (const s of (Array.isArray(a['spots']) ? a['spots'] : []) as Array<Record<string, unknown>>) {
      const at = pt(s['at']);
      if (!at || typeof s['id'] !== 'string') continue;
      const face = pt(s['face']);
      const yaw = typeof s['yaw'] === 'number' ? s['yaw'] : face ? Math.atan2(face[0] - at[0], face[2] - at[2]) : 0;
      const exits = ((s['exits'] as unknown[]) ?? []).map((e) => ({ id: String(e), pos: pt(e) })).filter((e): e is { id: string; pos: Vec3Tuple } => e.pos !== null);
      spots.push({ id: s['id'], at, yaw, exits });
    }
    host.setPlan({ goal, spots });
    return { goal, spots: spots.map((s) => ({ id: s.id, at: s.at.map(r3), yaw: r3(s.yaw), exits: s.exits.map((e) => ({ id: e.id, pos: e.pos.map(r3) })) })) };
  }
  if (op === 'forget') {
    host.memory.reset();
    return true;
  }
  if (op === 'pose') {
    if (!w) return null;
    const at = pt(a['at']);
    if (!at) return null;
    const yaw = typeof a['yaw'] === 'number' ? a['yaw'] : 0;
    const t = typeof a['t'] === 'number' ? a['t'] : 0.6;
    if (a['look'] && typeof a['look'] === 'object') w.look = a['look'] as { yaw: number; pitch: number };
    else w.look = null;
    w.flick = typeof a['flick'] === 'number' ? a['flick'] : 0;
    const pose = a['pose'];
    if (pose === 'stalk') {
      w.pupil = 0.6;
      w.eyeWide = 0;
      w.stage(at, yaw, pt(a['to']) ?? [at[0] + Math.sin(yaw) * 3, at[1], at[2] + Math.cos(yaw) * 3], 'stalk', t);
    } else if (pose === 'ambush' || pose === 'tell') {
      w.pupil = 0.45;
      w.eyeWide = pose === 'tell' ? 0.3 : 0.15;
      w.stageCrouch(at, yaw, pose === 'tell' ? 1 : 0, t);
    } else return null;
    return w.info();
  }
  if (op === 'release') {
    if (!w) return null;
    w.frozen = false;
    return true;
  }
  return null;
}

/**
 * P5-022 the hired market cat (`debug.region('marketCat', args)`): read only with no `op` (every market cat's facts and its
 * walker); staging ops for scenarios and stills (never whitelisted for the autopilot):
 *   {op: 'spawn', id?, post, postYaw?, face?, lurk?, lurkYaw?, lurkFace?}  a market cat guarding `post` (an anchor or a point)
 *                                             facing `postYaw` or the anchor or point `face`; with `lurk` it waits there
 *                                             until the ambush trigger
 *   {op: 'ambush', id?}                       the trigger (`cat:ambush` on the bus, `by: 'debug'`)
 *   {op: 'remove', id?}                       takes it out
 *   {op: 'pose', id?, pose, at, yaw, t?, scrap?}  stills: `eat` (the eating crouch over `scrap`, default 0.17 m ahead),
 *                                             `guard` (standing, its head on the watch point), held; {op: 'release'} lets go
 */
export interface MarketDebugHost {
  anchor(name: string): { pos: Vec3Tuple; yaw: number } | null;
  ambush(id: string | undefined): void;
  patch(o: THREE.Object3D): void;
}

export function marketCatDebug(a: Record<string, unknown>, cats: CatSystem, host: MarketDebugHost): unknown {
  const id = typeof a['id'] === 'string' ? a['id'] : 'market_cat';
  const pt = (x: unknown): Vec3Tuple | null => (typeof x === 'string' ? (host.anchor(x)?.pos ?? null) : v3(x));
  const yawOf = (x: unknown, at: Vec3Tuple, face: unknown, yaw: unknown): number => {
    if (typeof yaw === 'number') return yaw;
    const f = pt(face);
    if (f) return Math.atan2(f[0] - at[0], f[2] - at[2]);
    return typeof x === 'string' ? (host.anchor(x)?.yaw ?? 0) : 0;
  };
  const op = a['op'];
  if (op === undefined) return { cats: cats.marketInfo(), walkers: cats.walkerInfo().filter((w) => w.look === 'market') };
  if (op === 'spawn') {
    const post = pt(a['post']);
    if (!post) return null;
    const lurk = pt(a['lurk']);
    const m = cats.spawnMarket({
      id,
      post: { at: post, yaw: yawOf(a['post'], post, a['face'], a['postYaw']) },
      lurk: lurk ? { at: lurk, yaw: yawOf(a['lurk'], lurk, a['lurkFace'], a['lurkYaw']) } : null,
    });
    if (m) host.patch(m.walker.object);
    return m ? m.info() : null;
  }
  if (op === 'ambush') {
    host.ambush(typeof a['id'] === 'string' ? a['id'] : undefined);
    return cats.marketInfo();
  }
  if (op === 'remove') return cats.removeWalker(id);
  const m = cats.market(id);
  if (!m) return null;
  const w = m.walker;
  if (op === 'pose') {
    const at = pt(a['at']);
    if (!at) return null;
    const yaw = typeof a['yaw'] === 'number' ? a['yaw'] : 0;
    const t = typeof a['t'] === 'number' ? a['t'] : 0.6;
    if (a['pose'] === 'eat') {
      w.pupil = 0.8;
      w.eyeWide = 0;
      w.look = { yaw: 0, pitch: typeof a['pitch'] === 'number' ? a['pitch'] : 0.55 };
      w.stageCrouch(at, yaw, 0, t);
    } else if (a['pose'] === 'guard') {
      w.pupil = 1;
      w.eyeWide = 0;
      w.look = null;
      w.stage(at, yaw, null, 'walk', t);
    } else return null;
    return m.info();
  }
  if (op === 'release') {
    w.frozen = false;
    return true;
  }
  return null;
}
