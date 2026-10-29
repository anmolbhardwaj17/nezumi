import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { LightSource } from '../../systems/light';
import type { Cosmetic } from '../rat/ratModel';
import { CAMP } from './camp';

/**
 * P5-006 the sentry's lighter lamp (GAME.md "Chapter 4 systems", Dobu-kai camp stealth): what it wears and the light it throws.
 *
 * The look, built in code: a lookout bandana (a broad murky olive strap round the brow, the Dobu-kai colour) with a mini lighter
 * lashed along the crown, a bottle cap bent into a reflector at its front, and the flame in the cap. It rides the head socket,
 * so the lamp points where the sentry looks.
 *
 * The light: one spot light per sentry (25 degree cone, 7 m, no shadow, the STYLE_BIBLE carrier rule), taken from a pool the
 * region builds under its root at intensity 0 (`addSentryLamps`), so the load's warm up compiles it; a sentry spawned where none
 * is left makes its own (one recompile, labs only). It is registered with the region's stealth light model as a live spot
 * source (`LightSource`: its intensity, position and direction read live), so the light gem and every perceiver read the pool.
 */
export const SENTRY_LAMP_TAG = 'sentryLamp';

/** The spot light starts this far (m) down the beam from the lens: past the sentry's snout. */
export const SENTRY_LIGHT_AHEAD = 0.14;

const makeLight = (name: string): THREE.SpotLight => {
  const L = CAMP.lamp;
  const l = new THREE.SpotLight(L.color, 0, L.range, L.angle, L.penumbra, L.decay);
  l.name = name;
  l.castShadow = false;
  // Not a region light: the sentry registers it as a moving stealth source itself.
  l.userData['noLight'] = true;
  l.userData[SENTRY_LAMP_TAG] = true;
  l.target.name = `${name}_target`;
  return l;
};

/** Builds `n` pooled sentry lamp lights under a region's root (intensity 0, shown: the warm up compiles them). */
export function addSentryLamps(root: THREE.Object3D, n: number): THREE.SpotLight[] {
  const out: THREE.SpotLight[] = [];
  for (let i = 0; i < n; i++) {
    const l = makeLight(`sentry_lamp_${i}`);
    l.position.set(0, -50, 0);
    l.target.position.set(0, -51, 0);
    root.add(l, l.target);
    out.push(l);
  }
  return out;
}

/** The pooled sentry lamps a built region made. */
export function findSentryLamps(root: THREE.Object3D): THREE.SpotLight[] {
  const out: THREE.SpotLight[] = [];
  root.traverse((o) => {
    if ((o as THREE.SpotLight).isSpotLight && o.userData[SENTRY_LAMP_TAG] === true) out.push(o as THREE.SpotLight);
  });
  return out;
}

/** The pool of one region's sentry lamps (owned by `RivalSystem`). */
export class SentryLampPool {
  private readonly free: THREE.SpotLight[];
  private readonly made: THREE.SpotLight[] = [];

  constructor(
    private readonly scene: THREE.Object3D,
    pooled: readonly THREE.SpotLight[],
  ) {
    this.free = [...pooled];
  }

  take(): THREE.SpotLight {
    const l = this.free.shift();
    if (l) return l;
    const m = makeLight(`sentry_lamp_extra_${this.made.length}`);
    this.scene.add(m, m.target);
    this.made.push(m);
    return m;
  }

  give(l: THREE.SpotLight): void {
    l.intensity = 0;
    if (!this.free.includes(l)) this.free.push(l);
  }

  dispose(): void {
    for (const l of this.made) {
      l.removeFromParent();
      l.target.removeFromParent();
      l.dispose();
    }
    this.made.length = 0;
    this.free.length = 0;
  }
}

/** The lookout's headgear: the cosmetic for the head socket and the flame's material and point (the lens). */
export interface SentryHeadgear {
  cosmetic: Cosmetic;
  flame: THREE.MeshStandardMaterial;
  /** The flame's middle (the light's lens), in the socket's frame. */
  lens: THREE.Object3D;
}

/**
 * The lookout bandana and the lighter lamp for the head socket (socket frame: x right, y up, z forward; cut for scale 1 and
 * scaled with the rat). The strap follows the LED bead's cut (it sits round the brow behind the eyes); the lighter lies on the
 * crown, its striker wheel at the front inside the reflector cap.
 */
export function makeSentryHeadgear(): SentryHeadgear {
  const g = new THREE.Group();
  g.name = 'cosmetic:sentryLamp';
  const own: Array<{ dispose(): void }> = [];
  const olive = new THREE.MeshStandardMaterial({ color: 0x6e6c38, roughness: 0.85, side: THREE.DoubleSide });
  const strapGeo = new THREE.CylinderGeometry(1, 1.04, 0.0066, 18, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
  strapGeo.scale(0.0172, 1, 0.0218);
  const strap = new THREE.Mesh(strapGeo, olive);
  strap.position.set(0, -0.0058, 0.0012);
  strap.rotation.x = -0.3;
  g.add(strap);
  // The knot on the nape and two short tails.
  const knotGeo = new THREE.SphereGeometry(0.0034, 10, 8);
  knotGeo.scale(1.2, 0.9, 0.9);
  const knot = new THREE.Mesh(knotGeo, olive);
  knot.position.set(0, -0.0072, -0.0185);
  g.add(knot);
  const tailGeo = new THREE.BoxGeometry(0.0034, 0.0009, 0.011);
  for (const sx of [-1, 1]) {
    const t = new THREE.Mesh(tailGeo, olive);
    t.position.set(sx * 0.0022, -0.0098, -0.0232);
    t.rotation.set(0.55, sx * 0.3, sx * 0.2);
    g.add(t);
  }
  own.push(olive, strapGeo, knotGeo, tailGeo);

  // The lighter: a translucent orange plastic body lying fore and aft on the crown, a steel hood at its front end.
  const lamp = new THREE.Group();
  lamp.position.set(0, 0.0012, 0.0035);
  lamp.rotation.x = -0.12;
  g.add(lamp);
  const plastic = new THREE.MeshStandardMaterial({ color: 0xd9641e, roughness: 0.32, metalness: 0.0 });
  const bodyGeo = new THREE.BoxGeometry(0.0085, 0.0052, 0.024, 2, 1, 3);
  const body = new THREE.Mesh(bodyGeo, plastic);
  body.position.set(0, 0.0026, -0.002);
  lamp.add(body);
  const steel = new THREE.MeshStandardMaterial({ color: 0xb4b8bf, roughness: 0.35, metalness: 0.85 });
  const hoodGeo = new THREE.BoxGeometry(0.0088, 0.0058, 0.0055);
  const hood = new THREE.Mesh(hoodGeo, steel);
  hood.position.set(0, 0.0029, 0.0122);
  lamp.add(hood);
  // A wrap of olive twine holding it to the strap.
  const twineGeo = new THREE.TorusGeometry(0.0058, 0.0007, 5, 14);
  twineGeo.scale(1, 0.72, 1);
  const twine = new THREE.Mesh(twineGeo, olive);
  twine.rotation.y = Math.PI / 2;
  twine.position.set(0, 0.0012, -0.004);
  lamp.add(twine);
  // The reflector: a crown bottle cap (pleated rim) facing forward round the flame.
  const capMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.22, metalness: 0.9, side: THREE.DoubleSide });
  const capGeo = new THREE.CylinderGeometry(0.0078, 0.0052, 0.0034, 21, 1, true);
  const pos = capGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    // Crimp the rim: 21 pleats on the wide end.
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = pos.getY(i);
    if (y > 0) {
      const a = Math.atan2(z, x);
      const k = 1 + 0.07 * Math.cos(a * 21);
      pos.setX(i, x * k);
      pos.setZ(i, z * k);
    }
  }
  capGeo.computeVertexNormals();
  capGeo.rotateX(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, capMat);
  cap.position.set(0, 0.0034, 0.0162);
  lamp.add(cap);
  const backGeo = new THREE.CircleGeometry(0.0052, 16);
  const back = new THREE.Mesh(backGeo, capMat);
  back.position.set(0, 0.0034, 0.0146);
  lamp.add(back);
  // The flame: a small teardrop, emissive (driven by the flicker).
  const flame = new THREE.MeshStandardMaterial({ color: 0x3a1a06, emissive: 0xffa040, emissiveIntensity: 5, roughness: 0.6 });
  const flameGeo = new THREE.SphereGeometry(0.0022, 10, 8);
  flameGeo.scale(0.8, 1.5, 0.8);
  flameGeo.translate(0, 0.0012, 0);
  const fl = new THREE.Mesh(flameGeo, flame);
  fl.position.set(0, 0.0036, 0.0158);
  fl.castShadow = false;
  lamp.add(fl);
  const lens = new THREE.Object3D();
  lens.name = 'sentry_lens';
  lens.position.set(0, 0.0045, 0.0165);
  lamp.add(lens);
  own.push(plastic, bodyGeo, steel, hoodGeo, twineGeo, capMat, capGeo, backGeo, flame, flameGeo);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o !== fl) (o as THREE.Mesh).castShadow = true;
  });
  return { cosmetic: { object: g, dispose: () => own.forEach((d) => d.dispose()) }, flame, lens };
}

/**
 * One sentry's lamp: the pooled spot light it drives and the stealth source it registered. `aim` (sim step) sets where the beam
 * points and how bright the flame is; `draw` (render frame) puts the light on the drawn lens.
 */
export class SentryLampLight {
  readonly source: LightSource;
  private factor = 0;
  private readonly unregister: () => void;
  private readonly tmp = new THREE.Vector3();

  constructor(
    readonly light: THREE.SpotLight,
    id: string,
    register: ((src: LightSource) => () => void) | null,
  ) {
    const self = this;
    const pos: Vec3Tuple = [0, -50, 0];
    const dir: Vec3Tuple = [0, -1, 0];
    this.source = {
      kind: 'spot',
      pos,
      dir,
      get intensity(): number {
        return CAMP.lamp.intensity * self.factor;
      },
      distance: CAMP.lamp.range,
      decay: CAMP.lamp.decay,
      angle: CAMP.lamp.angle,
      penumbra: CAMP.lamp.penumbra,
      id: `lamp:${id}`,
    };
    this.unregister = register ? register(this.source) : () => undefined;
    light.visible = true;
  }

  /**
   * Sim step: the lens (world), the beam's direction (unit) and the flame's strength (0 out, about 1 lit). The light itself
   * starts `SENTRY_LIGHT_AHEAD` m down the beam, past the sentry's own snout (the cone would flood the face otherwise).
   */
  aim(lens: Vec3Tuple, dir: Vec3Tuple, factor: number): void {
    this.factor = Math.max(0, factor);
    const p = this.source.pos;
    p[0] = lens[0] + dir[0] * SENTRY_LIGHT_AHEAD;
    p[1] = lens[1] + dir[1] * SENTRY_LIGHT_AHEAD;
    p[2] = lens[2] + dir[2] * SENTRY_LIGHT_AHEAD;
    const d = this.source.dir as Vec3Tuple;
    d[0] = dir[0];
    d[1] = dir[1];
    d[2] = dir[2];
  }

  /** Render frame: the light sits on the drawn lens (past the snout) and points along the beam. */
  draw(lens: THREE.Vector3): void {
    const d = this.source.dir as Vec3Tuple;
    const a = SENTRY_LIGHT_AHEAD;
    this.light.position.set(lens.x + d[0] * a, lens.y + d[1] * a, lens.z + d[2] * a);
    this.tmp.set(lens.x + d[0] * 3, lens.y + d[1] * 3, lens.z + d[2] * 3);
    this.light.target.position.copy(this.tmp);
    this.light.intensity = CAMP.lamp.intensity * this.factor;
    this.light.updateMatrixWorld();
    this.light.target.updateMatrixWorld();
  }

  get strength(): number {
    return this.factor;
  }

  dispose(): void {
    this.unregister();
    this.light.intensity = 0;
  }
}
