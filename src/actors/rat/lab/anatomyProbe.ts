import * as THREE from 'three';
import { RatAnimator, type RatMotion } from '../animator';
import { probePose } from '../clips/probe';
import { FOOT_GAITS, pairLag, type FootEvent, type GroundFn } from '../feet';
import type { RatState } from '../gait';
import { SlideMeter } from '../locomotion';
import { type RatVariantId } from '../params';
import { RatModel } from '../ratModel';
import { balanceHalf } from '../../../systems/balance';
import { GAIT_COURSE, labGround, lanePose, laneLead, onSlope, type LabSurface } from './gaitCourse';

/**
 * Anatomy probes for the gait (P2-054, P2-055; `debug.region('anatomy', {measure, ...})` in rat_lab, and the unit
 * tests). Each probe builds its own rat, drives it headless with fixed 60 Hz steps on the lab's analytic ground and
 * measures the posed bones and the skinned mesh: foot slide per planted step, diagonal pair timing, belly height, paws
 * under the ground and limbs in the torso (walk, sneak, gallop on flat, ramp and steps), the gallop's back flex, the
 * spine and tail in turns, the tail at a jump and against a lean, and the head look at. GAME.md "Rat anatomy" holds the
 * targets; numbers come back in meters and degrees.
 */

const DT = 1 / 60;
const DEG = 180 / Math.PI;
const r4 = (x: number): number => Math.round(x * 10000) / 10000;
const r1 = (x: number): number => Math.round(x * 10) / 10;

/** Default speeds per state (m/s): today's controller speeds; the probes also take the TECH.md targets (walk 1.1, sneak 0.45, run 2.6). */
export const PROBE_SPEED: Partial<Record<RatState, number>> = { walk: 0.9, sneak: 0.4, run: 1.8, carry: 0.8 };

interface Rig {
  model: RatModel;
  anim: RatAnimator;
  scene: THREE.Scene;
  ground: GroundFn;
  dispose(): void;
}

function makeRig(variant: RatVariantId = 'haru', ground: GroundFn = labGround()): Rig {
  const model = new RatModel(variant);
  const anim = new RatAnimator(model, 0.3);
  anim.setGround(ground);
  const scene = new THREE.Scene();
  scene.add(model.object);
  return { model, anim, scene, ground, dispose: () => model.dispose() };
}

function motionFor(state: RatState, speed: number, extra: Partial<RatMotion> = {}): RatMotion {
  return { speed, sneak: state === 'sneak', sprint: state === 'run', forced: state === 'idle' ? null : state, ...extra };
}

type MeshSets = { belly: number[]; paws: number[]; head: number[]; tail: number[] };
const setCache = new WeakMap<RatModel, MeshSets>();

/** Vertex index lists of the belly midline, the four paws, the snout and the tail (rest geometry), sampled every other vertex. */
function meshSets(m: RatModel): MeshSets {
  const hit = setCache.get(m);
  if (hit) return hit;
  const sets = buildSets(m);
  setCache.set(m, sets);
  return sets;
}

function buildSets(m: RatModel): MeshSets {
  const pos = m.mesh.geometry.getAttribute('position');
  const rest = (n: string): number => m.skeletonDef.bones.find((b) => b.name === n)?.head[2] ?? 0;
  const zT = rest('thighL');
  const zA = rest('upperArmL');
  const belly: number[] = [];
  const body = m.ranges['body'] ?? [0, 0];
  for (let i = body[0]; i < body[1]; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.abs(x) < 0.012 && y < 0.03 && z > zT + 0.012 && z < zA - 0.012) belly.push(i);
  }
  const paws: number[] = [];
  for (const part of ['pawFL', 'pawFR', 'footHL', 'footHR']) {
    const r = m.ranges[part];
    if (r) for (let i = r[0]; i < r[1]; i += 2) paws.push(i);
  }
  // The snout (fur ahead of the eyes) and the nose pad, every 2nd vertex.
  const head: number[] = [];
  for (let i = body[0]; i < body[1]; i += 2) if (pos.getZ(i) > SNOUT_FROM_Z) head.push(i);
  const nose = m.ranges['nose'];
  if (nose) for (let i = nose[0]; i < nose[1]; i += 2) head.push(i);
  // The tail tube, every 2nd vertex (P2-054 attempt 3: walking down the ramp it sank into the slope).
  const tail: number[] = [];
  const tr = m.ranges['tail'];
  if (tr) for (let i = tr[0]; i < tr[1]; i += 2) tail.push(i);
  return { belly, paws, head, tail };
}

/** Rest z (rig space, m) from which body fur counts as the snout for the head clearance. */
const SNOUT_FROM_Z = 0.1;

/** Lowest whisker point over the ground (m, along the ground normal; negative is through it). */
function whiskerClearance(m: RatModel, ground: GroundFn, v: THREE.Vector3): number {
  const w = m.bone('skull').getObjectByName('rat:whiskers') as THREE.LineSegments | undefined;
  if (!w) return Infinity;
  w.updateMatrixWorld(true);
  const pos = w.geometry.getAttribute('position');
  let lo = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(w.matrixWorld);
    const g = ground(v.x, v.z, v.y + 0.2);
    const d = g ? (v.y - g.y) * g.ny : v.y;
    if (d < lo) lo = d;
  }
  return lo;
}

/** The vertex of the last `clearance` call that came lowest (index into the mesh), for failure messages. */
let lowestVertex = -1;

/** Lowest clearance (m, along the ground normal) of the vertices over the ground. */
function clearance(m: RatModel, ids: number[], ground: GroundFn, v: THREE.Vector3): number {
  let lo = Infinity;
  lowestVertex = -1;
  for (const i of ids) {
    m.mesh.getVertexPosition(i, v);
    v.applyMatrix4(m.rig.matrixWorld);
    const g = ground(v.x, v.z, v.y + 0.2);
    const d = g ? (v.y - g.y) * g.ny : v.y;
    if (d < lo) {
      lo = d;
      lowestVertex = i;
    }
  }
  return lo;
}

/** Which named part a mesh vertex belongs to. */
function partOf(m: RatModel, i: number): string {
  for (const [k, r] of Object.entries(m.ranges)) if (i >= r[0] && i < r[1]) return k;
  return '?';
}

export interface FootSlideReport {
  measure: 'footSlide';
  variant: string;
  state: RatState;
  surface: LabSurface;
  speed: number;
  /** Planted steps counted on the surface, per foot (FL, FR, HL, HR) and in all. */
  steps: number[];
  total: number;
  /** Largest and mean drift of a planted foot per step (m), and the largest per foot. */
  maxSlide: number;
  meanSlide: number;
  perFoot: number[];
  /** Touch downs per foot over the cycles of the counted part (every landing, however short its stance). */
  downs: number[];
  /** Gait timing: largest lag between the touch downs of the diagonal pairs (cycle fractions), FL with HR and FR with HL. */
  pairLag: [number, number];
  /** Belly midline over the ground (m): highest and lowest over the run. */
  belly: { max: number; min: number };
  /** Lowest paw vertex over the ground (m, negative is under it) and deepest limb point in the torso (m). */
  pawMin: number;
  torsoDepth: number;
  /** Lowest snout or nose point and lowest whisker point over the ground (m, along its normal). */
  snoutMin: number;
  whiskerMin: number;
  /** Lowest tail tube point over the ground (m, along its normal; negative is into it): over the run, and walking down the ramp. */
  tailMin: number;
  tailMinDown: number;
  /** Seconds simulated. */
  seconds: number;
  /** Where the lowest paw, the deepest limb and the lowest belly were (for a failure message). */
  worst: { paw: string; torso: string; belly: string; slide: string; tail: string };
}

/**
 * Walks a rat along a lane (flat, ramp or steps) until every foot has `steps` planted steps on the counted part, and
 * measures how far each planted foot drifts while it is down.
 */
export function measureFootSlide(o: { variant?: RatVariantId; state?: RatState; surface?: LabSurface; steps?: number; speed?: number } = {}): FootSlideReport {
  const state = o.state ?? 'walk';
  const surface = o.surface ?? 'flat';
  const want = o.steps ?? 20;
  const speed = o.speed ?? PROBE_SPEED[state] ?? 0.9;
  const rig = makeRig(o.variant ?? 'haru');
  const { model: m, anim, ground } = rig;
  const meter = new SlideMeter();
  anim.loco.meter = meter;
  const sets = meshSets(m);
  const v = new THREE.Vector3();
  const lane = GAIT_COURSE.lanes[surface];
  const events: FootEvent[] = [];
  const counted = (x: number, z: number): boolean => (surface === 'ramp' ? onSlope(x, z) : z > lane.count[0] && z < lane.count[1]);
  let d = laneLead(surface) - 0.6 * m.params.scale;
  let bellyMax = -Infinity;
  let bellyMin = Infinity;
  let pawMin = Infinity;
  let torso = 0;
  let t = 0;
  let pawWorst = '';
  let torsoWorst = '';
  let bellyWorst = '';
  let bellyMinSeen = Infinity;
  let snoutMin = Infinity;
  let whiskerMin = Infinity;
  let tailMin = Infinity;
  let tailMinDown = Infinity;
  let tailWorst = '';
  const p = new THREE.Vector3();
  const tooLong = 120;
  const steps = (): number[] => [0, 1, 2, 3].map((f) => meter.steps.filter((s) => s.foot === f && counted(s.at.x, s.at.z)).length);
  let frame = 0;
  while (t < tooLong && Math.min(...steps()) < want) {
    d += speed * DT;
    lanePose(surface, d, ground, p);
    m.object.position.copy(p);
    m.object.rotation.set(0, 0, 0);
    m.object.updateMatrixWorld(true);
    anim.update(DT, motionFor(state, speed));
    t += DT;
    frame++;
    for (const e of anim.loco.planner.events) events.push(e);
    anim.loco.planner.events.length = 0;
    // Mesh checks on the counted part only, every other frame, once the gait has settled.
    if (frame % 2 === 0 && counted(p.x, p.z) && anim.loco.weight >= 0.999) {
      m.object.updateMatrixWorld(true);
      const b = clearance(m, sets.belly, ground, v);
      bellyMax = Math.max(bellyMax, b);
      bellyMin = Math.min(bellyMin, b);
      const pc = clearance(m, sets.paws, ground, v);
      if (pc < pawMin) {
        pawMin = pc;
        const part = partOf(m, lowestVertex);
        const foot = ['pawFL', 'pawFR', 'footHL', 'footHR'].indexOf(part);
        const f = anim.loco.planner.feet[foot];
        const rest = m.mesh.geometry.getAttribute('position');
        pawWorst = `${part} ${f ? (f.stance ? `planted, lift ${f.lift.toFixed(2)}` : `swing ${f.s.toFixed(2)}`) : ''} at z ${p.z.toFixed(3)}, rest vertex (${[rest.getX(lowestVertex), rest.getY(lowestVertex), rest.getZ(lowestVertex)].map((x) => x.toFixed(4)).join(', ')})`;
      }
      const pr = probePose(m);
      if (pr.torsoDepth > torso) {
        torso = pr.torsoDepth;
        torsoWorst = `${pr.worst} at z ${p.z.toFixed(3)}`;
      }
      snoutMin = Math.min(snoutMin, clearance(m, sets.head, ground, v));
      whiskerMin = Math.min(whiskerMin, whiskerClearance(m, ground, v));
      const tc = clearance(m, sets.tail, ground, v);
      if (tc < tailMin) {
        const rest = m.mesh.geometry.getAttribute('position');
        m.mesh.getVertexPosition(lowestVertex, v);
        v.applyMatrix4(m.rig.matrixWorld);
        tailWorst = `rest z ${rest.getZ(lowestVertex).toFixed(3)} at (${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)}), rat at z ${p.z.toFixed(3)}`;
      }
      tailMin = Math.min(tailMin, tc);
      if (surface === 'ramp' && p.z > GAIT_COURSE.ramp.z[2]) tailMinDown = Math.min(tailMinDown, tc);
      if (b < bellyMinSeen) {
        bellyMinSeen = b;
        bellyWorst = `at z ${p.z.toFixed(3)}`;
      }
    }
  }
  const all = meter.steps.filter((s) => counted(s.at.x, s.at.z));
  const per = [0, 1, 2, 3].map((f) => Math.max(0, ...all.filter((s) => s.foot === f).map((s) => s.drift)));
  const mean = all.length ? all.reduce((a, s) => a + s.drift, 0) / all.length : 0;
  const inside = (e: FootEvent): boolean => counted(e.pos.x, e.pos.z);
  const report: FootSlideReport = {
    measure: 'footSlide',
    variant: m.params.id,
    state,
    surface,
    speed,
    steps: steps(),
    total: all.length,
    maxSlide: r4(Math.max(0, ...per)),
    meanSlide: r4(mean),
    perFoot: per.map(r4),
    downs: (() => {
      // Over the same gait cycles for every foot (the cycles in which any foot touched down on the counted part, less one
      // at each end), so a front foot reaching the counted part first does not count more.
      const cs = events.filter((e) => e.kind === 'down' && inside(e)).map((e) => e.cycle);
      const c0 = Math.min(...cs) + 1;
      const c1 = Math.max(...cs) - 1;
      return [0, 1, 2, 3].map((f) => events.filter((e) => e.kind === 'down' && e.foot === f && e.cycle >= c0 && e.cycle < c1).length);
    })(),
    pairLag: [r4(pairLag(events, 0, 3, inside)), r4(pairLag(events, 1, 2, inside))],
    belly: { max: r4(bellyMax), min: r4(bellyMin) },
    pawMin: r4(pawMin),
    torsoDepth: r4(torso),
    snoutMin: r4(snoutMin),
    whiskerMin: r4(whiskerMin),
    tailMin: r4(tailMin),
    tailMinDown: r4(tailMinDown),
    seconds: r4(t),
    worst: { paw: pawWorst, torso: torsoWorst, belly: bellyWorst, tail: tailWorst, slide: (() => {
      const w = all.reduce((a, s) => (s.drift > (a?.drift ?? -1) ? s : a), all[0]);
      return w ? `${['FL', 'FR', 'HL', 'HR'][w.foot]} ${(w.drift * 1000).toFixed(1)} mm at z ${w.at.z.toFixed(3)} y ${w.at.y.toFixed(3)}` : '';
    })() },
  };
  rig.dispose();
  return report;
}

/** Sum of the spine bones' local pitch (x) and yaw (y), and each bone's yaw (rad). */
function spineAngles(m: RatModel, e = new THREE.Euler()): { pitch: number; yaw: number; yaws: number[] } {
  let pitch = 0;
  let yaw = 0;
  const yaws: number[] = [];
  for (const n of m.skeletonDef.spine) {
    e.setFromQuaternion(m.bone(n).quaternion, 'YXZ');
    pitch += e.x;
    yaw += e.y;
    yaws.push(e.y);
  }
  return { pitch, yaw, yaws };
}

/** Tail direction in the body's frame from its base to point `k`: side angle (+ left) and rise above level (rad). */
function tailAngles(m: RatModel, k = 5): { side: number; rise: number } {
  const a = m.tail.point(0);
  const b = m.tail.point(k);
  const yaw = m.object.rotation.y;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  // Body frame: left = (cos yaw, -sin yaw), back = -(sin yaw, cos yaw).
  const left = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const back = -(dx * Math.sin(yaw) + dz * Math.cos(yaw));
  return { side: Math.atan2(left, back), rise: Math.atan2(b.y - a.y, Math.hypot(dx, dz)) };
}

export interface TurnReport {
  measure: 'turn';
  state: RatState;
  speed: number;
  /** Turn rate (rad/s, + to the left) and the circle radius. */
  turn: number;
  radius: number;
  /** Mean summed spine yaw (deg, + into the turn), the smallest of the middle four bones (deg) and each bone (deg). */
  spineYaw: number;
  middleMin: number;
  bones: number[];
  /** Tail swing to the outside of the turn (deg, + outside): its base to two thirds along, against the body's back axis. */
  tailOut: number;
  /** Planted foot slide in the turn (m) and the deepest limb in the torso (m). */
  maxSlide: number;
  torsoDepth: number;
}

/** Circles a rat at `speed` with `turn` rad/s and measures the spine and the tail once the turn has settled. */
export function measureTurn(o: { variant?: RatVariantId; state?: RatState; turn?: number; speed?: number; seconds?: number } = {}): TurnReport {
  const state = o.state ?? 'run';
  const speed = o.speed ?? PROBE_SPEED[state] ?? 1.8;
  const turn = o.turn ?? 3;
  const radius = speed / Math.abs(turn);
  const rig = makeRig(o.variant ?? 'haru');
  const { model: m, anim } = rig;
  const meter = new SlideMeter();
  anim.loco.meter = meter;
  let a = 0;
  let yawSum = 0;
  let tail = 0;
  const bones = m.skeletonDef.spine.map(() => 0);
  let n = 0;
  let torso = 0;
  const settle = 1.5;
  const total = settle + (o.seconds ?? 1.5);
  const sgn = Math.sign(turn) || 1;
  for (let t = 0; t < total; t += DT) {
    a += (speed / radius) * DT;
    // Circle about (radius, 0) for a left turn (x left of a rat facing +z), (-radius, 0) for a right turn.
    const cx = sgn * radius;
    m.object.position.set(cx - sgn * radius * Math.cos(a), 0, radius * Math.sin(a));
    m.object.rotation.set(0, sgn * a, 0);
    m.object.updateMatrixWorld(true);
    if (t < settle) meter.clear();
    anim.update(DT, motionFor(state, speed, { turn }));
    if (t >= settle) {
      torso = Math.max(torso, probePose(m).torsoDepth);
      const s = spineAngles(m);
      yawSum += s.yaw;
      s.yaws.forEach((y, i) => (bones[i] = (bones[i] as number) + y));
      tail += tailAngles(m, 8).side;
      n++;
    }
  }
  const mean = bones.map((b) => b / Math.max(1, n));
  const nS = mean.length;
  const mid = mean.slice(Math.floor((nS - 4) / 2), Math.floor((nS - 4) / 2) + 4);
  const report: TurnReport = {
    measure: 'turn',
    state,
    speed,
    turn,
    radius: r4(radius),
    spineYaw: r1(((yawSum / Math.max(1, n)) * DEG) * sgn),
    middleMin: r1(Math.min(...mid.map((y) => y * sgn)) * DEG),
    bones: mean.map((y) => r1(y * DEG)),
    tailOut: r1(-(tail / Math.max(1, n)) * sgn * DEG),
    maxSlide: r4(Math.max(0, ...meter.steps.map((s) => s.drift))),
    torsoDepth: r4(torso),
  };
  rig.dispose();
  return report;
}

export interface GallopReport {
  measure: 'gallop';
  speed: number;
  /** Summed spine pitch over the stride (deg): most arched (+) and most extended (shown positive), and the range. */
  arched: number;
  extended: number;
  range: number;
  /** Planted foot slide per step (m), steps counted. */
  maxSlide: number;
  steps: number;
  /** Interpenetration over every sampled phase: deepest limb in the torso (m) and lowest paw over the floor (m). */
  torsoDepth: number;
  pawMin: number;
  phases: number;
  worst: { torso: string; paw: string };
}

/**
 * Gallops a rat straight on the flat lane and measures the back flex, foot slide and interpenetration over the stride.
 * `sub` animation steps per 60 Hz frame (default 3, P2-057 verifier note: a 60 Hz sample missed a paw 2.4 mm under the
 * floor at cycle 0.49), so the paw and torso checks see three times as many gait phases.
 */
export function measureGallop(o: { variant?: RatVariantId; speed?: number; seconds?: number; sub?: number } = {}): GallopReport {
  const speed = o.speed ?? PROBE_SPEED.run ?? 1.8;
  const rig = makeRig(o.variant ?? 'haru');
  const { model: m, anim, ground } = rig;
  const meter = new SlideMeter();
  anim.loco.meter = meter;
  const sets = meshSets(m);
  const v = new THREE.Vector3();
  let hi = -Infinity;
  let lo = Infinity;
  let torso = 0;
  let pawMin = Infinity;
  let phases = 0;
  let worstTorso = '';
  let worstPaw = '';
  const settle = 1;
  const total = settle + (o.seconds ?? 3);
  const sub = Math.max(1, Math.round(o.sub ?? 3));
  const h = DT / sub;
  let z = -1.5;
  for (let t = 0; t < total; t += h) {
    z += speed * h;
    m.object.position.set(0, 0, z);
    m.object.rotation.set(0, 0, 0);
    m.object.updateMatrixWorld(true);
    if (t < settle) meter.clear();
    anim.update(h, motionFor('run', speed));
    if (t >= settle) {
      const s = spineAngles(m);
      hi = Math.max(hi, s.pitch);
      lo = Math.min(lo, s.pitch);
      const pr = probePose(m);
      if (pr.torsoDepth > torso) {
        torso = pr.torsoDepth;
        worstTorso = `${pr.worst} at cycle ${((anim.phase / (Math.PI * 2)) % 1).toFixed(2)}`;
      }
      const pc = clearance(m, sets.paws, ground, v);
      if (pc < pawMin) {
        pawMin = pc;
        const part = partOf(m, lowestVertex);
        const f = anim.loco.planner.feet[['pawFL', 'pawFR', 'footHL', 'footHR'].indexOf(part)];
        const rest = m.mesh.geometry.getAttribute('position');
        worstPaw = `${part} ${f ? (f.stance ? `planted, lift ${f.lift.toFixed(2)}` : `swing ${f.s.toFixed(2)}`) : ''} at cycle ${((anim.phase / (Math.PI * 2)) % 1).toFixed(2)}, rest vertex (${[rest.getX(lowestVertex), rest.getY(lowestVertex), rest.getZ(lowestVertex)].map((x) => x.toFixed(4)).join(', ')})`;
      }
      phases++;
    }
  }
  const report: GallopReport = {
    measure: 'gallop',
    speed,
    arched: r1(hi * DEG),
    extended: r1(-lo * DEG),
    range: r1((hi - lo) * DEG),
    maxSlide: r4(Math.max(0, ...meter.steps.map((s) => s.drift))),
    steps: meter.steps.length,
    torsoDepth: r4(torso),
    pawMin: r4(pawMin),
    phases,
    worst: { torso: worstTorso, paw: worstPaw },
  };
  rig.dispose();
  return report;
}

export interface LookReport {
  measure: 'look';
  state: RatState;
  /** Asked turn (deg, from the body's heading and level) and what the head reached (deg, skull against the body). */
  want: { yaw: number; pitch: number };
  reached: { yaw: number; pitch: number };
  /** Where the head pointed before the target (its own pose, deg). */
  start: { yaw: number; pitch: number };
  /** Seconds to 90% of the reached turn (yaw, pitch). */
  t90: { yaw: number; pitch: number };
  /** How far the body's heading moved while the head turned (deg). */
  bodyTurn: number;
}

/** Puts a sound at `yaw` / `pitch` (deg) from the head and measures how far and how fast the head turns to it. */
export function measureLook(o: { variant?: RatVariantId; state?: RatState; yaw?: number; pitch?: number; dist?: number } = {}): LookReport {
  const state = o.state ?? 'idle';
  const speed = state === 'idle' ? 0 : (PROBE_SPEED[state] ?? 0.9);
  // Looking down, the rat stands at a ledge edge (the floor drops 0.5 m just past its front paws): on flat ground a head
  // pitched 40 degrees down would put the snout through the floor, which the snout clearance (P2-054 attempt 2) stops.
  const down = (o.pitch ?? 0) < 0;
  const edge = 0.07;
  const ledge: GroundFn = (_x, z, yRef) => {
    const y = z < edge ? 0 : -0.5;
    return y <= yRef + 1e-6 ? { y, nx: 0, ny: 1, nz: 0 } : null;
  };
  const rig = down && state === 'idle' ? makeRig(o.variant ?? 'haru', ledge) : makeRig(o.variant ?? 'haru');
  const { model: m, anim } = rig;
  const yawW = ((o.yaw ?? 75) * Math.PI) / 180;
  const pitchW = ((o.pitch ?? 0) * Math.PI) / 180;
  const dist = (o.dist ?? 0.8) * m.params.scale;
  const skull = m.bone('skull');
  const fwd = new THREE.Vector3();
  const head = (): { yaw: number; pitch: number } => {
    m.object.updateMatrixWorld(true);
    skull.getWorldDirection(fwd);
    return { yaw: Math.atan2(fwd.x, fwd.z) - m.object.rotation.y, pitch: Math.atan2(fwd.y, Math.hypot(fwd.x, fwd.z)) };
  };
  // Idle sways the head: the look is measured on a still head (the idle look around is the pose, not the look at).
  let z = 0;
  const step = (): void => {
    z += speed * DT;
    m.object.position.set(0, 0, z);
    m.object.updateMatrixWorld(true);
    anim.update(DT, motionFor(state, speed));
  };
  for (let i = 0; i < 60; i++) step();
  // The head's own pose (idle sway, gait nod) averaged over half a second is the start; the target is placed relative to
  // the BODY's heading and level, and the head is measured against the body too (75 deg means 75 deg off the body's course).
  const base = { yaw: 0, pitch: 0 };
  const N0 = 30;
  for (let i = 0; i < N0; i++) {
    step();
    const h = head();
    base.yaw += h.yaw / N0;
    base.pitch += h.pitch / N0;
  }
  const yaw0 = m.object.rotation.y;
  const trace: Array<{ t: number; yaw: number; pitch: number }> = [];
  for (let i = 0; i < 60; i++) {
    const sp = skull.getWorldPosition(new THREE.Vector3());
    const a = m.object.rotation.y + yawW;
    const pt = pitchW;
    anim.look.target = new THREE.Vector3(sp.x + Math.sin(a) * Math.cos(pt) * dist, sp.y + Math.sin(pt) * dist, sp.z + Math.cos(a) * Math.cos(pt) * dist);
    step();
    const h = head();
    trace.push({ t: (i + 1) * DT, yaw: h.yaw, pitch: h.pitch });
  }
  const last = trace.slice(-10);
  const fin = { yaw: last.reduce((s, x) => s + x.yaw, 0) / last.length, pitch: last.reduce((s, x) => s + x.pitch, 0) / last.length };
  // 90% of the way from where the head was (its own pose) to where it ends up.
  const t90 = (k: 'yaw' | 'pitch'): number => {
    const span = fin[k] - base[k];
    if (Math.abs(span) < 1e-3) return 0;
    const hit = trace.find((x) => (x[k] - base[k]) / span >= 0.9);
    return hit ? r4(hit.t) : -1;
  };
  const report: LookReport = {
    measure: 'look',
    state,
    want: { yaw: o.yaw ?? 75, pitch: o.pitch ?? 0 },
    reached: { yaw: r1(fin.yaw * DEG), pitch: r1(fin.pitch * DEG) },
    start: { yaw: r1(base.yaw * DEG), pitch: r1(base.pitch * DEG) },
    t90: { yaw: t90('yaw'), pitch: t90('pitch') },
    bodyTurn: r1((m.object.rotation.y - yaw0) * DEG),
  };
  rig.dispose();
  return report;
}

export interface TailReport {
  measure: 'tail';
  /** Tail rise at a jump apex (deg above level, from its base along the first five segments) and on the ground walking. */
  jumpRise: number;
  groundRise: number;
  /** Tail side angle (deg, + left) with the body leaning `lean` deg to the left, and with no lean. */
  lean: number;
  leanSide: number;
  straightSide: number;
  /** P2-061: the same lean balancing along the lab wire (feet closed in, the balance pose, the tail held out): tail side (deg, + left). */
  wireSide: number;
  /**
   * P2-061 attempt 2: galloping (sprint, 1.4 m/s) along the lab wire with the gait's life, the drawn tail's base to tip
   * pitch in the body frame (deg, + up): the largest |pitch| and the mean over the run (a pole was 50 to 80 degrees).
   */
  wireSprintPitchMax: number;
  wireSprintPitchMean: number;
}

/** The tail lifting at a jump apex and countering a lean. */
export function measureTail(o: { variant?: RatVariantId; lean?: number } = {}): TailReport {
  const leanDeg = o.lean ?? 5;
  const run = (motion: (t: number) => RatMotion, height: (t: number) => number, seconds: number, measure: (m: RatModel) => number, at: [number, number] = [0, 0]): number => {
    const rig = makeRig(o.variant ?? 'haru');
    const { model: m, anim } = rig;
    let z = at[1];
    let acc = 0;
    let n = 0;
    for (let t = 0; t < seconds; t += DT) {
      const mo = motion(t);
      z += mo.speed * DT;
      m.object.position.set(at[0], height(t), z);
      m.object.updateMatrixWorld(true);
      anim.update(DT, mo);
      if (t > seconds - 0.25) {
        acc += measure(m);
        n++;
      }
    }
    rig.dispose();
    return acc / Math.max(1, n);
  };
  const walk = (t: number): RatMotion => ({ speed: 0.9, ...(t < 0 ? {} : {}) });
  // A full jump: 1 s walking, then up for 0.3 s to the apex (0.5 m); measured over the last 0.25 s before the apex.
  const jumpRise = run(
    (t) => (t < 1 ? walk(t) : { speed: 0.9, airborne: true }),
    (t) => (t < 1 ? 0 : 0.5 * Math.sin(Math.min(1, (t - 1) / 0.3) * (Math.PI / 2))),
    1.3,
    (m) => tailAngles(m, 5).rise,
  );
  const groundRise = run(walk, () => 0, 1.3, (m) => tailAngles(m, 5).rise);
  const lean = (leanDeg * Math.PI) / 180;
  const leanSide = run(() => ({ speed: 0.8, lean }), () => 0, 2, (m) => tailAngles(m, 6).side);
  const straightSide = run(() => ({ speed: 0.8 }), () => 0, 2, (m) => tailAngles(m, 6).side);
  // P2-061: along the lab wire, balancing (the player's balance motion: feet closed in on the wire, the tail held out).
  const w = GAIT_COURSE.wire;
  const wireSide = run(() => ({ speed: 0.8, lean, balance: { on: 1, half: balanceHalf(w.radius, 1) } }), () => w.y + 2 * w.radius, 2, (m) => tailAngles(m, 6).side, [w.x, w.z0 + 0.2]);
  // P2-061 attempt 2: a sprint along the wire (one pass, 0.05 m from its start to 0.2 m short of its end; from 1 s in).
  let pMax = 0;
  let pSum = 0;
  let pN = 0;
  {
    const rig = makeRig(o.variant ?? 'haru');
    const { model: m, anim } = rig;
    const v = 1.4;
    let z = w.z0 + 0.05;
    for (let t = 0; z < w.z1 - 0.2; t += DT) {
      z += v * DT;
      m.object.position.set(w.x, w.y + 2 * w.radius, z);
      m.object.updateMatrixWorld(true);
      anim.update(DT, { speed: v, sprint: true, life: 1, lean, balance: { on: 1, half: balanceHalf(w.radius, 1) } });
      if (t >= 1) {
        const p = m.tailTipAngles().pitch;
        pMax = Math.max(pMax, Math.abs(p));
        pSum += p;
        pN++;
      }
    }
    rig.dispose();
  }
  return {
    measure: 'tail',
    jumpRise: r1(jumpRise * DEG),
    groundRise: r1(groundRise * DEG),
    lean: leanDeg,
    leanSide: r1(leanSide * DEG),
    straightSide: r1(straightSide * DEG),
    wireSide: r1(wireSide * DEG),
    wireSprintPitchMax: r1(pMax),
    wireSprintPitchMean: r1(pSum / Math.max(1, pN)),
  };
}

/** One still of a lab rat (the hero): state, gait cycle, which feet are down, limbs in the torso and the lowest paw over the ground. */
export function heroProbe(m: RatModel, anim: RatAnimator, ground: GroundFn): { state: RatState; cycle: number; feet: string; torsoDepth: number; pawMin: number; tailMin: number; worst: string } {
  m.object.updateMatrixWorld(true);
  const sets = meshSets(m);
  const pr = probePose(m);
  const pawMin = clearance(m, sets.paws, ground, new THREE.Vector3());
  const tailMin = clearance(m, sets.tail, ground, new THREE.Vector3());
  return {
    state: anim.state,
    cycle: r4((anim.phase / (Math.PI * 2)) % 1),
    feet: anim.loco.planner.feet.map((f) => (anim.loco.weight > 0 ? (f.stance ? 'S' : 's') : '-')).join(''),
    torsoDepth: r4(pr.torsoDepth),
    pawMin: r4(pawMin),
    tailMin: r4(tailMin),
    worst: pr.worst,
  };
}

export interface SpineMovesReport {
  measure: 'spine';
  /** Most flexed summed spine pitch over the pose before the clip (deg): the bunch at take off and on landing, the sniff arch. */
  bunchJump: number;
  bunchLand: number;
  sniffArch: number;
  /** Most extended (deg, shown positive) as the paws catch a ledge. */
  reachStretch: number;
  /** Lowest paw (m) while the grounded clips play (land_squash, sniff): paws stay planted on the floor. */
  pawMin: number;
}

/**
 * GAME.md "Spine in moves" (P2-057): the back bunches 20 degrees or more before a jump and on landing, arches when
 * sniffing and stretches when reaching. Plays each clip on a lab rat in the state it runs in (the air for the take off
 * bunch and the reach, standing for the landing squash and the sniff) and measures the summed spine pitch against the
 * pose just before it.
 */
export function measureSpineMoves(o: { variant?: RatVariantId } = {}): SpineMovesReport {
  const run = (clip: string, state: RatState, seconds: number, sign: 1 | -1): { delta: number; paw: number } => {
    const rig = makeRig(o.variant ?? 'haru');
    const { model: m, anim, ground } = rig;
    const sets = meshSets(m);
    const v = new THREE.Vector3();
    m.object.position.set(0, state === 'air' ? 0.3 : 0, 0);
    m.object.updateMatrixWorld(true);
    const motion = motionFor(state, 0, state === 'air' ? { airborne: true } : {});
    for (let t = 0; t < 0.6; t += DT) anim.update(DT, motion);
    const base = spineAngles(m).pitch;
    anim.clips.play(clip);
    let best = 0;
    let paw = Infinity;
    for (let t = 0; t < seconds; t += DT) {
      anim.update(DT, motion);
      m.object.updateMatrixWorld(true);
      best = Math.max(best, sign * (spineAngles(m).pitch - base));
      if (state !== 'air') paw = Math.min(paw, clearance(m, sets.paws, ground, v));
    }
    rig.dispose();
    return { delta: best, paw };
  };
  const bj = run('bunch', 'air', 0.25, 1);
  const bl = run('land_squash', 'idle', 0.25, 1);
  const sn = run('sniff', 'idle', 1.2, 1);
  const rs = run('reach', 'air', 0.3, -1);
  return { measure: 'spine', bunchJump: r1(bj.delta * DEG), bunchLand: r1(bl.delta * DEG), sniffArch: r1(sn.delta * DEG), reachStretch: r1(rs.delta * DEG), pawMin: r4(Math.min(bl.paw, sn.paw)) };
}

export type AnatomyMeasure = 'footSlide' | 'turn' | 'gallop' | 'look' | 'tail' | 'spine';

/** `debug.region('anatomy', {measure, ...})` dispatch. */
export function runAnatomyMeasure(a: Record<string, unknown>): unknown {
  const variant = typeof a.variant === 'string' ? (a.variant as RatVariantId) : undefined;
  const num = (k: string): number | undefined => (typeof a[k] === 'number' ? (a[k] as number) : undefined);
  const state = typeof a.state === 'string' ? (a.state as RatState) : undefined;
  const opt = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  switch (a.measure) {
    case 'footSlide':
      return measureFootSlide(opt({ variant, state, surface: typeof a.surface === 'string' ? (a.surface as LabSurface) : undefined, steps: num('steps'), speed: num('speed') }));
    case 'turn':
      return measureTurn(opt({ variant, state, turn: num('turn'), speed: num('speed') }));
    case 'gallop':
      return measureGallop(opt({ variant, speed: num('speed'), sub: num('sub') }));
    case 'spine':
      return measureSpineMoves(opt({ variant }));
    case 'look':
      return measureLook(opt({ variant, state, yaw: num('yaw'), pitch: num('pitch') }));
    case 'tail':
      return measureTail(opt({ variant, lean: num('lean') }));
    default:
      return { error: `unknown measure ${String(a.measure)}`, measures: ['footSlide', 'turn', 'gallop', 'look', 'tail', 'spine'], gaits: Object.keys(FOOT_GAITS) };
  }
}
