import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../core/events';

/**
 * P6-028 Shiro's world effects, drawn from his state (no sim here), 4 draw calls at most:
 * - the landing ring: one flat mesh on the floor at the pounce's landing, an ice white rim with a soft fill that tightens over the tell (P6-032: red went under the neon's red floor);
 * - the swipe's arc (P6-031): one flat fan on the floor before him, the arc his paw sweeps, that fills from his feet over the tell. It reads from the front, where the raised paw
 *   does not;
 * - water: one Points cloud, the spray of the wet dog shake, or the burst off the steel in a slam;
 * - the bell he leaves: brass, its ring and the twist of paper, one mesh with vertex colours, on the floor where it fell.
 *
 * All are hidden until used. `parts` lists every mesh for a program warm up (`renderer.compile` skips a hidden group).
 */
export const SHIRO_FX_LOOK = { ring: 0xeaf4ff, arc: 0xffdca6, lift: 0.006, drops: 40, drop: 0.009, water: 0xdbe6ee } as const;

/** The ring's texture (64 x 64, alpha only): a soft fill rising to a hard rim. */
function ringTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x - (n - 1) / 2, y - (n - 1) / 2) / (n / 2);
      const rim = r > 0.86 && r < 0.97 ? 1 : 0;
      const a = r >= 1 ? 0 : Math.max(rim, 0.3 * Math.min(1, r / 0.9));
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * a);
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** P6-037: the bell's glint: a soft four pointed star (additive, RGBA with its brightness in alpha). */
function starTexture(): THREE.DataTexture {
  const N = 48;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N - 0.5;
      const v = (y + 0.5) / N - 0.5;
      const r = Math.hypot(u, v);
      const core = Math.exp(-r * r * 180);
      const star = Math.exp(-Math.abs(u) * 34) * Math.exp(-Math.abs(v) * 10) + Math.exp(-Math.abs(v) * 34) * Math.exp(-Math.abs(u) * 10);
      const edge = Math.max(0, 1 - r / 0.5);
      const a = Math.min(1, (core + 0.55 * star) * edge);
      const i = x + y * N;
      data[i * 4] = 255;
      data[i * 4 + 1] = 255;
      data[i * 4 + 2] = 255;
      data[i * 4 + 3] = Math.round(a * 255);
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** A geometry painted one colour (vertex colours), for the bell's parts. */
function painted(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * The bell resting on the floor (radius `r`): the brass ball with its dark slot, the ring it hung by standing up from the top,
 * and the twist of paper stuffed in the slot, poking out to one side. One merged mesh, vertex colours.
 */
function bellGeometry(r: number): THREE.BufferGeometry {
  const brass = new THREE.Color(0xc99a3e);
  const dark = new THREE.Color(0x2b1d0a);
  const paper = new THREE.Color(0xe6e0cc);
  const body = new THREE.SphereGeometry(r, 14, 10).toNonIndexed();
  const pos = body.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    // The slot: a groove along the front (+z) of the lower half; the rest is brass.
    const slot = pos.getZ(i) > r * 0.55 && Math.abs(pos.getY(i)) < r * 0.2;
    const c = slot ? dark : brass;
    col.set([c.r, c.g, c.b], i * 3);
  }
  body.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // The ring: a torus on the top, standing in the x/y plane.
  const ring = painted(new THREE.TorusGeometry(r * 0.38, r * 0.1, 6, 12).toNonIndexed(), brass.clone().multiplyScalar(1.1));
  ring.translate(0, r * 1.2, 0);
  // The paper: a cone from the slot out along +z, white against the brass.
  const twist = painted(new THREE.ConeGeometry(r * 0.3, r * 1.1, 6).toNonIndexed(), paper);
  twist.rotateX(Math.PI / 2);
  twist.translate(0, 0, r * 1.25);
  const merged = mergeGeometries([body, ring, twist]) ?? body;
  merged.rotateY(-0.5);
  merged.translate(0, r, 0);
  return merged;
}

/** The swipe's fan: `half` rad either side of +z, radius 1 (scale it), rim bright, fill soft, alpha in the vertex colours. */
function arcGeometry(half: number): THREE.BufferGeometry {
  const seg = 18;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  // Rings: the inner edge, the fill's end, the rim's two edges.
  const rings: ReadonlyArray<readonly [number, number]> = [[0.14, 0.2], [0.8, 0.42], [0.82, 1], [1, 1]];
  for (const [r, a] of rings) {
    for (let i = 0; i <= seg; i++) {
      const t = -half + (2 * half * i) / seg;
      pos.push(Math.sin(t) * r, 0, Math.cos(t) * r);
      col.push(a, a, a, a);
    }
  }
  const row = seg + 1;
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < seg; i++) {
      const a = k * row + i;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

export class ShiroFx {
  readonly root = new THREE.Group();
  readonly parts: readonly THREE.Object3D[];
  private readonly ring: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly spray: THREE.Points;
  private readonly sprayGeo: THREE.BufferGeometry;
  private readonly sprayMat: THREE.PointsMaterial;
  private readonly bell: THREE.Mesh;
  private readonly bellGeo: THREE.BufferGeometry;
  private readonly bellMat: THREE.MeshStandardMaterial;
  /** P6-037: the star over the dropped bell in the rescue's bell shot (the bell is about 6 px at 1.5 m): an additive sprite, off until staged. */
  private readonly glint: THREE.Sprite;
  private readonly glintMat: THREE.SpriteMaterial;
  private readonly glintTex: THREE.DataTexture;
  private glintT = -1;
  private readonly tex: THREE.DataTexture;
  private readonly ringGeo: THREE.BufferGeometry;
  private readonly arc: THREE.Mesh;
  private readonly arcMat: THREE.MeshBasicMaterial;
  private readonly arcGeo: THREE.BufferGeometry;
  /** What is drawn now (debug, the frame checks). */
  readonly shown = { ring: 0, arc: 0, spray: 0, bell: false };

  constructor(scene: THREE.Object3D, bellR: number, arcHalf = 1) {
    this.root.name = 'shiro_fx';
    this.tex = ringTexture();
    this.ringGeo = new THREE.PlaneGeometry(2, 2);
    this.ringMat = new THREE.MeshBasicMaterial({ color: SHIRO_FX_LOOK.ring, map: this.tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.ring = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 3;
    this.ring.frustumCulled = false;
    this.ring.userData['noOcclude'] = true;
    this.ring.visible = false;
    this.arcGeo = arcGeometry(arcHalf);
    // A pale amber: the neon paints the whole roof red, and a red arc goes under it.
    this.arcMat = new THREE.MeshBasicMaterial({ color: SHIRO_FX_LOOK.arc, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.arc = new THREE.Mesh(this.arcGeo, this.arcMat);
    this.arc.renderOrder = 3;
    this.arc.frustumCulled = false;
    this.arc.userData['noOcclude'] = true;
    this.arc.visible = false;
    this.sprayGeo = new THREE.BufferGeometry();
    this.sprayGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SHIRO_FX_LOOK.drops * 3), 3));
    this.sprayMat = new THREE.PointsMaterial({ color: SHIRO_FX_LOOK.water, size: SHIRO_FX_LOOK.drop, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    this.spray = new THREE.Points(this.sprayGeo, this.sprayMat);
    this.spray.frustumCulled = false;
    this.spray.userData['noOcclude'] = true;
    this.spray.visible = false;
    // A little over life size: it has to read from the boss camera.
    this.bellGeo = bellGeometry(bellR * 1.5);
    this.bellMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.75, emissive: 0xc08a30, emissiveIntensity: 0.3 });
    this.bell = new THREE.Mesh(this.bellGeo, this.bellMat);
    this.bell.castShadow = false;
    this.bell.visible = false;
    this.glintTex = starTexture();
    this.glintMat = new THREE.SpriteMaterial({ color: 0xffe0a0, map: this.glintTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.glint = new THREE.Sprite(this.glintMat);
    this.glint.scale.setScalar(0.09);
    this.glint.visible = false;
    this.glint.frustumCulled = false;
    this.glint.renderOrder = 4;
    this.glint.userData['noOcclude'] = true;
    this.root.add(this.ring, this.arc, this.spray, this.bell, this.glint);
    this.parts = [this.ring, this.arc, this.spray, this.bell, this.glint];
    scene.add(this.root);
  }

  /** The landing ring at `at`, `r` m across the centre to the rim, strength `k` (0 hides it). */
  setRing(at: Vec3Tuple | null, r: number, k: number): void {
    const on = !!at && k > 0.001;
    this.ring.visible = on;
    this.shown.ring = on ? Number(r.toFixed(2)) : 0;
    if (!on || !at) return;
    this.ring.position.set(at[0], at[1] + SHIRO_FX_LOOK.lift, at[2]);
    this.ring.scale.setScalar(r);
    this.ringMat.opacity = 0.9 * k;
  }

  /** The swipe's arc at his feet `at`, facing `yaw`, `r` m out, strength `k` (0 hides it). */
  setArc(at: Vec3Tuple | null, yaw: number, r: number, k: number): void {
    const on = !!at && k > 0.001;
    this.arc.visible = on;
    this.shown.arc = on ? Number(r.toFixed(2)) : 0;
    if (!on || !at) return;
    this.arc.position.set(at[0], at[1] + SHIRO_FX_LOOK.lift, at[2]);
    this.arc.rotation.y = yaw;
    this.arc.scale.setScalar(r);
    this.arcMat.opacity = 0.9 * k;
  }

  /** Water drops thrown out from `at` at `speed` m/s, `age` s ago (a repeatable burst per `seed`); null hides them. */
  setSpray(at: Vec3Tuple | null, age: number, speed: number, seed: number, o: { yaw?: number; wide?: number } = {}): void {
    const on = !!at && age >= 0 && age < 0.7;
    this.spray.visible = on;
    this.shown.spray = on ? SHIRO_FX_LOOK.drops : 0;
    if (!on || !at) return;
    const P = this.sprayGeo.getAttribute('position') as THREE.BufferAttribute;
    const h = (i: number, k: number): number => {
      const v = Math.sin((i + 1) * 12.9898 + k * 78.233 + seed * 37.719) * 43758.5453;
      return v - Math.floor(v);
    };
    const wide = o.wide ?? Math.PI * 2;
    const yaw = o.yaw ?? 0;
    for (let i = 0; i < SHIRO_FX_LOOK.drops; i++) {
      const a = yaw + (h(i, 1) - 0.5) * wide;
      const v = speed * (0.45 + 0.75 * h(i, 2));
      const up = 0.5 + 1.1 * h(i, 3);
      const start = 0.14 * h(i, 4);
      const t = Math.max(0, age - start * 0.4);
      P.setXYZ(i, at[0] + Math.sin(a) * (start + v * t), Math.max(at[1] - 0.2, at[1] + (up + 0.2 * h(i, 5)) * t - 4.9 * t * t), at[2] + Math.cos(a) * (start + v * t));
    }
    P.needsUpdate = true;
    this.sprayMat.opacity = 0.85 * (1 - age / 0.7);
  }

  /** The dropped bell at `at` (null hides it). */
  setBell(at: Vec3Tuple | null, yaw = 0): void {
    this.bell.visible = at !== null;
    this.shown.bell = at !== null;
    if (!at) return;
    this.bell.position.set(at[0], at[1], at[2]);
    this.bell.rotation.y = yaw;
  }

  /** P6-037: the bell's glint: pulses over the dropped bell for a beat (a cutscene's bell shot), off on `false` or when the bell goes. */
  setGlint(on: boolean): void {
    this.glintT = on ? 0 : -1;
    if (!on) {
      this.glint.visible = false;
      this.glintMat.opacity = 0;
    }
  }

  /** The glint's pulse: a star that blooms and fades (seconds since it was staged). */
  stepGlint(dt: number): void {
    if (this.glintT < 0 || !this.bell.visible) {
      this.glint.visible = false;
      return;
    }
    this.glintT += dt;
    // A steady shimmer with a bright bloom every 1.2 s: it is lit at any moment, so a still never misses it.
    const beat = this.glintT % 1.2;
    const a = 0.45 + 0.55 * Math.max(0, 1 - Math.abs(beat - 0.3) / 0.35);
    this.glint.visible = true;
    this.glintMat.opacity = a;
    this.glint.scale.setScalar(0.07 + 0.07 * a);
    this.glint.position.set(this.bell.position.x, this.bell.position.y + 0.03, this.bell.position.z);
  }

  hideAll(): void {
    this.setRing(null, 0, 0);
    this.setArc(null, 0, 0, 0);
    this.setSpray(null, 0, 0, 0);
    this.setBell(null);
    this.setGlint(false);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.ringGeo.dispose();
    this.arcGeo.dispose();
    this.arcMat.dispose();
    this.sprayGeo.dispose();
    this.bellGeo.dispose();
    this.ringMat.dispose();
    this.sprayMat.dispose();
    this.bellMat.dispose();
    this.glintMat.dispose();
    this.glintTex.dispose();
    this.tex.dispose();
  }
}
