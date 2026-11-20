import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { GONZO } from './tuning';

/**
 * P5-025 Gonzo's world effects, drawn from his state each frame (no sim here):
 * - the charge line: a red strip of chevrons on the floor along the run, from his nose to the first wall (the 0.9 s tell);
 * - the slam: a red reach ring (1.2 m) with a faint red floor fill through the raised paw, then a wide bright shock ring
 *   running out from the paw (P7-141: a band about 15% of its radius with a soft trail, so it reads on brick at play distance);
 * - the junk: a crushed drink can in his right paw (P7-141: a full size can, 7 cm across, with a bright red band), then on
 *   its arc, and its shadow (0.4 m) growing on the floor at the spot.
 *
 * All are hidden until used. `parts` lists every mesh for a program warm up (`RenderSystem.holdPrograms`: `renderer.compile`
 * skips a hidden group, so the meshes are compiled on their own; P5-069).
 */
export const GONZO_FX_LOOK = {
  red: 0xe2382b,
  /** P7-141: a hot near white yellow (the old 0xffb35c line was lost on the brick). */
  ring: 0xffe08a,
  lift: 0.006,
  shadow: 0x05060a,
} as const;

/** A chevron strip texture (32 x 32, alpha only in the red channel's use: white pattern, repeated along the run). */
function chevronTexture(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // A chevron pointing +v (along the run): a band where y - |x - 16| sits in a window; soft side edges.
      const u = x - (n - 1) / 2;
      const v = (y + Math.abs(u) * 0.9) % n;
      const band = v > 6 && v < 17 ? 1 : 0.35;
      const edge = Math.max(0, Math.min(1, (n / 2 - Math.abs(u)) / 3));
      const a = Math.round(255 * band * edge);
      const i = (y * n + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = a;
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * A radial alpha texture for a unit disc (`CircleGeometry` UVs run 0..1 across it): alpha by the distance from the centre
 * `f(r)` (r 0 at the centre, 1 at the rim), white, so the material's colour shows.
 */
function radialTexture(f: (r: number) => number): THREE.DataTexture {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2;
      const i = (y * n + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, r > 1 ? 0 : f(r))));
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** P7-141: the slam's reach: a solid red rim (the last 7% of the radius) over a faint red fill of the danger floor. */
const REACH_ALPHA = (r: number): number => Math.max(0.11 * smooth(0, 0.6, r), smooth(0.9, 0.935, r) * (1 - smooth(0.985, 1, r)));
/** P7-141: the running shock ring: a bright leading band (the outer 14%) with a soft trail inward, clear in the middle. */
const SHOCK_ALPHA = (r: number): number => Math.max(smooth(0.8, 0.88, r) * (1 - smooth(0.975, 1, r)), 0.2 * smooth(0.5, 0.86, r) * (1 - smooth(0.88, 0.95, r)));

/** A crushed drink can, one mesh: silver ends, a red band, dented (vertex colours). P7-141: full size (was 4 cm across). */
function canGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.033, 0.035, 0.09, 12, 4);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // A crush dent on one side and a slight twist.
    const a = Math.atan2(z, x);
    const dent = 1 - 0.28 * Math.max(0, Math.cos(a - 0.6)) * (1 - Math.abs(y) / 0.045);
    pos.setXYZ(i, x * dent, y * (0.92 + 0.08 * Math.cos(a * 3)), z * dent);
    const band = Math.abs(y) < 0.03;
    col[i * 3] = band ? 0.86 : 0.78;
    col[i * 3 + 1] = band ? 0.1 : 0.8;
    col[i * 3 + 2] = band ? 0.08 : 0.82;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export class GonzoFx {
  readonly root = new THREE.Group();
  readonly parts: readonly THREE.Mesh[];
  private readonly line: THREE.Mesh;
  private readonly lineMat: THREE.MeshBasicMaterial;
  private readonly reach: THREE.Mesh;
  private readonly reachMat: THREE.MeshBasicMaterial;
  private readonly ring: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  readonly junk: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly shadowRim: THREE.Mesh;
  private readonly rimMat: THREE.MeshBasicMaterial;
  private readonly lineGroup = new THREE.Group();
  private readonly ringGroup = new THREE.Group();
  private readonly junkGroup = new THREE.Group();
  private readonly shadowGroup = new THREE.Group();
  private readonly tex: THREE.DataTexture;
  private readonly reachTex: THREE.DataTexture;
  private readonly shockTex: THREE.DataTexture;
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  /** What is drawn now (debug, the frame checks). */
  readonly shown = { line: 0, reach: false, ring: 0, junk: false, shadow: 0 };

  /** P7-147: `markY` the height a floor mark lies at over a point (the arena's drawn water), null for the point's own. */
  constructor(
    scene: THREE.Object3D,
    private readonly markY: ((at: Vec3Tuple) => number) | null = null,
  ) {
    this.root.name = 'gonzo_fx';
    this.tex = chevronTexture();
    const flat = (geo: THREE.BufferGeometry, mat: THREE.MeshBasicMaterial, order: number): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = order;
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.userData['noOcclude'] = true;
      this.geos.push(geo);
      this.mats.push(mat);
      return m;
    };
    const basic = (color: number, map?: THREE.Texture): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...(map ? { map } : {}) });
    // The charge line: a unit strip along +z from its origin (scaled to the run's length and the line's width).
    const lineGeo = new THREE.PlaneGeometry(1, 1);
    lineGeo.translate(0, 0.5, 0);
    this.lineMat = basic(GONZO_FX_LOOK.red, this.tex);
    this.line = flat(lineGeo, this.lineMat, 3);
    this.lineGroup.add(this.line);
    // The slam's reach (a red rim over a faint fill) and the running shock ring (bright band, soft trail), unit radius discs
    // with radial alpha textures (P7-141: one mesh each, as before).
    this.reachTex = radialTexture(REACH_ALPHA);
    this.shockTex = radialTexture(SHOCK_ALPHA);
    this.reachMat = basic(GONZO_FX_LOOK.red, this.reachTex);
    this.reach = flat(new THREE.CircleGeometry(1, 72), this.reachMat, 3);
    this.ringMat = basic(GONZO_FX_LOOK.ring, this.shockTex);
    this.ring = flat(new THREE.CircleGeometry(1, 72), this.ringMat, 4);
    this.ringGroup.add(this.reach, this.ring);
    // The junk can (lit) and its shadow on the floor with a red rim.
    // P7-141: a touch of its own light so the red band and the silver read against the dark drains in flight.
    const canMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.55, emissive: 0x2a1410, emissiveIntensity: 1 });
    const canGeo = canGeometry();
    this.geos.push(canGeo);
    this.mats.push(canMat);
    this.junk = new THREE.Mesh(canGeo, canMat);
    this.junk.castShadow = false;
    this.junk.frustumCulled = false;
    this.junkGroup.add(this.junk);
    this.shadowMat = new THREE.MeshBasicMaterial({ color: GONZO_FX_LOOK.shadow, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.shadow = flat(new THREE.CircleGeometry(0.5, 40), this.shadowMat, 3);
    this.rimMat = basic(GONZO_FX_LOOK.red);
    this.shadowRim = flat(new THREE.RingGeometry(0.44, 0.5, 48), this.rimMat, 4);
    this.shadowGroup.add(this.shadow, this.shadowRim);
    for (const g of [this.lineGroup, this.ringGroup, this.junkGroup, this.shadowGroup]) {
      g.visible = false;
      this.root.add(g);
    }
    this.parts = [this.line, this.reach, this.ring, this.junk, this.shadow, this.shadowRim];
    scene.add(this.root);
  }

  private y(at: Vec3Tuple): number {
    return this.markY ? this.markY(at) : at[1];
  }

  /** The charge line from `from` (feet height) along `yaw`, `len` m, at strength `k` (0 hides it). */
  setLine(from: Vec3Tuple | null, yaw: number, len: number, k: number, pulse: number): void {
    const on = !!from && k > 0.001 && len > 0.05;
    this.lineGroup.visible = on;
    this.shown.line = on ? Number(len.toFixed(2)) : 0;
    if (!on || !from) return;
    this.lineGroup.position.set(from[0], this.y(from) + GONZO_FX_LOOK.lift, from[2]);
    this.lineGroup.rotation.set(0, yaw, 0);
    this.line.scale.set(GONZO.charge.lineWidth, len, 1);
    // Chevrons about one every 0.18 m, crawling forward along the run.
    this.tex.repeat.set(1, len / 0.18);
    this.tex.offset.set(0, -pulse * 0.6);
    this.lineMat.opacity = 0.85 * k;
  }

  /** The slam: the reach ring (`reach` 0..1 strength) and the running ring (`radius`, `k` strength) round `at`. */
  setSlam(at: Vec3Tuple | null, reach: number, radius: number, k: number): void {
    const on = !!at && (reach > 0.001 || (radius > 0 && k > 0.001));
    this.ringGroup.visible = on;
    this.shown.reach = on && reach > 0.001;
    this.shown.ring = on && k > 0.001 ? Number(radius.toFixed(2)) : 0;
    if (!on || !at) return;
    this.ringGroup.position.set(at[0], this.y(at) + GONZO_FX_LOOK.lift, at[2]);
    this.reach.visible = reach > 0.001;
    this.reach.scale.setScalar(GONZO.slam.ring);
    this.reachMat.opacity = 0.9 * reach;
    this.ring.visible = radius > 0 && k > 0.001;
    this.ring.scale.setScalar(Math.max(0.05, radius));
    this.ringMat.opacity = Math.min(1, 1.1 * k);
  }

  /** The junk can at `at` (null hides it), turned by `spin` rad. */
  setJunk(at: Vec3Tuple | null, spin: number): void {
    this.junkGroup.visible = at !== null;
    this.shown.junk = at !== null;
    if (!at) return;
    this.junk.position.set(at[0], at[1], at[2]);
    this.junk.rotation.set(spin, spin * 0.6, 0.4);
  }

  /** The junk's shadow at the spot (`k` 0..1 over its flight: it grows and darkens), null hides it. */
  setShadow(at: Vec3Tuple | null, k: number): void {
    const on = at !== null && k > 0.001;
    this.shadowGroup.visible = on;
    this.shown.shadow = on ? Number(k.toFixed(2)) : 0;
    if (!on || !at) return;
    this.shadowGroup.position.set(at[0], this.y(at) + GONZO_FX_LOOK.lift, at[2]);
    const s = GONZO.throwJunk.shadow * (0.55 + 0.45 * k);
    this.shadowGroup.scale.set(s, s, s);
    this.shadowMat.opacity = 0.2 + 0.45 * k;
    this.rimMat.opacity = 0.35 + 0.5 * k;
  }

  hideAll(): void {
    this.setLine(null, 0, 0, 0, 0);
    this.setSlam(null, 0, 0, 0);
    this.setJunk(null, 0);
    this.setShadow(null, 0);
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.tex.dispose();
    this.reachTex.dispose();
    this.shockTex.dispose();
  }
}
