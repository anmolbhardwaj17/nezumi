import { buildKujoCageMesh } from '../world/raid/kujoCage';
import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import type { GuardAct } from '../actors/ai/guard';
import type { ActorSpawn } from '../actors/ai/spawn';
import { COSMETIC_MAKERS, RAT_VARIANTS, RatAnimator, RatModel, VARIANT_OUTFITS, isFacePreset, type Cosmetic, type CosmeticId, type RatVariantId, type SocketName } from '../actors/rat';
import { notebookPageMount } from '../actors/human/items';
import { HUMAN_VARIANTS, type HumanVariantId } from '../actors/human/params';
import { buildHumanArrays } from '../actors/human/outfits';
import { createCapsuleKit, type CapsuleKit } from '../missions/m04/capsule';
import { PupActor } from '../actors/pup/pup';
import { RatFace } from '../actors/rat/face/faceRig';
import { SOCKET_NAMES } from '../actors/rat/ratModel';
import { PUP_LOOKS } from '../actors/pup/pupEscort';
import type { RatParams } from '../actors/rat';
import { resolveRatParams } from '../actors/rat/params';
import { hasRatShape } from '../actors/rat/ratShape';
import { ratShapeAhead } from '../actors/rat/ratShapeAhead';
import type { ActorAction, CastDress, HoldDef, HumanActDef } from './cutscene';

/**
 * The cast of a cutscene (P2-121, P2-035): clan rats posed at anchors or points (the shared rat model and animator, as the
 * den hub's `ClanMember`), small props (the sakazuki thimble, the sake cap, the tea tin lid with the gold chain, Ginko's
 * map, the chewed capsule) and staged humans (spawned through the region's guard system and held in a `GuardAct`, as M09's
 * Mori). Everything here lives only while its cutscene plays in its region: a region load or the cutscene's end clears it.
 */
export interface CastWorld {
  addObject(o: THREE.Object3D): () => void;
  /** Spawns a guard (staged at once with an act, so his brain never runs); returns the remover. */
  spawnHuman(spec: ActorSpawn): () => void;
  actHuman(id: string, act: GuardAct | null): boolean;
  /** P7-225: draws the scene once now, so a staged human's programs are made under the cut's black, not in his first frame. */
  warm?(): void;
  /** P7-399: makes these objects' programs (the full warm up only when a light changed since the last one). */
  warmObjects?(objects: readonly THREE.Object3D[]): void;
  /** P3-032: hides the region's object of this name (`CutsceneDef.hide`); returns what shows it again, null when none. */
  hideObject?(name: string): (() => void) | null;
}

/** A rat variant's outfit for the cast: the variant's own (Miso's apron, Denki's LED bead) plus Tetsu's haori and Ginko's earring. */
const OUTFITS: Partial<Record<RatVariantId, ReadonlyArray<readonly [SocketName, CosmeticId]>>> = {
  ...VARIANT_OUTFITS,
  tetsu: [['body', 'haori']],
  // P7-169: the elder Tetsu of CH5_end still wears it until he hands it over.
  tetsu_elder: [['body', 'haori']],
  ginko: [['earL', 'earring']],
  // P7-216: Ginko as the oyabun (CH5_end): the same earring.
  ginko_oyabun: [['earL', 'earring']],
};

/**
 * P7-169: a cosmetic on its way from one cast rat to another (`pass`): the giver's own piece (no new mesh, no new program)
 * flies from his socket's world pose to hers in an arc and is put on her socket as it lands.
 */
interface Flight {
  from: string;
  to: string;
  slot: SocketName;
  /** What she wears on landing: the piece itself (`own`), or her own cut of it made then (`id`). */
  id: CosmeticId | null;
  own: CosmeticId;
  cosmetic: Cosmetic;
  holder: THREE.Group;
  remove: () => void;
  t: number;
  dur: number;
  p0: THREE.Vector3;
  q0: THREE.Quaternion;
  s0: THREE.Vector3;
  b0: number;
  /** P7-216: the turn the cloth makes in its own frame at the middle of the flight (`rot`), eased in and out. */
  turn: THREE.Quaternion;
  /** P7-216: the cloth sheets that unroll in the air (body slot), and the small parts hidden there (the ties). */
  sheets: Sheet[];
  small: THREE.Object3D[];
}
/** P7-169: how high the passed cloth lifts over the straight line between the two backs (m), at the middle of its flight. */
const PASS_LIFT = 0.065;
/** P7-216: when the cloth opens (`air`): from `open` of the flight over `ease`, and closed again by `close`. */
const PASS_AIR = { open: 0.16, close: 0.84, ease: 0.24 } as const;
/**
 * P7-216: a body cloth opens out in the air (`pass`), so it reads as a cloth carried between the two rats, not a rigid shell
 * shaped round an invisible back: at the middle of the flight its arc round the torso axis unrolls to `bend` of its curve
 * (the same width of cloth, a gentle droop at the sides), and a slow ripple (`wave` m high, `freq` rad per m along it, `speed`
 * rad/s) runs down its length. Its ties hide in the air. It lands rolled back exactly as cut.
 */
const PASS_UNROLL = { bend: 0.3, wave: 0.004, freq: 70, speed: 9 } as const;

/** P7-216: a cloth sheet's own rest shape while it flies (`PASS_UNROLL`). */
interface Sheet {
  geo: THREE.BufferGeometry;
  pos: Float32Array;
  nor: Float32Array | null;
}

/** The rat variant a cast name draws (`tetsu`, `ginko`, `miso`, `denki`, `kobu` ...), or null for an unknown name. */
export function castLook(who: string): RatVariantId | null {
  const k = who.toLowerCase();
  if (k in RAT_VARIANTS && k !== 'haru') return k as RatVariantId;
  // P5-024: the Dobu-kai's envoy and grunts (`dobu_envoy`, `grunt1`...) draw the Dobu-kai look; the name stays the speaker.
  return /^dobu_[a-z0-9_]+$|^grunt[0-9]$/.test(k) ? 'dobu' : null;
}

/**
 * P3-032: a cast pup (`pup1` to `pup4`): the look of that group escort pup (`PUP_LOOKS`, M16's four), drawn asleep curled up
 * as the den's sleepers (`PupActor` with no bus: nothing wakes it). Null for any other name.
 */
export function castPupLook(who: string): Partial<RatParams> | null {
  const m = /^pup([1-9])$/.exec(who.toLowerCase());
  if (!m) return null;
  return PUP_LOOKS[(Number(m[1]) - 1) % PUP_LOOKS.length] ?? null;
}

/** P2-181: what a cast rat holds in its front paws, and the stream it pours (see `HoldDef`). */
interface Held {
  object: THREE.Object3D;
  offset: THREE.Vector3;
  rot: Vec3Tuple;
  pour: { object: THREE.Object3D; to: THREE.Vector3 } | null;
}

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3();
/** The way an object faces on the floor (yaw 0 is +z), read from its quaternion (its euler may read (PI, y, PI)). */
const facing = (o: THREE.Object3D): number => {
  const f = FWD.set(0, 0, 1).applyQuaternion(o.quaternion);
  return Math.atan2(f.x, f.z);
};
/** The `sake_stream` geometry's length (m, along +y from its origin). */
const STREAM_LEN = 0.04;
/** P6-026: a cast rat's `walk` (m/s, rad/s): on the spot it turns first, and it sets off as it comes round. */
const CAST_WALK = { walk: 0.5, sneak: 0.26, sprint: 1.1, turn: 6, arrive: 0.02 } as const;
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const smoothstep01 = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

/**
 * P7-216: a cloth sheet cut round the torso axis (socket frame: x = sin a * r, y = cos a * r) unrolled by `air` (0 as cut, 1
 * open: its arc bent to PASS_UNROLL.bend of its curve, the same arc length, the top line kept) with a ripple at time `t`.
 */
function unrollSheet(sh: Sheet, air: number, t: number): void {
  const p = sh.geo.getAttribute('position') as THREE.BufferAttribute;
  const arr = p.array as Float32Array;
  const k = 1 - (1 - PASS_UNROLL.bend) * air;
  const wave = PASS_UNROLL.wave * air;
  for (let i = 0; i < arr.length; i += 3) {
    const x = sh.pos[i] as number;
    const y = sh.pos[i + 1] as number;
    const z = sh.pos[i + 2] as number;
    const r = Math.hypot(x, y);
    const a = Math.atan2(x, y);
    const R = r / k;
    arr[i] = Math.sin(a * k) * R;
    arr[i + 1] = Math.cos(a * k) * R - (R - r) + wave * Math.sin(z * PASS_UNROLL.freq - t * PASS_UNROLL.speed) * Math.min(1, Math.abs(a) + 0.4);
    arr[i + 2] = z;
  }
  p.needsUpdate = true;
  sh.geo.computeVertexNormals();
}

/** P7-216: a landed (or cleared) flight's cloth back exactly as cut: its sheets rolled back, its ties shown. */
function restoreFlight(f: Flight): void {
  for (const sh of f.sheets) {
    (sh.geo.getAttribute('position') as THREE.BufferAttribute).copyArray(sh.pos).needsUpdate = true;
    const n = sh.geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (n && sh.nor) n.copyArray(sh.nor).needsUpdate = true;
  }
  for (const m of f.small) m.visible = true;
}

class CastRat {
  readonly model: RatModel;
  readonly anim: RatAnimator;
  readonly object: THREE.Object3D;
  state: 'idle' | 'sneak' = 'idle';
  rear = false;
  /** P2-181: sat up on the haunches, forepaws out (the `sit_up` clip; pose state `sit`). */
  sit = false;
  private sitOn = false;
  /** P7-216: bowed (the `bow` clip, held; pose state `bow`). */
  bow = false;
  private bowOn = false;
  cower = 0;
  held: Held | null = null;
  /** P7-216: cosmetics made ahead on this rat for a later `equip` (`prepare`), by `slot:id`. */
  private readonly spares = new Map<string, Cosmetic>();
  /** P6-040: cosmetics put on or taken off by `equip` (slot to id, null off), for `describe`. */
  readonly worn = new Map<string, string | null>();
  private readonly lookAt = new THREE.Vector3();
  private looking = false;
  /** P6-026: where a `walk` is going, and how fast. */
  private goal: { x: number; z: number; speed: number } | null = null;
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpE = new THREE.Euler();

  constructor(readonly who: string, readonly lookId: RatVariantId, seed: number, ready?: (slot: SocketName, id: CosmeticId) => Cosmetic | null) {
    const look = lookId;
    this.model = new RatModel(look);
    // P7-399: an outfit piece made ahead (`CutsceneCast.ahead`) is only put on (Tetsu's haori is about 90 ms to make).
    for (const [slot, c] of OUTFITS[look] ?? []) this.model.setCosmetic(slot, ready?.(slot, c) ?? COSMETIC_MAKERS[c]());
    this.anim = new RatAnimator(this.model, seed);
    this.object = this.model.object;
    this.object.name = `cast_${who}`;
    // Small actors in candle light: no shadow casting (as the hub's clan and the pups).
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
  }

  place(pos: Vec3Tuple, yaw: number): void {
    this.object.position.set(...pos);
    // The whole euler (P2-181): once three re-derives it from the quaternion a half turn reads (PI, ~0, PI), and setting
    // only y on that turned a re-placed Tetsu round to face away from Haru.
    this.object.rotation.set(0, yaw, 0);
    this.object.updateMatrixWorld(true);
    this.anim.snap();
    this.goal = null;
    this.sitOn = false;
    // Settle the idle pose (feet planted, tail down) before the first frame is drawn.
    for (let i = 0; i < 40; i++) this.step(1 / 60);
  }

  /** P6-026: walks to a floor point on the shared gait, turning on the way. Its head stops looking. */
  walkTo(pos: Vec3Tuple, mode: 'walk' | 'sneak' | 'sprint'): void {
    this.look(null);
    this.goal = { x: pos[0], z: pos[2], speed: CAST_WALK[mode] };
  }

  /** One step of a `walk`: the ground speed, and the turn rate for the gait. */
  private stepWalk(dt: number): { speed: number; turn: number } {
    const g = this.goal;
    if (!g) return { speed: 0, turn: 0 };
    const o = this.object;
    const dx = g.x - o.position.x;
    const dz = g.z - o.position.z;
    const left = Math.hypot(dx, dz);
    if (left < CAST_WALK.arrive) {
      this.goal = null;
      return { speed: 0, turn: 0 };
    }
    const yaw = facing(o);
    const off = wrapAngle(Math.atan2(dx, dz) - yaw);
    const turn = Math.max(-CAST_WALK.turn * dt, Math.min(CAST_WALK.turn * dt, off));
    const now = yaw + turn;
    o.rotation.set(0, now, 0);
    const speed = g.speed * Math.max(0, Math.cos(off));
    const stride = Math.min(left, speed * dt);
    o.position.x += Math.sin(now) * stride;
    o.position.z += Math.cos(now) * stride;
    return { speed, turn: dt > 0 ? turn / dt : 0 };
  }

  /** P6-026: the drawn body, world points (the last render's bones), for framing checks. */
  body(): { head: number[]; back: number[]; hips: number[]; tail: number[][] } {
    const at = (name: 'skull' | 'spine2' | 'hips'): number[] => this.model.bone(name).getWorldPosition(new THREE.Vector3()).toArray().map((n) => Number(n.toFixed(4)));
    const tail: number[][] = [];
    for (let i = 0; i < this.model.tail.n; i++) {
      const q = this.model.tail.point(i);
      tail.push([Number(q.x.toFixed(4)), Number(q.y.toFixed(4)), Number(q.z.toFixed(4))]);
    }
    return { head: at('skull'), back: at('spine2'), hips: at('hips'), tail };
  }

  /** P7-254 probe: the skull's direction against the rat's facing (deg: yaw, pitch + up) and the idle beat on now. */
  headAngles(): { yaw: number; pitch: number; beat: string | null; shotW: number } {
    const d = this.model.bone('skull').getWorldDirection(new THREE.Vector3());
    let yaw = Math.atan2(d.x, d.z) - facing(this.object);
    yaw -= Math.PI * 2 * Math.round(yaw / (Math.PI * 2));
    const deg = (r: number): number => Math.round((r * 1800) / Math.PI) / 10;
    return { yaw: deg(yaw), pitch: deg(Math.asin(Math.max(-1, Math.min(1, d.y)))), beat: this.anim.lifeBeat, shotW: Math.round(this.anim.shotW * 100) / 100 };
  }

  look(p: Vec3Tuple | null): void {
    if (p) {
      this.lookAt.set(...p);
      this.anim.look.target = this.lookAt;
      this.looking = true;
    } else if (this.looking) {
      this.anim.look.target = null;
      this.looking = false;
    }
  }

  step(dt: number): void {
    if (this.sit !== this.sitOn) {
      if (this.sit) this.anim.clips.play('sit_up');
      else this.anim.clips.stop('sit_up');
      this.sitOn = this.sit;
    }
    if (this.bow !== this.bowOn) {
      if (this.bow) this.anim.clips.play('bow');
      else this.anim.clips.stop('bow');
      this.bowOn = this.bow;
    }
    const w = this.stepWalk(dt);
    // P7-254: the shot owns a cast rat's head (`shot`): the idle's head settle and beats stay out, the breath stays.
    if (w.speed > 0) this.anim.update(dt, { speed: w.speed, turn: w.turn, forced: this.state === 'sneak' ? 'sneak' : 'walk', shot: true });
    else this.anim.update(dt, { speed: 0, forced: this.state, rear: this.rear, shot: true, ...(this.cower > 0 ? { cower: this.cower } : {}) });
    this.updateHeld();
  }

  /** Puts the held prop between the front paws (posed this step) and spans its pour from the rim's low point down. */
  updateHeld(): void {
    const h = this.held;
    if (!h) return;
    this.object.updateMatrixWorld(true);
    const a = this.model.bone('pawL').getWorldPosition(this.tmpA);
    const b = this.model.bone('pawR').getWorldPosition(this.tmpB);
    a.add(b).multiplyScalar(0.5).add(b.copy(h.offset).applyQuaternion(this.object.quaternion));
    const o = h.object;
    o.position.copy(a);
    o.rotation.copy(this.tmpE.set(h.rot[0], this.object.rotation.y + h.rot[1], h.rot[2], 'YXZ'));
    o.updateMatrixWorld(true);
    if (!h.pour) return;
    const lip = rimLow(o, this.tmpA);
    const s = h.pour.object;
    const d = this.tmpB.copy(lip).sub(h.pour.to);
    const len = d.length();
    s.position.copy(h.pour.to);
    s.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / Math.max(1e-6, len)));
    s.scale.set(1, Math.max(1e-3, len) / STREAM_LEN, 1);
    s.updateMatrixWorld(true);
  }

  /** P7-216: builds `id` onto this rat now, hidden, for a later `equip` (`takeSpare`). */
  prepare(slot: SocketName, id: CosmeticId): void {
    const k = `${slot}:${id}`;
    if (this.spares.has(k)) return;
    const c = COSMETIC_MAKERS[id]();
    this.model.prepareCosmetic(slot, c);
    c.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    this.spares.set(k, c);
  }

  /** P7-216: the piece `prepare` made for this slot and id, once (null when none). */
  takeSpare(slot: SocketName, id: CosmeticId): Cosmetic | null {
    const k = `${slot}:${id}`;
    const c = this.spares.get(k) ?? null;
    this.spares.delete(k);
    return c;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.spares.clear();
    this.model.dispose();
  }
}

/**
 * P3-032: a sleeping pup of the cast: the den sleepers' `PupActor` (curled, breathing, no bus) with its eyes shut (the
 * face rig's `sleepy` preset drawn every step: the plain actor has no face rig, so its eyes stay open).
 */
class CastPup {
  readonly actor: PupActor;
  private readonly face: RatFace;

  constructor(who: string, pos: Vec3Tuple, yaw: number, look: Partial<RatParams>, seed: number) {
    this.actor = new PupActor({ id: `cast_${who}`, pos: [pos[0], pos[1], pos[2]], yaw, look: { ...look } });
    this.actor.object.name = `cast_${who}`;
    this.face = new RatFace(look.id ?? 'kobu', seed);
    this.face.setPreset('sleepy', true);
    this.step(0);
  }

  get object(): THREE.Object3D {
    return this.actor.object;
  }

  step(dt: number): void {
    this.actor.update(dt);
    this.face.update(dt);
    this.actor.model.applyFace(this.face.solve(dt));
  }

  dispose(): void {
    this.actor.dispose();
  }
}

/** A cast prop: its object and how to free it. */
interface CastProp {
  object: THREE.Object3D;
  dispose(): void;
}

const disposeTree = (o: THREE.Object3D): void => {
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const t = (mat as THREE.MeshStandardMaterial).map;
      t?.dispose();
      mat.dispose();
    }
  });
};

const std = (color: number, o: { rough?: number; metal?: number; emissive?: number; ei?: number; side?: THREE.Side } = {}): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0, emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 1, ...(o.side !== undefined ? { side: o.side } : {}) });

/**
 * P2-181: the lowest point of a prop's rim in world space (`userData.rim` = {r, y}: a circle in its local frame, the sake
 * cap's crimped edge), where a tipped cap pours from; the prop's origin when it has no rim.
 */
function rimLow(o: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  const rim = o.userData['rim'] as { r: number; y: number } | undefined;
  if (!rim) return o.getWorldPosition(out);
  const p = new THREE.Vector3();
  let best = Infinity;
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    o.localToWorld(p.set(Math.cos(t) * rim.r, rim.y, Math.sin(t) * rim.r));
    if (p.y < best) {
      best = p.y;
      out.copy(p);
    }
  }
  return out;
}

/** A paper sheet with a drawn street map (no lettering): Ginko's map. */
function mapTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#e4d6b4';
  g.fillRect(0, 0, 128, 96);
  g.strokeStyle = 'rgba(70,50,30,0.7)';
  g.lineWidth = 3;
  for (const [x0, y0, x1, y1] of [
    [6, 30, 122, 26],
    [10, 70, 118, 74],
    [40, 4, 46, 92],
    [88, 6, 82, 90],
  ] as const) {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
  g.strokeStyle = '#c8281f';
  g.lineWidth = 2.5;
  g.setLineDash([5, 4]);
  g.beginPath();
  g.moveTo(14, 84);
  g.lineTo(42, 52);
  g.lineTo(86, 46);
  g.lineTo(112, 14);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = '#c8281f';
  g.beginPath();
  g.arc(112, 14, 5, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The props a cutscene can place, at rat scale (meters, y up from the floor point). Plain standard materials with a little
 * emissive so each reads in candle light.
 */
export function makeCastProp(kind: string, capsules: () => CapsuleKit): CastProp | null {
  const g = new THREE.Group();
  g.name = `cast_prop_${kind}`;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, at: Vec3Tuple = [0, 0, 0], rot: Vec3Tuple = [0, 0, 0]): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...at);
    m.rotation.set(...rot);
    m.castShadow = false;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  switch (kind) {
    case 'thimble': {
      // The sakazuki cup: a silver thimble upside up (2.4 cm), dimpled, sake to just under the rim.
      const prof: Array<[number, number]> = [
        [0.0001, 0],
        [0.0062, 0.0004],
        [0.0084, 0.003],
        [0.0092, 0.012],
        [0.0102, 0.0225],
        [0.0108, 0.0238],
        [0.0098, 0.0238],
        [0.0091, 0.0225],
        [0.0083, 0.012],
        [0.0075, 0.004],
        [0.0001, 0.0032],
      ];
      add(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 18), std(0xd8d8e0, { rough: 0.35, metal: 0.45, emissive: 0x2a2a30 }));
      add(new THREE.CircleGeometry(0.0094, 18), std(0xe9dcb0, { rough: 0.08, metal: 0, emissive: 0x6a5a2a, ei: 0.9 }), [0, 0.0205, 0], [-Math.PI / 2, 0, 0]);
      break;
    }
    case 'sake_cap': {
      // A bottle cap used as a pitcher: a crimped tin crown 2.6 cm across, red and gold, a drop of sake in it.
      add(new THREE.CylinderGeometry(0.0132, 0.0138, 0.006, 20, 1, true), std(0xb8282a, { rough: 0.4, metal: 0.3, emissive: 0x3a0808, side: THREE.DoubleSide }), [0, 0.003, 0]);
      add(new THREE.CircleGeometry(0.0132, 20), std(0xc9a24a, { rough: 0.35, metal: 0.4, emissive: 0x3a2a08, side: THREE.DoubleSide }), [0, 0.0002, 0], [-Math.PI / 2, 0, 0]);
      add(new THREE.CircleGeometry(0.0118, 20), std(0xe9dcb0, { rough: 0.08, emissive: 0x5a4a20, ei: 0.8 }), [0, 0.0035, 0], [-Math.PI / 2, 0, 0]);
      g.userData['rim'] = { r: 0.0135, y: 0.006 };
      break;
    }
    case 'sake_stream': {
      // The thin pour from the cap's lip into the thimble (4 cm along +y from the origin, a translucent warm thread that
      // catches the candle), with a small ring where it meets the sake. A held cap's pour spans it lip to cup (`hold`).
      const m = new THREE.MeshStandardMaterial({ color: 0xfff0c8, roughness: 0.05, metalness: 0.1, emissive: 0xc89a48, emissiveIntensity: 0.7, transparent: true, opacity: 0.6, depthWrite: false });
      add(new THREE.CylinderGeometry(0.0007, 0.0009, STREAM_LEN, 8), m, [0, STREAM_LEN / 2, 0]);
      // A bright core down the middle: the thread reads as liquid catching the candle, not as a straw.
      add(new THREE.CylinderGeometry(0.00025, 0.00035, STREAM_LEN, 6), new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, depthWrite: false }), [0, STREAM_LEN / 2, 0]);
      break;
    }
    case 'tin_lid': {
      // A tea tin's lid as a tray: 6.4 cm, dark green lacquer with a gold rim.
      add(new THREE.CylinderGeometry(0.032, 0.032, 0.008, 28), std(0x23402e, { rough: 0.45, metal: 0.2, emissive: 0x08140c }), [0, 0.004, 0]);
      add(new THREE.TorusGeometry(0.031, 0.0016, 6, 28), std(0xc9a24a, { rough: 0.35, metal: 0.4, emissive: 0x3a2a08 }), [0, 0.0082, 0], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'chain_coil': {
      // The gold chain lying coiled on the lid: two loose turns of links.
      const mat = std(0xe0b04a, { rough: 0.3, metal: 0.55, emissive: 0x4a3008, ei: 1.1 });
      for (let i = 0; i < 26; i++) {
        const a = (i / 13) * Math.PI * 2;
        const r = 0.013 - i * 0.00022;
        add(new THREE.TorusGeometry(0.0024, 0.0007, 4, 8), mat, [Math.cos(a) * r, 0.0012 + (i % 2) * 0.0004, Math.sin(a) * r], [Math.PI / 2 + (i % 2) * 1.2, 0, a]);
      }
      break;
    }
    case 'candle_stub': {
      // The candle stub Haru brought from the kitchen: worn wax 1.4 cm across, a wick and a small flame (blooms a little).
      add(new THREE.CylinderGeometry(0.0068, 0.0072, 0.016, 12), std(0xe8dcc0, { rough: 0.7, emissive: 0x5a4020, ei: 0.8 }), [0, 0.008, 0]);
      add(new THREE.CylinderGeometry(0.0005, 0.0005, 0.004, 4), std(0x201810), [0, 0.018, 0]);
      add(new THREE.SphereGeometry(0.0028, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffc860, emissive: 0xffa040, emissiveIntensity: 3.2, roughness: 1 }), [0, 0.0225, 0]).scale.set(0.75, 1.7, 0.75);
      break;
    }
    case 'map': {
      const t = mapTexture();
      add(new THREE.PlaneGeometry(0.11, 0.08), new THREE.MeshStandardMaterial({ color: t ? 0xffffff : 0xe4d6b4, ...(t ? { map: t, emissiveMap: t } : {}), emissive: 0x4a4436, emissiveIntensity: 0.9, roughness: 0.9, side: THREE.DoubleSide }), [0, 0.002, 0], [-Math.PI / 2, 0, 0]);
      break;
    }
    case 'capsule':
    case 'capsule_gold': {
      // P7-358: a message capsule with its paper band (M04's kit, no floor glint); `capsule_gold` wears a gold band (M11's
      // capsule for Kurosawa's money house).
      const kit = capsules();
      const mesh = kit.spec([0, 0, 0], 0).mesh;
      mesh.getObjectByName('m04_capsule_glint')?.removeFromParent();
      mesh.position.set(0, 0, 0);
      g.add(mesh);
      let gold: THREE.MeshStandardMaterial | null = null;
      if (kind === 'capsule_gold') {
        gold = std(0xe0b04a, { rough: 0.32, metal: 0.5, emissive: 0x4a3008, ei: 1 });
        const band = mesh.children.find((c) => c instanceof THREE.Mesh && (c.geometry as THREE.CylinderGeometry).parameters?.openEnded === true);
        if (band instanceof THREE.Mesh) band.material = gold;
      }
      return {
        object: g,
        dispose: () => {
          g.removeFromParent();
          gold?.dispose();
        },
      };
    }
    case 'capsule_chewed': {
      // M04's message capsule with its paper band chewed off (the band is the wrapper Mori found in M09): brass and red caps.
      const kit = capsules();
      const mesh = kit.spec([0, 0, 0], 0).mesh;
      mesh.getObjectByName('m04_capsule_glint')?.removeFromParent();
      mesh.position.set(0, 0, 0);
      g.add(mesh);
      return { object: g, dispose: () => g.removeFromParent() };
    }
    case 'feather': {
      // P7-358 (M30_intro): Karasu's message, a black crow feather 7.5 cm long (a covert feather, the size of a rat's head and
      // body together) with a red thread tied twice round the quill. Laid flat: the quill along +x from the origin, the vane's
      // face up (+y), its two sides uneven like a real feather. Blue black with a little sheen and a pale quill so it reads
      // against the den's dark floor and walls.
      const vane = new THREE.Shape();
      vane.moveTo(0.011, 0);
      vane.bezierCurveTo(0.024, 0.0165, 0.06, 0.0125, 0.076, 0.0008);
      vane.lineTo(0.074, -0.0006);
      vane.bezierCurveTo(0.058, -0.0105, 0.026, -0.0125, 0.011, 0);
      add(new THREE.ShapeGeometry(vane, 12), std(0x171b26, { rough: 0.38, metal: 0.3, emissive: 0x0b0f1c, side: THREE.DoubleSide }), [0, 0.0012, 0], [-Math.PI / 2, 0, 0]);
      add(new THREE.CylinderGeometry(0.0006, 0.0009, 0.074, 6), std(0x8a8072, { rough: 0.5, emissive: 0x201c16 }), [0.037, 0.0012, 0], [0, 0, Math.PI / 2]);
      const red = std(0xd02a2e, { rough: 0.6, emissive: 0x5a0a0a, ei: 1.3 });
      for (const x of [0.0062, 0.0094]) add(new THREE.TorusGeometry(0.0016, 0.0006, 5, 12), red, [x, 0.0012, 0], [0, Math.PI / 2, 0]);
      add(new THREE.CylinderGeometry(0.00035, 0.00035, 0.014, 4), red, [0.0055, 0.0012, 0.0062], [Math.PI / 2, 0, 0.5]);
      break;
    }
    case 'pull_tab': {
      // P7-358 (M38_intro): the Dobu-kai's token, a drink can's pull tab 2.2 cm long (Gonzo's chain is made of them). Laid flat:
      // the rivet plate at -x, the finger loop at +x, face up (+y). Bare aluminium with a little emissive so it glints in
      // candle light; a darker rivet dot on the plate.
      const al = std(0xc9ccd2, { rough: 0.3, metal: 0.6, emissive: 0x30343a });
      add(new THREE.TorusGeometry(0.0055, 0.0011, 6, 20), al, [0.0066, 0.0009, 0], [-Math.PI / 2, 0, 0]).scale.set(1.15, 1, 0.5);
      add(new THREE.CylinderGeometry(0.0045, 0.0045, 0.0008, 16), al, [-0.004, 0.0006, 0]);
      add(new THREE.BoxGeometry(0.0062, 0.0008, 0.0042), al, [0.0012, 0.0006, 0]);
      add(new THREE.CylinderGeometry(0.0014, 0.0014, 0.0004, 10), std(0x7a7e86, { rough: 0.4, metal: 0.5 }), [-0.0044, 0.0012, 0]);
      break;
    }
    case 'tokkuri': {
      // P7-359 (M10_intro): the night cook's sake flask at human scale (13 cm): white glaze, a narrow neck, two blue bands
      // (M10's own flask on the counter). Origin at its foot, up +y; a little emissive so the glaze catches the hood lamp.
      const prof: Array<[number, number]> = [[0.0001, 0], [0.032, 0], [0.04, 0.02], [0.042, 0.055], [0.036, 0.085], [0.016, 0.105], [0.012, 0.118], [0.015, 0.128], [0.012, 0.13], [0.0001, 0.13]];
      add(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 20), std(0xe6e0d2, { rough: 0.22, metal: 0, emissive: 0x2a2822 }));
      const blue = std(0x2c4a7a, { rough: 0.3, emissive: 0x08101e });
      add(new THREE.TorusGeometry(0.0412, 0.0016, 4, 22), blue, [0, 0.06, 0], [Math.PI / 2, 0, 0]);
      add(new THREE.TorusGeometry(0.0392, 0.0012, 4, 22), blue, [0, 0.071, 0], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'ochoko': {
      // P7-359 (M10_intro): the cook's small sake cup (5 cm across): white glaze, a blue ring inside the rim, sake in it.
      const prof: Array<[number, number]> = [[0.0001, 0], [0.017, 0], [0.019, 0.004], [0.025, 0.026], [0.026, 0.03], [0.023, 0.03], [0.021, 0.026], [0.015, 0.006], [0.0001, 0.006]];
      add(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 18), std(0xe9e5dc, { rough: 0.22, emissive: 0x2a2822, side: THREE.DoubleSide }));
      add(new THREE.TorusGeometry(0.0215, 0.0009, 4, 18), std(0x2c4a7a, { rough: 0.3 }), [0, 0.0265, 0], [Math.PI / 2, 0, 0]);
      add(new THREE.CircleGeometry(0.0205, 16), std(0xe0d098, { rough: 0.06, emissive: 0x4a3a18, ei: 0.8 }), [0, 0.022, 0], [-Math.PI / 2, 0, 0]);
      break;
    }
    case 'kujo_cage': {
      // P6-012 (M41_caught): the Kujo field cage Tetsu is caught in (src/world/raid/kujoCage.ts), door end along the facing.
      g.add(buildKujoCageMesh());
      break;
    }
    default:
      return null;
  }
  return {
    object: g,
    dispose: () => {
      g.removeFromParent();
      disposeTree(g);
    },
  };
}

export const CAST_PROPS = ['thimble', 'sake_cap', 'sake_stream', 'tin_lid', 'chain_coil', 'candle_stub', 'map', 'capsule', 'capsule_gold', 'capsule_chewed', 'kujo_cage', 'feather', 'pull_tab', 'tokkuri', 'ochoko'] as const;

/** The cast of the cutscene that is playing. `world` is the region the shots are in (null: nothing can be placed). */
export class CutsceneCast {
  private readonly rats = new Map<string, CastRat>();
  /** P3-032: sleeping pups by name (`castPupLook`). */
  private readonly pups = new Map<string, CastPup>();
  /** P3-032: region objects hidden while this cutscene plays (`CutsceneDef.hide`), with what shows each again. */
  private readonly hidden = new Map<string, () => void>();
  private readonly props = new Map<string, CastProp>();
  private readonly humans = new Map<string, { archetype: HumanVariantId; remove: () => void }>();
  private readonly removers = new Map<string, () => void>();
  private capsuleKit: CapsuleKit | null = null;
  private seed = 1;
  /** P7-169: cosmetics in flight between two cast rats (`pass`). */
  private readonly flights: Flight[] = [];
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly tmpS = new THREE.Vector3();

  constructor(private readonly world: () => CastWorld | null) {}

  /** P7-216: cosmetics this cutscene puts on cast rats later, built on each rat when it is first placed (`warm`). */
  private dress: ReadonlyArray<CastDress> = [];
  /** P7-399: outfit pieces made ahead for a coming cutscene (`ahead`), by `look:slot:id`; taken by the rat that wears one. */
  private readonly readyOutfits = new Map<string, Cosmetic>();

  /**
   * P7-399: a coming cutscene's cast made ahead, long before its start: each look's body shape is built in the rat shape worker
   * (off the main thread, `ratShapeAhead`; a look's shape was 330 to 530 ms on the main thread) and each outfit piece is made,
   * one per `next()` (a frame under a cover). Resolves when the pieces are made; the shapes land in the cache on their own.
   * Then `warm` and `place` at the cutscene's start mesh nothing (M01_intro's start under the Chapter 1 card was 0.73 s of
   * shape building in one task). Returns the looks sent to the worker and the pieces made, for the debug state.
   */
  async ahead(names: readonly string[], next: () => Promise<void>): Promise<{ shapes: number; outfits: string[] }> {
    const looks = new Set<RatVariantId>();
    let shapes = 0;
    for (const n of names) {
      const look = castLook(n);
      const pup = look ? null : castPupLook(n);
      const p = look ? resolveRatParams(look) : pup ? resolveRatParams({ ...pup }) : null;
      if (look) looks.add(look);
      if (p && !hasRatShape(p)) {
        shapes++;
        void ratShapeAhead(p);
      }
    }
    const made: string[] = [];
    for (const look of looks) {
      for (const [slot, id] of OUTFITS[look] ?? []) {
        const key = `${look}:${slot}:${id}`;
        if (this.readyOutfits.has(key)) continue;
        await next();
        if (!this.readyOutfits.has(key)) this.readyOutfits.set(key, COSMETIC_MAKERS[id]());
        made.push(key);
      }
    }
    this.aheadLog = { shapes, outfits: made };
    return this.aheadLog;
  }
  private aheadLog: { shapes: number; outfits: string[] } | null = null;

  /**
   * Makes the looks ahead (cached per look by the rat shape), so a shot never meshes a rat mid play. P7-216 `dress`: the
   * cosmetics an `equip` (or a `pass` with a `cosmetic`) puts on a cast rat later; each is built and skinned on its rat when
   * the rat is placed (the cutscene's first frames, under the fade), so the swap mid cutscene only shows it.
   */
  warm(names: readonly string[], dress: ReadonlyArray<CastDress> = [], humans: readonly string[] = []): void {
    // P7-225: a human this cutscene stages (`do: 'human'`) has its body arrays made now (cached per archetype), so the cut
    // that brings him in builds nothing (CH1_intro's officer stalled its first frame about 0.43 s).
    for (const h of humans) if (h in HUMAN_VARIANTS) buildHumanArrays(HUMAN_VARIANTS[h as HumanVariantId], h);
    this.dress = dress.filter((d) => d.id in COSMETIC_MAKERS && (SOCKET_NAMES as readonly string[]).includes(d.slot));
    for (const n of names) {
      const look = castLook(n);
      const pup = look ? null : castPupLook(n);
      // P7-399: a look whose shape is cached (made ahead, or by an earlier cutscene) needs no model built here.
      if (look && !hasRatShape(resolveRatParams(look))) new RatModel(look).dispose();
      else if (pup && !hasRatShape(resolveRatParams({ ...pup }))) new RatModel({ ...pup }).dispose();
    }
  }

  /** P3-032: hides the region's objects of these names until `clear()` (the den's own sleeping pups in M16's flood scene). */
  hideRegion(names: readonly string[]): void {
    const w = this.world();
    if (!w?.hideObject) return;
    for (const n of names) {
      if (this.hidden.has(n)) continue;
      const show = w.hideObject(n);
      if (show) this.hidden.set(n, show);
    }
  }

  place(who: string, pos: Vec3Tuple, yaw: number, lookAs?: string): boolean {
    const w = this.world();
    if (!w) return false;
    const key = who.toLowerCase();
    const pupLook = castPupLook(key);
    if (pupLook) {
      // A sleeping pup keeps its nest angle (PupActor turns back to it), so a new place makes it afresh.
      this.removers.get(`pup:${key}`)?.();
      this.pups.get(key)?.dispose();
      const p = new CastPup(key, pos, yaw, pupLook, this.seed++ * 3.7);
      this.pups.set(key, p);
      this.removers.set(`pup:${key}`, w.addObject(p.object));
      return true;
    }
    // P7-169: `lookAs` draws another variant under the cast name (CH5_end's elder Tetsu); a new look makes the rat afresh.
    const look = lookAs && lookAs in RAT_VARIANTS ? (lookAs as RatVariantId) : castLook(who);
    if (!look) return false;
    let r = this.rats.get(key);
    if (r && r.lookId !== look) {
      this.removers.get(`rat:${key}`)?.();
      this.removers.delete(`rat:${key}`);
      r.dispose();
      this.rats.delete(key);
      r = undefined;
    }
    if (!r) {
      r = new CastRat(key, look, this.seed++ * 3.7, (slot, id) => this.takeReadyOutfit(look, slot, id));
      this.rats.set(key, r);
      this.removers.set(`rat:${key}`, w.addObject(r.object));
      for (const d of this.dress) if (d.who === key) r.prepare(d.slot as SocketName, d.id as CosmeticId);
    }
    r.place(pos, yaw);
    return true;
  }

  pose(who: string, state: string | null, rear = false): boolean {
    const r = this.rats.get(who.toLowerCase());
    if (!r) return this.pups.has(who.toLowerCase());
    r.state = state === 'sneak' ? 'sneak' : 'idle';
    r.rear = rear;
    r.sit = state === 'sit' && !rear;
    r.bow = state === 'bow' && !rear;
    r.cower = state === 'cower' ? 1 : 0;
    return true;
  }

  /** P6-026: a cast rat walks to a floor point (`instant`: it is there). */
  walkTo(who: string, pos: Vec3Tuple, mode: 'walk' | 'sneak' | 'sprint', instant = false): boolean {
    const r = this.rats.get(who.toLowerCase());
    if (!r) return false;
    if (instant) r.place(pos, facing(r.object));
    else r.walkTo(pos, mode);
    return true;
  }

  lookAt(who: string, p: Vec3Tuple | null): boolean {
    const r = this.rats.get(who.toLowerCase());
    if (!r) return this.pups.has(who.toLowerCase());
    r.look(p);
    return true;
  }

  face(who: string, preset: string | null): boolean {
    const r = this.rats.get(who.toLowerCase());
    if (!r) return this.pups.has(who.toLowerCase());
    r.anim.face.setPreset(preset && isFacePreset(preset) ? preset : 'neutral');
    return true;
  }

  remove(who: string): boolean {
    const key = who.toLowerCase();
    const pup = this.pups.get(key);
    if (pup) {
      this.removers.get(`pup:${key}`)?.();
      this.removers.delete(`pup:${key}`);
      pup.dispose();
      this.pups.delete(key);
      return true;
    }
    const r = this.rats.get(key);
    if (r) {
      this.removers.get(`rat:${key}`)?.();
      this.removers.delete(`rat:${key}`);
      r.dispose();
      this.rats.delete(key);
      return true;
    }
    const h = this.humans.get(key);
    if (h) {
      h.remove();
      this.humans.delete(key);
      return true;
    }
    return this.hideProp(key);
  }

  /** Places (or moves) prop `id` of `kind`; an existing prop keeps its kind. */
  prop(id: string, kind: string | undefined, pos: Vec3Tuple, yaw: number, rot?: Vec3Tuple, scale?: number): boolean {
    const w = this.world();
    if (!w) return false;
    let p = this.props.get(id);
    if (!p) {
      if (!kind) return false;
      const made = makeCastProp(kind, () => (this.capsuleKit ??= createCapsuleKit()));
      if (!made) return false;
      p = made;
      this.props.set(id, p);
    }
    const o = p.object;
    if (!o.parent || o.parent.type !== 'Scene') {
      this.removers.get(`prop:${id}`)?.();
      this.removers.set(`prop:${id}`, w.addObject(o));
    }
    o.position.set(...pos);
    o.rotation.set(rot?.[0] ?? 0, yaw + (rot?.[1] ?? 0), rot?.[2] ?? 0, 'YXZ');
    o.scale.setScalar(scale ?? 1);
    o.visible = true;
    o.updateMatrixWorld(true);
    return true;
  }

  hideProp(id: string): boolean {
    const p = this.props.get(id);
    if (!p) return false;
    p.object.visible = false;
    return true;
  }

  propObject(id: string): THREE.Object3D | null {
    return this.props.get(id)?.object ?? null;
  }

  /** A staged human at an anchor (a guard that never patrols: his act holds him from the first step). */
  human(who: string, archetype: string, anchor: string, flashlight: boolean, seat?: ActorAction['seat'], bare = false): boolean {
    const w = this.world();
    const key = who.toLowerCase();
    if (!w || !(archetype in HUMAN_VARIANTS) || this.humans.has(key)) return false;
    // P7-358: a seated human (M11's bagman counting at his desk) sits on his anchor and is not held in an act. P7-359 `bare`:
    // nothing in his hands (M10_intro's cook without his mop, pouring sake).
    const remove = w.spawnHuman({ id: `cut_${key}`, archetype: archetype as HumanVariantId, at: anchor, route: [{ anchor, wait: 600 }], staged: true, ...(flashlight ? { flashlight: true } : {}), ...(seat ? { seat: { at: anchor, ...seat } } : {}), ...(bare ? { bareHands: true } : {}) });
    this.humans.set(key, { archetype: archetype as HumanVariantId, remove });
    if (!seat) w.actHuman(`cut_${key}`, { state: 'idle' });
    return true;
  }

  /** P7-225: true when this cast has a staged human (the cut that brought him in warms the scene once he is posed). */
  warmHumans(): void {
    if (this.humans.size > 0) this.world()?.warm?.();
  }

  /** A staged act on a cast human; a held prop is named by its id (`mount: 'notebook'` lays it on his open notebook page). */
  act(who: string, a: HumanActDef | null): boolean {
    const w = this.world();
    const h = this.humans.get(who.toLowerCase());
    if (!w || !h) return false;
    if (!a) return w.actHuman(`cut_${who.toLowerCase()}`, { state: 'idle' });
    let hold: GuardAct['hold'] = undefined;
    if (a.hold === null) hold = null;
    else if (a.hold) {
      const o = this.propObject(a.hold.prop);
      if (o) {
        o.visible = true;
        let pos = a.hold.pos;
        let rot = a.hold.rot;
        if (a.hold.mount === 'notebook') {
          const v = HUMAN_VARIANTS[h.archetype];
          const pose = (a.hold.side === 'L' ? v.holdL?.pose : v.holdR?.pose) ?? { arm: 0.5, ab: -0.25, elbow: 1.05 };
          const m = notebookPageMount(a.hold.side, pose, 0.012, 0.01);
          const e = new THREE.Euler().setFromQuaternion(m.quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5)));
          pos = pos ?? [m.pos.x, m.pos.y, m.pos.z];
          rot = rot ?? [e.x, e.y, e.z];
        }
        hold = { side: a.hold.side, object: o, ...(pos ? { pos } : {}), ...(rot ? { rot } : {}) };
      }
    }
    const act: GuardAct = { state: a.state, ...(a.amount !== undefined ? { amount: a.amount } : {}), ...(a.target ? { target: a.target } : {}), ...(a.yaw !== undefined ? { yaw: a.yaw } : {}), ...(hold !== undefined ? { hold } : {}) };
    return w.actHuman(`cut_${who.toLowerCase()}`, act);
  }

  /** P2-181: a prop of this cutscene in a cast rat's front paws (`item` null lets go); its pour spans down to `pour.to`. */
  hold(who: string, h: HoldDef): boolean {
    const r = this.rats.get(who.toLowerCase());
    if (!r) return false;
    if (h.item === null) {
      r.held = null;
      return true;
    }
    const o = this.propObject(h.item);
    if (!o) return false;
    o.visible = true;
    const pour = h.pour ? this.propObject(h.pour.prop) : null;
    if (pour) pour.visible = true;
    r.held = {
      object: o,
      offset: new THREE.Vector3(...(h.offset ?? [0, 0, 0.01])),
      rot: h.rot ? [h.rot[0], h.rot[1], h.rot[2]] : [0, 0, 0],
      pour: pour && h.pour ? { object: pour, to: new THREE.Vector3(h.pour.to[0], h.pour.to[1], h.pour.to[2]) } : null,
    };
    r.updateHeld();
    return true;
  }

  /** P6-040: a cosmetic on a cast rat (`id` null takes the slot off): Tetsu's haori passes to Ginko in CH5_end. */
  equip(who: string, slot: string, id: string | null): boolean {
    const r = this.rats.get(who.toLowerCase());
    if (!r || !(SOCKET_NAMES as readonly string[]).includes(slot)) return false;
    if (id !== null && !(id in COSMETIC_MAKERS)) return false;
    // P7-216: a piece made ahead for this rat (`warm`'s dress) is only shown.
    const ready = id === null ? null : r.takeSpare(slot as SocketName, id as CosmeticId);
    r.model.setCosmetic(slot as SocketName, id === null ? null : (ready ?? COSMETIC_MAKERS[id as CosmeticId]()));
    r.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    r.worn.set(slot, id);
    return true;
  }

  /**
   * P7-169: the cosmetic in `slot` passes from cast rat `from` to cast rat `to` over `dur` s: his own piece leaves his socket
   * (`takeCosmetic`, so nothing is meshed or compiled mid shot), lifts off, arcs over (PASS_LIFT), turns onto her back and is
   * put on her socket as it lands. `id`: her own cut of it put on at the landing instead (a new mesh and skin: costly, best
   * on a cut); null keeps the piece. `instant` (a skip or a start past the shot): she wears it at once. `worn` shows the slot
   * off on him from the start and on her from the landing; `describe().passing` the flight.
   */
  pass(from: string, to: string, slot: string, id: string | null, dur: number, instant = false, rot?: Vec3Tuple): boolean {
    const a = this.rats.get(from.toLowerCase());
    const b = this.rats.get(to.toLowerCase());
    const w = this.world();
    if (!a || !b || !w || !(SOCKET_NAMES as readonly string[]).includes(slot) || (id !== null && !(id in COSMETIC_MAKERS))) return false;
    const sock = slot as SocketName;
    const had = a.worn.has(slot) ? a.worn.get(slot) : (OUTFITS[a.lookId] ?? []).find(([s2]) => s2 === sock)?.[1];
    const own = had && had in COSMETIC_MAKERS ? (had as CosmeticId) : null;
    a.object.updateMatrixWorld(true);
    const s0 = a.model.sockets[sock];
    const p0 = new THREE.Vector3();
    const q0 = new THREE.Quaternion();
    const sc0 = new THREE.Vector3();
    s0.matrixWorld.decompose(p0, q0, sc0);
    const piece = instant || !own || !(dur > 0) ? null : a.model.takeCosmetic(sock);
    if (!piece || !own) {
      this.equip(from, slot, null);
      return this.equip(to, slot, id ?? own);
    }
    a.worn.set(slot, null);
    const holder = new THREE.Group();
    holder.name = `cast_pass_${slot}`;
    holder.add(piece.object);
    holder.position.copy(p0);
    holder.quaternion.copy(q0);
    holder.scale.copy(sc0);
    holder.updateMatrixWorld(true);
    const remove = w.addObject(holder);
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0])));
    const sheets: Sheet[] = [];
    const small: THREE.Object3D[] = [];
    if (sock === 'body') {
      piece.object.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const p = m.geometry.getAttribute('position') as THREE.BufferAttribute;
        if (p.count >= 400 && m.position.lengthSq() === 0) {
          const n = m.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
          sheets.push({ geo: m.geometry, pos: Float32Array.from(p.array as ArrayLike<number>), nor: n ? Float32Array.from(n.array as ArrayLike<number>) : null });
        } else small.push(m);
      });
    }
    this.flights.push({ from: from.toLowerCase(), to: to.toLowerCase(), slot: sock, id: id as CosmeticId | null, own, cosmetic: piece, holder, remove, t: 0, dur, p0, q0, s0: sc0, b0: piece.object.scale.x, turn, sheets, small });
    return true;
  }

  /** P7-169: one step of the cloths in flight; each lands on its rat when its time is up. */
  private stepFlights(dt: number): void {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i] as Flight;
      const to = this.rats.get(f.to);
      f.t += dt;
      if (!to || f.t >= f.dur) {
        this.endFlight(i);
        continue;
      }
      to.object.updateMatrixWorld(true);
      to.model.sockets[f.slot].matrixWorld.decompose(this.tmpP, this.tmpQ, this.tmpS);
      // Lifted off first, carried across, laid on last (ease in and out), and the turn onto her back done in the air.
      const u = Math.min(1, f.t / f.dur);
      const e = u * u * (3 - 2 * u);
      const o = f.holder;
      o.position.copy(f.p0).lerp(this.tmpP, e);
      o.position.y += PASS_LIFT * Math.sin(Math.PI * Math.min(1, u * 1.08));
      o.quaternion.copy(f.q0).slerp(this.tmpQ, Math.min(1, Math.max(0, (u - 0.15) / 0.7)));
      // P7-216: in the air it turns its face to the lens (`rot`) and opens out (PASS_UNROLL), both eased in and out (PASS_AIR),
      // and lands as cut.
      // It opens only once it is off his back and closes before it reaches hers (clear of both heads).
      const air = smoothstep01((u - PASS_AIR.open) / PASS_AIR.ease) * smoothstep01((PASS_AIR.close - u) / PASS_AIR.ease);
      o.quaternion.multiply(this.tmpQ2.identity().slerp(f.turn, air));
      o.scale.copy(f.s0).lerp(this.tmpS, e);
      if (f.slot === 'body') {
        // The body slot's build scale (RatModel.setCosmetic) eases from his build to hers.
        const bb = f.b0 + (to.model.params.build - f.b0) * e;
        f.cosmetic.object.scale.set(bb, bb, 1);
        for (const sh of f.sheets) unrollSheet(sh, air, f.t);
        for (const m of f.small) m.visible = air < 0.15;
      }
      o.updateMatrixWorld(true);
    }
  }

  /** P7-169: a flight lands: the piece goes onto her socket (or her own cut replaces it), the holder leaves the scene. */
  private endFlight(i: number): void {
    const f = this.flights[i];
    if (!f) return;
    this.flights.splice(i, 1);
    f.remove();
    f.holder.remove(f.cosmetic.object);
    restoreFlight(f);
    const to = this.rats.get(f.to);
    if (!to || f.id !== null) {
      f.cosmetic.dispose();
      if (to && f.id !== null) this.equip(f.to, f.slot, f.id);
      return;
    }
    f.cosmetic.object.position.set(0, 0, 0);
    f.cosmetic.object.quaternion.identity();
    to.model.setCosmetic(f.slot, f.cosmetic);
    to.worn.set(f.slot, f.own);
  }

  /**
   * P7-399: the placed cast's programs made now, without the full warm up (a start under a cover in a region already drawn
   * with the same lights: M01_intro under the held Chapter 1 card). False when the world cannot (the caller warms in full).
   */
  warmPlaced(): boolean {
    const w = this.world();
    if (!w?.warmObjects) return false;
    const objs: THREE.Object3D[] = [...[...this.rats.values()].map((r) => r.object), ...[...this.pups.values()].map((p) => p.object), ...[...this.props.values()].map((p) => p.object)];
    w.warmObjects(objs);
    return true;
  }

  /** P7-399: an outfit piece made ahead for this look (`ahead`), or null. */
  private takeReadyOutfit(look: RatVariantId, slot: SocketName, id: CosmeticId): Cosmetic | null {
    const key = `${look}:${slot}:${id}`;
    const c = this.readyOutfits.get(key) ?? null;
    this.readyOutfits.delete(key);
    return c;
  }

  /** P6-040: a cast rat's feet (a sound played on it), null when none of that name stands. */
  feetOf(who: string): Vec3Tuple | null {
    const r = this.rats.get(who.toLowerCase());
    return r ? [r.object.position.x, r.object.position.y, r.object.position.z] : null;
  }

  step(dt: number): void {
    for (const r of this.rats.values()) r.step(dt);
    for (const p of this.pups.values()) p.step(dt);
    if (this.flights.length) this.stepFlights(dt);
  }

  /** Everything off (the cutscene ended, or its region is going). Region objects go with the region; models are freed here. */
  clear(): void {
    this.dress = [];
    for (const f of this.flights.splice(0)) {
      restoreFlight(f);
      f.remove();
      f.holder.remove(f.cosmetic.object);
      f.cosmetic.dispose();
    }
    for (const off of this.removers.values()) off();
    this.removers.clear();
    for (const r of this.rats.values()) r.dispose();
    this.rats.clear();
    for (const p of this.pups.values()) p.dispose();
    this.pups.clear();
    for (const show of this.hidden.values()) show();
    this.hidden.clear();
    for (const p of this.props.values()) p.dispose();
    this.props.clear();
    for (const h of this.humans.values()) h.remove();
    this.humans.clear();
    this.capsuleKit?.dispose();
    this.capsuleKit = null;
  }

  describe(): Record<string, unknown> {
    return {
      passing: this.flights.map((f) => ({ from: f.from, to: f.to, slot: f.slot, id: f.id ?? f.own, u: Number(Math.min(1, f.t / f.dur).toFixed(3)), pos: f.holder.position.toArray().map((n) => Number(n.toFixed(4))) })),
      rats: [...this.rats.values()].map((r) => ({ who: r.who, look: r.lookId, worn: Object.fromEntries(r.worn), pos: r.object.position.toArray().map((n) => Number(n.toFixed(3))), yaw: Number(facing(r.object).toFixed(3)), state: r.state, rear: r.rear, body: r.body(), head: r.headAngles() })),
      props: [...this.props.entries()].map(([id, p]) => ({ id, visible: p.object.visible, pos: p.object.getWorldPosition(new THREE.Vector3()).toArray().map((n) => Number(n.toFixed(3))) })),
      humans: [...this.humans.keys()],
      pups: [...this.pups.entries()].map(([who, p]) => ({ who, pos: p.object.position.toArray().map((n) => Number(n.toFixed(3))), yaw: Number(facing(p.object).toFixed(3)) })),
      hidden: [...this.hidden.keys()],
      ahead: this.aheadLog,
      readyOutfits: [...this.readyOutfits.keys()],
    };
  }
}
