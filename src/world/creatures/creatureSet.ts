import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RegionBuildHook } from '../region';
import { skipInReflections } from '../../render/puddle';
import {
  creatureCount,
  creatureSeed,
  FLUTTER_SLOT,
  flutterIn,
  floorFootprint,
  footprintHit,
  hash01,
  mothAt,
  MOTH_SIZE,
  roachFree,
  spawnRoaches,
  stepRoach,
  type CreatureSound,
  type Footprint,
  type FootCollider,
  type MothSwarmSpec,
  type Roach,
  type RoachWorld,
  type RoachZoneSpec,
  type Threat,
  type V3,
} from './creatures';

/**
 * The small creatures of a region (P2B-028), drawn: every moth of every lamp is ONE `Points` draw (a procedural moth sprite
 * per point: two wing pairs that flap, a body; bright near its bulb, a dim silhouette away from it), every cockroach ONE
 * instanced draw (a low poly body with six legs that step with the distance run, two antennae). So at most 2 draw calls a
 * region, none in shadows or planar reflections, no texture.
 *
 * Built by a region build hook from `BuiltRegion.creatures` (so a connector trip's background build compiles them) for the
 * High count; the preset's `creatureShare` decides how many draw. Stepped by the region runtime on the region's visual clock
 * (`region('visualClock')` holds them), with the rat's feet, the guards' feet and any carried light's pool as the threats a
 * cockroach scatters from. Render only: no collider, no light, no nav source, no noise event, nothing the light gem reads.
 * Probe `region('creatures')`.
 */

/** What a region authors. */
export interface CreatureSpec {
  /** One swarm per lamp (6 to 10 moths each at High). */
  moths?: MothSwarmSpec[];
  /** Floor patches with cockroaches (6 a region at High, split across its zones). */
  roaches?: RoachZoneSpec[];
}

/** Debug switches (`region('creatures', ...)`). */
export const creatureDebug: { on: boolean; reduced: boolean | null; share: number | null } = { on: true, reduced: null, share: null };

/** The frame's inputs (the runtime fills them each sim step). */
export interface CreatureFrame {
  threats: readonly Threat[];
  share: number;
  reduced: boolean;
}

const MOTH_VERT = /* glsl */ `
attribute float aBright;
attribute float aFlap;
attribute float aRoll;
attribute float aSize;
uniform float uScale;
varying float vBright;
varying float vFlap;
varying float vRoll;
varying float vFade;
void main() {
	vec4 mv = modelViewMatrix * vec4( position, 1.0 );
	gl_Position = projectionMatrix * mv;
	float px = aSize * uScale / max( 0.05, -mv.z );
	// Under 3 px a moth is a speck: hold the sprite at 3 px and fade it instead (no sub pixel shimmer).
	vFade = clamp( px / 3.0, 0.0, 1.0 );
	gl_PointSize = clamp( px, 3.0, 96.0 );
	vBright = aBright;
	vFlap = aFlap;
	vRoll = aRoll;
}
`;

const MOTH_FRAG = /* glsl */ `
uniform vec3 uLit;
uniform vec3 uDim;
varying float vBright;
varying float vFlap;
varying float vRoll;
varying float vFade;
void main() {
	vec2 p = gl_PointCoord * 2.0 - 1.0;
	p.y = -p.y;
	float c = cos( vRoll );
	float s = sin( vRoll );
	p = vec2( c * p.x - s * p.y, s * p.x + c * p.y );
	// Wings open and close (seen from anywhere: the sprite narrows on the beat).
	float open = 0.25 + 0.75 * abs( cos( vFlap ) );
	vec2 q = vec2( abs( p.x ) / open, p.y );
	float body = length( vec2( p.x / 0.15, ( p.y + 0.02 ) / 0.52 ) );
	float fore = length( vec2( ( q.x - 0.46 ) / 0.47, ( q.y - 0.14 ) / 0.34 ) );
	float hind = length( vec2( ( q.x - 0.32 ) / 0.32, ( q.y + 0.24 ) / 0.24 ) );
	float d = min( body, min( fore, hind ) );
	float a = 1.0 - smoothstep( 0.8, 1.0, d );
	if ( a < 0.02 ) discard;
	// Dusty wings take the lamp's light; the body stays a dark silhouette (a little lit right at the bulb); the wing
	// edges a touch darker.
	vec3 col = body < 1.0 ? mix( uDim, uLit, vBright * 0.35 ) : mix( uDim, uLit, vBright ) * mix( 1.0, 0.8, smoothstep( 0.5, 1.0, min( fore, hind ) ) );
	gl_FragColor = vec4( col, a * vFade );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}
`;

/** A moth lit by its lamp at full: this times its lamp tint (linear), well under the bloom threshold. */
export const MOTH_LIT_GAIN = 0.85;
const MOTH_DIM_COLOR = 0x2c2824;
/** The wings' own colour (linear factors), dusty and a little warm. */
const MOTH_DUST = new THREE.Color(0.92, 0.84, 0.7);

// ---- The cockroach mesh -------------------------------------------------------------------------------------------------

const ROACH_PROGRAM_KEY = 'roach1';

const ROACH_DECL = /* glsl */ `
attribute vec4 aLeg;
attribute float aGait;
`;

const ROACH_BODY = /* glsl */ `
	{
		// Legs swing about their hip in two tripods (aLeg.w +-1), the swinging tripod's feet lift; antennae sway a little.
		if ( abs( aLeg.w ) > 0.0 ) {
			float sw = sin( aGait ) * aLeg.w * 0.45;
			vec3 rel = transformed - aLeg.xyz;
			float cs = cos( sw );
			float sn = sin( sw );
			rel = vec3( cs * rel.x + sn * rel.z, rel.y, -sn * rel.x + cs * rel.z );
			rel.y += max( 0.0, cos( aGait ) * sign( aLeg.w ) ) * 0.0025 * clamp( length( rel.xz ) / 0.02, 0.0, 1.0 ) * step( 0.5, abs( aLeg.w ) );
			transformed = aLeg.xyz + rel;
		}
	}
`;

/** Patches the cockroach material so its legs step (per instance `aGait`). Chains any earlier patch. */
function useRoachGait(mat: THREE.Material): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${ROACH_DECL}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${ROACH_BODY}`);
  };
  mat.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|${ROACH_PROGRAM_KEY}`;
  };
}

/** A piece of the roach: sets its colour and leg hinge on every vertex, drops other attributes. */
function piece(g: THREE.BufferGeometry, color: number, leg: [number, number, number, number] = [0, 0, 0, 0]): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  if (ng !== g) g.dispose();
  const n = ng.getAttribute('position').count;
  const col = new THREE.Color(color);
  const c = new Float32Array(n * 3);
  const l = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    c.set([col.r, col.g, col.b], i * 3);
    l.set(leg, i * 4);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(c, 3));
  ng.setAttribute('aLeg', new THREE.BufferAttribute(l, 4));
  if (ng.getAttribute('uv')) ng.deleteAttribute('uv');
  return ng;
}

function ellipsoid(r: V3, at: V3, color: number, segs: [number, number] = [12, 8]): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, segs[0], segs[1]);
  g.scale(r[0], r[1], r[2]);
  g.translate(at[0], at[1], at[2]);
  return piece(g, color);
}

function rod(a: V3, b: V3, r0: number, r1: number, color: number, leg: [number, number, number, number]): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const g = new THREE.CylinderGeometry(r1, r0, len, 4, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()));
  g.translate(a[0], a[1], a[2]);
  return piece(g, color, leg);
}

/**
 * One cockroach (about 3.2 cm long, facing +z, feet on y 0): a glossy red brown body with a darker wing seam, the pale
 * rimmed shield behind the head, six jointed legs splayed out and back, two long antennae and the tail cerci.
 */
export function roachGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const BODY = 0x55260f;
  const SEAM = 0x34160a;
  const SHIELD = 0x4e2a16;
  const RIM = 0x6a4020;
  const LEG = 0x3a1d0e;
  // Abdomen and wings: a long flat oval, the wing seam a thin darker ridge down its middle.
  parts.push(ellipsoid([0.0086, 0.0032, 0.0155], [0, 0.005, -0.003], BODY, [14, 8]));
  parts.push(ellipsoid([0.0009, 0.0005, 0.0125], [0, 0.0078, -0.004], SEAM, [6, 4]));
  // The shield (pronotum) with its pale rim, and the head tucked under it.
  parts.push(ellipsoid([0.0084, 0.0021, 0.0064], [0, 0.0062, 0.0115], RIM, [12, 6]));
  parts.push(ellipsoid([0.0064, 0.0022, 0.005], [0, 0.0073, 0.0112], SHIELD, [10, 6]));
  parts.push(ellipsoid([0.0036, 0.0028, 0.0034], [0, 0.0042, 0.0168], SEAM, [8, 6]));
  // Legs: hip, knee, foot. Tripod A = left front, right middle, left hind (+1); B the others (-1).
  const legs: Array<[number, number, V3, V3, V3]> = [
    // [side, tripod, hip, knee, foot] for the left side; mirrored for the right.
    [1, 1, [0.0045, 0.004, 0.009], [0.0105, 0.0066, 0.0135], [0.0125, 0.0004, 0.0215]],
    [1, -1, [0.005, 0.0038, 0.002], [0.0125, 0.0064, 0.0005], [0.0158, 0.0004, -0.005]],
    [1, 1, [0.0046, 0.0036, -0.005], [0.0115, 0.0064, -0.012], [0.0142, 0.0004, -0.0265]],
  ];
  for (const [, tri, hip, knee, foot] of legs) {
    for (const s of [1, -1]) {
      const h: V3 = [hip[0] * s, hip[1], hip[2]];
      const k: V3 = [knee[0] * s, knee[1], knee[2]];
      const f: V3 = [foot[0] * s, foot[1], foot[2]];
      const w = tri * s;
      parts.push(rod(h, k, 0.0011, 0.0009, LEG, [h[0], h[1], h[2], w]));
      parts.push(rod(k, f, 0.0007, 0.00035, LEG, [h[0], h[1], h[2], w]));
    }
  }
  // Antennae: two segments each, out and up, then curving back down; they sway gently with the gait.
  for (const s of [1, -1]) {
    const base: V3 = [0.0018 * s, 0.0058, 0.0195];
    const mid: V3 = [0.0075 * s, 0.0105, 0.0335];
    const tip: V3 = [0.0145 * s, 0.006, 0.0475];
    parts.push(rod(base, mid, 0.0007, 0.0006, SEAM, [base[0], base[1], base[2], 0.25 * s]));
    parts.push(rod(mid, tip, 0.0006, 0.00035, SEAM, [base[0], base[1], base[2], 0.25 * s]));
    // Cerci at the tail.
    parts.push(rod([0.002 * s, 0.004, -0.0175], [0.0042 * s, 0.0042, -0.0215], 0.0006, 0.0003, LEG, [0, 0, 0, 0]));
  }
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('roach geometry merge failed');
  g.computeBoundingSphere();
  return g;
}

// ---- The set ------------------------------------------------------------------------------------------------------------

interface ZoneRun {
  world: RoachWorld;
  roaches: Roach[];
}

export interface CreatureProbe {
  on: boolean;
  share: number;
  reduced: boolean;
  t: number | null;
  draws: number;
  moths: { authored: number; drawn: number; swarms: Array<{ id: string; at: V3; authored: number; drawn: number }>; list: Array<{ swarm: string; pos: V3; bright: number }> };
  roaches: {
    authored: number;
    drawn: number;
    list: Array<{ id: string; zone: string; pos: V3; state: string; speed: number; heading: number; run: number; drawn: boolean }>;
  };
  sounds: { skitter: number; flutter: number };
  ms: number;
  maxMs: number;
}

export class CreatureSet {
  readonly root: THREE.Object3D;
  readonly moths: THREE.Points | null = null;
  readonly roachMesh: THREE.InstancedMesh | null = null;
  readonly swarms: MothSwarmSpec[];
  readonly zones: ZoneRun[];
  private readonly mothMat: THREE.ShaderMaterial | null = null;
  private readonly roachMat: THREE.MeshStandardMaterial | null = null;
  private readonly gaitAttr: THREE.InstancedBufferAttribute | null = null;
  private readonly unskip: Array<() => void> = [];
  private lastT: number | null = null;
  private readonly flutterSlot = new Map<string, number>();
  private share = 1;
  private reduced = false;
  readonly soundCount = { skitter: 0, flutter: 0 };
  ms = 0;
  maxMs = 0;
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly v = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly bufSize = new THREE.Vector2();

  constructor(root: THREE.Object3D, spec: CreatureSpec, colliders: readonly FootCollider[]) {
    this.root = root;
    this.swarms = (spec.moths ?? []).filter((s) => s.count > 0);
    // ---- Moths: one Points draw for every swarm of the region.
    const nMoths = this.swarms.reduce((a, s) => a + s.count, 0);
    if (nMoths > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nMoths * 3), 3).setUsage(THREE.DynamicDrawUsage));
      for (const [k, n] of [['aBright', 1], ['aFlap', 1], ['aRoll', 1], ['aSize', 1]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(nMoths * n), n).setUsage(THREE.DynamicDrawUsage));
      g.setDrawRange(0, 0);
      // Dusty brown grey wings in the lamp's light (never a pure white).
      const lit = new THREE.Color(this.swarms[0]?.lit ?? 0xffe3b8).multiply(MOTH_DUST).multiplyScalar(MOTH_LIT_GAIN);
      const mat = new THREE.ShaderMaterial({
        name: 'creatures_moth',
        uniforms: { uScale: { value: 500 }, uLit: { value: lit }, uDim: { value: new THREE.Color(MOTH_DIM_COLOR) } },
        vertexShader: MOTH_VERT,
        fragmentShader: MOTH_FRAG,
        transparent: true,
        depthWrite: false,
        fog: false,
      });
      const pts = new THREE.Points(g, mat);
      pts.name = 'creatures:moths';
      pts.frustumCulled = false;
      pts.renderOrder = 2;
      pts.userData['reflectCard'] = false;
      // Point size in px per meter at 1 m: from the camera and drawing buffer of the pass that draws it.
      pts.onBeforeRender = (renderer, _scene, camera) => {
        const cam = camera as THREE.PerspectiveCamera;
        if (!cam.isPerspectiveCamera) return;
        renderer.getDrawingBufferSize(this.bufSize);
        mat.uniforms['uScale']!.value = this.bufSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
      };
      root.add(pts);
      this.unskip.push(skipInReflections(pts));
      this.moths = pts;
      this.mothMat = mat;
    }
    // ---- Cockroaches: one instanced draw for every zone.
    const zones: ZoneRun[] = [];
    for (const z of spec.roaches ?? []) {
      const world: RoachWorld = { zone: z, blocks: floorFootprint(colliders, z.y) };
      zones.push({ world, roaches: spawnRoaches(world) });
    }
    this.zones = zones;
    const nRoach = zones.reduce((a, z) => a + z.roaches.length, 0);
    if (nRoach > 0) {
      const g = roachGeometry();
      const gait = new THREE.InstancedBufferAttribute(new Float32Array(nRoach), 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aGait', gait);
      const mat = new THREE.MeshStandardMaterial({ name: 'creatures_roach', vertexColors: true, roughness: 0.32, metalness: 0.08 });
      useRoachGait(mat);
      const mesh = new THREE.InstancedMesh(g, mat, nRoach);
      mesh.name = 'creatures:roaches';
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.userData['reflectCard'] = false;
      root.add(mesh);
      this.unskip.push(skipInReflections(mesh));
      this.roachMesh = mesh;
      this.roachMat = mat;
      this.gaitAttr = gait;
    }
    this.update(0, { threats: [], share: 1, reduced: false });
    this.lastT = null;
  }

  get hasRoaches(): boolean {
    return this.roachMesh !== null;
  }

  /** Steps the creatures to time `t` (s, the region's visual clock). Returns the sounds this step made. */
  update(t: number, f: CreatureFrame): CreatureSound[] {
    const t0 = performance.now();
    const sounds: CreatureSound[] = [];
    const share = creatureDebug.share ?? f.share;
    const reduced = creatureDebug.reduced ?? f.reduced;
    this.share = share;
    this.reduced = reduced;
    // A clock that goes back (a held clock moved earlier, a new run) is a new start: no time passes.
    const dt = this.lastT === null || t < this.lastT ? 0 : Math.min(0.25, t - this.lastT);
    const prevT = this.lastT;
    this.lastT = t;
    const on = creatureDebug.on;
    if (this.moths) this.moths.visible = on;
    if (this.roachMesh) this.roachMesh.visible = on;
    // ---- Moths.
    if (this.moths) {
      const g = this.moths.geometry;
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const br = g.getAttribute('aBright') as THREE.BufferAttribute;
      const fl = g.getAttribute('aFlap') as THREE.BufferAttribute;
      const ro = g.getAttribute('aRoll') as THREE.BufferAttribute;
      const sz = g.getAttribute('aSize') as THREE.BufferAttribute;
      let n = 0;
      for (const s of this.swarms) {
        const k = creatureCount(s.count, share);
        for (let i = 0; i < k; i++) {
          const m = mothAt(s, i, t, reduced);
          pos.setXYZ(n, m.pos[0], m.pos[1], m.pos[2]);
          br.setX(n, m.bright);
          fl.setX(n, m.flap);
          ro.setX(n, m.roll);
          sz.setX(n, (s.size ?? MOTH_SIZE) * (0.8 + 0.4 * hash01(creatureSeed(s.id), 900 + i)));
          n++;
        }
        // A flutter now and then (on the clock's time slots, so a held clock makes none).
        const slot = Math.floor(t / FLUTTER_SLOT);
        const last = this.flutterSlot.get(s.id);
        this.flutterSlot.set(s.id, slot);
        if (k > 0 && prevT !== null && dt > 0 && last !== undefined && slot !== last && flutterIn(s.id, slot)) {
          sounds.push({ kind: 'flutter', pos: [s.at[0], s.at[1] - 0.05, s.at[2]], from: s.id });
        }
      }
      g.setDrawRange(0, n);
      for (const a of [pos, br, fl, ro, sz]) a.needsUpdate = true;
    }
    // ---- Cockroaches.
    if (this.roachMesh && this.gaitAttr) {
      let n = 0;
      for (const z of this.zones) {
        const k = Math.min(z.roaches.length, creatureCount(z.world.zone.count, share));
        for (let i = 0; i < z.roaches.length; i++) {
          const r = z.roaches[i] as Roach;
          if (i >= k) continue;
          if (dt > 0) {
            const snd = stepRoach(z.world, r, dt, f.threats, { reduced });
            if (snd) sounds.push(snd);
          }
          const s = 0.88 + 0.24 * hash01(creatureSeed(r.id), 1);
          this.q.setFromAxisAngle(this.up, r.heading);
          this.m4.compose(this.v.set(r.x, r.y, r.z), this.q, this.sc.set(s, s, s));
          this.roachMesh.setMatrixAt(n, this.m4);
          this.gaitAttr.setX(n, r.gait);
          n++;
        }
      }
      this.roachMesh.count = n;
      this.roachMesh.instanceMatrix.needsUpdate = true;
      this.gaitAttr.needsUpdate = true;
    }
    for (const s of sounds) this.soundCount[s.kind]++;
    this.ms = performance.now() - t0;
    this.maxMs = Math.max(this.maxMs, this.ms);
    return sounds;
  }

  /** Debug staging: puts a cockroach at (x, z) facing `heading`, resting (it scatters as soon as a threat is in range). */
  place(id: string, at: [number, number], heading = 0): boolean {
    for (const z of this.zones) {
      const r = z.roaches.find((x) => x.id === id);
      if (!r) continue;
      // Never into a collider's footprint (the same rule the walk keeps).
      if (!roachFree(z.world, at[0], at[1])) return false;
      r.x = at[0];
      r.z = at[1];
      r.heading = heading;
      r.state = 'pause';
      r.timer = 30;
      r.speed = 0;
      r.run = 0;
      return true;
    }
    return false;
  }

  /** Debug: whether a cockroach could stand at (x, z) in each zone, and the footprints that block it there. */
  freeAt(at: [number, number]): Array<{ zone: string; free: boolean; blocks: Footprint[] }> {
    return this.zones.map((z) => ({ zone: z.world.zone.id, free: roachFree(z.world, at[0], at[1]), blocks: z.world.blocks.filter((f) => footprintHit(f, at[0], at[1], 0.05)) }));
  }

  probe(): CreatureProbe {
    const swarms = this.swarms.map((s) => ({ id: s.id, at: s.at, authored: s.count, drawn: creatureCount(s.count, this.share) }));
    const mothList: CreatureProbe['moths']['list'] = [];
    for (const s of this.swarms) {
      const k = creatureCount(s.count, this.share);
      for (let i = 0; i < k; i++) {
        const m = mothAt(s, i, this.lastT ?? 0, this.reduced);
        mothList.push({ swarm: s.id, pos: [r3(m.pos[0]), r3(m.pos[1]), r3(m.pos[2])], bright: r3(m.bright) });
      }
    }
    const list: CreatureProbe['roaches']['list'] = [];
    let drawnR = 0;
    for (const z of this.zones) {
      const k = Math.min(z.roaches.length, creatureCount(z.world.zone.count, this.share));
      z.roaches.forEach((r, i) => {
        if (i < k) drawnR++;
        list.push({ id: r.id, zone: r.zone, pos: [r3(r.x), r3(r.y), r3(r.z)], state: r.state, speed: r3(r.speed), heading: r3(r.heading), run: r3(r.run), drawn: i < k });
      });
    }
    return {
      on: creatureDebug.on,
      share: this.share,
      reduced: this.reduced,
      t: this.lastT,
      draws: (this.moths ? 1 : 0) + (this.roachMesh ? 1 : 0),
      moths: { authored: swarms.reduce((a, s) => a + s.authored, 0), drawn: swarms.reduce((a, s) => a + s.drawn, 0), swarms, list: mothList },
      roaches: { authored: this.zones.reduce((a, z) => a + z.world.zone.count, 0), drawn: drawnR, list },
      sounds: { ...this.soundCount },
      ms: Math.round(this.ms * 1000) / 1000,
      maxMs: Math.round(this.maxMs * 1000) / 1000,
    };
  }

  dispose(): void {
    for (const u of this.unskip) u();
    this.moths?.geometry.dispose();
    this.mothMat?.dispose();
    this.roachMesh?.geometry.dispose();
    this.roachMat?.dispose();
    this.roachMesh?.dispose();
    this.moths?.removeFromParent();
    this.roachMesh?.removeFromParent();
  }
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;

const byRoot = new WeakMap<THREE.Object3D, CreatureSet>();

/** The creature set built for a region root, or null. */
export function creaturesOf(root: THREE.Object3D): CreatureSet | null {
  return byRoot.get(root) ?? null;
}

/** Builds the creatures of every region that authors them (RegionRuntime.addBuildHook). */
export function createCreatureHook(): RegionBuildHook {
  return (job) => {
    const b = job.built;
    const spec = b.creatures;
    if (!spec || ((spec.moths?.length ?? 0) === 0 && (spec.roaches?.length ?? 0) === 0)) return;
    const set = new CreatureSet(b.root, spec, b.colliders as readonly FootCollider[]);
    byRoot.set(b.root, set);
    const prevDispose = b.dispose.bind(b);
    b.dispose = () => {
      byRoot.delete(b.root);
      set.dispose();
      prevDispose();
    };
  };
}
