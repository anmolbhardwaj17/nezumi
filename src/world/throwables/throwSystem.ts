import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import { Fuse, PepperPuff, THROW, clampThrow, lobAt, makeLob, type Lob, type ThrowItem } from '../../systems/throwables';
import { FishScrap, LURE } from '../../systems/foodLure';

/**
 * Throwables in a region (P4-007, GAME.md "Chapter 3 systems": Throwables): the `throw` press, the aim and its landing marker,
 * the lob in flight, the pepper puff and the lit firecracker, their sounds and noises, and what they do to the guards and
 * cats (`GuardSystem.pepper`/`bang`, `CatSystem.pepper`/`bang`). The rules and numbers are `systems/throwables.ts`; the
 * throws left live in the region runtime's `ThrowPouch` (they survive region loads within a job). One per region load, made
 * after the player; every mesh is built at once (under the region root, so the load's warm up compiles it) and hidden on
 * the first step.
 */
export interface ThrowHost {
  bus: EventBus<GameEvents>;
  physics: PhysicsWorld;
  /** A fresh `throw` press this step (the input layer's latch; the system keeps its own one press rule). */
  pressed(): boolean;
  /** The follow camera's pose (position and unit forward), or null without a player camera. */
  aimPose(): { pos: Vec3Tuple; dir: Vec3Tuple } | null;
  /** The rat now: feet, facing, and whether it can throw (on the ground or a line, mouth empty, not stunned or out). */
  player(): { pos: Vec3Tuple; yaw: number; free: boolean } | null;
  /** The ready throwable and the throws of it left (of `max`), or null when the pouch is empty (or the rat is not Haru). */
  item(): { id: ThrowItem; left: number; max: number } | null;
  /** Spends one throw of `id`; false when none is left. */
  use(id: ThrowItem): boolean;
  /** Throwing is allowed here now (not in the den hub, not under a menu). */
  enabled(): boolean;
  /**
   * P5-023: Ginko's distract wants the marker (her commands are on and she can be sent): with no throwable ready the marker
   * shows her spot (the same aim, clamped to `range`). Optional: no ally, no marker of hers.
   */
  allyAim?(): { range: { min: number; max: number } } | null;
  /** The guards and cats of the region (null when there are none). */
  guards(): { pepper(puff: PepperPuff, seconds: number): string[]; bang(at: Vec3Tuple, radius: number): Array<{ id: string; did: 'look' | 'wake' | 'none'; dist: number }> } | null;
  cats(): {
    pepper(puff: PepperPuff, seconds: number): string[];
    bang(at: Vec3Tuple, radius: number): Array<{ id: string; kind: 'cat' | 'walker'; did: 'look' | 'wake' | 'none'; dist: number }>;
    /** P5-022: the fish scraps lying now; the cats they turn this step. */
    lure(scraps: readonly FishScrap[]): Array<{ scrap: string; cats: string[] }>;
  } | null;
}

/**
 * P5-022: the one-time hint the first time the fish scrap is the ready throwable (once per save: `player:hint`, OnceHints).
 * It says what the scrap does, so a first-time player knows why a mission hands it over.
 */
export const FISH_HINT = { id: 'fish_scrap', text: 'Fish scrap: press {throw} to toss it. A cat near it leaves its post to eat for 5 s.' } as const;

/** Where a throw would land now: the floor point, the distance, and whether the aim was clamped into 1 to 4 m. */
export interface ThrowAim {
  land: Vec3Tuple;
  dist: number;
  clamped: boolean;
  /** The arc's ceiling (a top over the rat or the landing), or null. */
  ceiling: number | null;
}

interface Flight {
  id: string;
  item: ThrowItem;
  lob: Lob;
  t: number;
  prev: Vec3Tuple;
  now: Vec3Tuple;
  spin: number;
  mesh: THREE.Object3D;
}

interface PuffView {
  puff: PepperPuff;
  group: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  /** A grey smoke puff after a bang: drawn only, it peppers nobody. */
  smoke: boolean;
  seeds: number[];
}

interface FuseView {
  fuse: Fuse;
  mesh: THREE.Object3D;
  spark: THREE.Mesh;
}

interface Flash {
  mesh: THREE.Mesh;
  t: number;
}

interface ScrapView {
  scrap: FishScrap;
  mesh: THREE.Object3D;
  /** Seconds its first eater has eaten. */
  eatT: number;
}

/**
 * The puff's billboards: x and z in shares of the puff's radius, y the height (m) once it has billowed up, and a size (m).
 * A low ring over the 0.6 m circle, then a column that rises to a standing man's face (it is his nose it reaches).
 */
const PUFF_BLOBS: ReadonlyArray<[number, number, number, number]> = [
  [0, 0.22, 0, 0.85],
  [0.62, 0.2, 0.3, 0.7],
  [-0.62, 0.22, -0.26, 0.72],
  [0.26, 0.18, 0.68, 0.66],
  [-0.3, 0.2, -0.68, 0.68],
  [0.66, 0.24, -0.4, 0.66],
  [-0.6, 0.22, 0.42, 0.66],
  [0.42, 0.56, -0.3, 0.74],
  [-0.4, 0.62, 0.3, 0.76],
  [0.1, 0.78, 0.46, 0.66],
  [-0.12, 0.98, -0.2, 0.76],
  [0.3, 1.16, 0.12, 0.68],
  [-0.24, 1.32, -0.06, 0.62],
];
/**
 * The pepper puff's colour (ground sansho: an olive khaki, a mid tone that reads darker than a lit floor and, with a little
 * emissive, lighter than a dark wall), the bang's smoke grey.
 */
const PEPPER = 0xa89664;
const SMOKE = 0x9a958c;
const BANG_SMOKE_LIFE = 1.6;
const FLASH_LIFE = 0.12;

/** A quad that faces whatever camera draws it (the follow camera, a still's camera, a held frame), turned `spin` rad in view. */
function billboard(q: THREE.Mesh, spin = 0): void {
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spin);
  q.onBeforeRender = (_r, _s, cam) => {
    q.quaternion.copy(cam.quaternion).multiply(turn);
    q.updateMatrixWorld();
  };
}

/** A clean soft dot: white, alpha falling off from the middle (the marker's spot and pip). No DOM: a data texture. */
function dotTexture(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.min(1, Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2);
      const i = (y * n + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.pow(1 - r * r, 2));
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A soft round dust sprite: white, alpha falling off from the middle and mottled by a little value noise (a cloud of grains,
 * not a disc). No DOM: a data texture.
 */
function puffTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  const hash = (x: number, y: number): number => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const noise = (x: number, y: number): number => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash(x0, y0) + (hash(x0 + 1, y0) - hash(x0, y0)) * sx;
    const b = hash(x0, y0 + 1) + (hash(x0 + 1, y0 + 1) - hash(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      const r = Math.min(1, Math.hypot(u - 0.5, v - 0.5) * 2);
      const fall = Math.pow(1 - r * r, 1.6);
      const grain = 0.55 * noise(u * 6, v * 6) + 0.3 * noise(u * 13 + 7, v * 13 + 3) + 0.15 * noise(u * 29 + 1, v * 29 + 9);
      const a = fall * (0.45 + 0.75 * grain);
      const i = (y * n + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.min(1, a));
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export class ThrowSystem {
  readonly object = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly tex: THREE.DataTexture;
  private readonly dotTex: THREE.DataTexture;
  /** The marker's pip: a small soft dot hanging over the spot (a floor ring seen low across the floor is a sliver). */
  private readonly pip: THREE.Mesh;
  private readonly quad: THREE.PlaneGeometry;
  private readonly marker = new THREE.Group();
  private readonly markerWide: THREE.Mesh;
  private readonly markerMat: THREE.MeshBasicMaterial;
  private readonly wideMat: THREE.MeshBasicMaterial;
  private readonly pelletTpl: THREE.Group;
  private readonly crackerTpl: THREE.Group;
  /** P5-022: the fish scrap (a mackerel's tail end: silver skin, a pink cut face, the forked tail fin). */
  private readonly scrapTpl: THREE.Group;
  private readonly scraps: ScrapView[] = [];
  private hinted = false;
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sparkMat: THREE.MeshBasicMaterial;
  private readonly flashMat: THREE.MeshBasicMaterial;
  private readonly flights: Flight[] = [];
  private readonly puffs: PuffView[] = [];
  private readonly fuses: FuseView[] = [];
  private readonly flashes: Flash[] = [];
  /** The press must be let go between throws (one press, no hold, no repeat). */
  private fresh = true;
  private first = true;
  private serial = 0;
  private age = 0;
  /** The aim of the last step (the marker's spot), or null when nothing is ready. */
  aim: ThrowAim | null = null;
  /** The last events (debug `region('throw').log`). */
  readonly log: Array<Record<string, unknown>> = [];

  constructor(
    root: THREE.Object3D,
    private readonly host: ThrowHost,
  ) {
    this.object.name = 'throwables';
    root.add(this.object);
    this.tex = puffTexture();
    this.dotTex = dotTexture();
    this.quad = this.geo(new THREE.PlaneGeometry(1, 1));
    // ---- The landing marker: a faint ring at the spot (a pale band on a thin dark rim, so it reads on a lit floor and in the
    // dark), and for a pellet a fainter one at the puff's reach. Lifted 1 cm over the floor so tile relief never cuts it.
    const flat = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
    this.markerMat = this.mat(new THREE.MeshBasicMaterial({ color: 0xfff1d2, opacity: 0.7, ...flat }));
    this.wideMat = this.mat(new THREE.MeshBasicMaterial({ color: 0xfff1d2, opacity: 0.3, ...flat }));
    const rimMat = this.mat(new THREE.MeshBasicMaterial({ color: 0x1a1410, opacity: 0.35, ...flat }));
    // A soft pale spot under the ring: seen low across the floor from rat height a thin ring alone breaks up into dashes.
    const spotMat = this.mat(new THREE.MeshBasicMaterial({ color: 0xfff1d2, opacity: 0.32, map: this.dotTex, ...flat }));
    const spot = new THREE.Mesh(this.geo(new THREE.CircleGeometry(0.17, 32).rotateX(-Math.PI / 2)), spotMat);
    const rim = new THREE.Mesh(this.geo(new THREE.RingGeometry(0.09, 0.16, 48).rotateX(-Math.PI / 2)), rimMat);
    const ring = new THREE.Mesh(this.geo(new THREE.RingGeometry(0.1, 0.148, 48).rotateX(-Math.PI / 2)), this.markerMat);
    const dot = new THREE.Mesh(this.geo(new THREE.CircleGeometry(0.022, 16).rotateX(-Math.PI / 2)), this.markerMat);
    this.markerWide = new THREE.Mesh(this.geo(new THREE.RingGeometry(THROW.pellet.radius - 0.04, THROW.pellet.radius, 72).rotateX(-Math.PI / 2)), this.wideMat);
    spot.renderOrder = 1;
    rim.renderOrder = 2;
    for (const m of [spot, rim, ring, dot, this.markerWide]) {
      if (m !== rim && m !== spot) m.renderOrder = 3;
      m.castShadow = false;
      m.receiveShadow = false;
      this.marker.add(m);
    }
    // The pip: a soft pale dot 12 cm over the spot, facing the camera, bobbing a little; it reads from rat height at 4 m.
    const pipMat = this.mat(new THREE.MeshBasicMaterial({ color: 0xfff1d2, opacity: 0.75, map: this.dotTex, transparent: true, depthWrite: false }));
    this.pip = new THREE.Mesh(this.quad, pipMat);
    this.pip.scale.setScalar(0.07);
    this.pip.renderOrder = 3;
    billboard(this.pip);
    this.marker.add(this.pip);
    this.marker.name = 'throw_marker';
    // P4-042: parked 50 m under the floor (out of view, like the warm templates) until `sync` places it for an aim or hides
    // it. A region without a player never syncs, and the marker (6 draws) sat at the world origin: the prefab gallery
    // overview drew it. It stays visible so the load's precompile still compiles its programs.
    this.marker.position.set(0, -50, 0);
    this.object.add(this.marker);
    // ---- The pellet: a ball of dark red wax with a twist of pale paper; the firecracker: a red paper tube, a gold band, a fuse.
    const wax = this.mat(new THREE.MeshStandardMaterial({ color: 0x7a2c1c, roughness: 0.45 }));
    const paper = this.mat(new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: 0.9 }));
    this.pelletTpl = new THREE.Group();
    this.pelletTpl.add(new THREE.Mesh(this.geo(new THREE.IcosahedronGeometry(0.0075, 1)), wax));
    const twist = new THREE.Mesh(this.geo(new THREE.ConeGeometry(0.0035, 0.008, 6)), paper);
    twist.position.y = 0.0085;
    this.pelletTpl.add(twist);
    const red = this.mat(new THREE.MeshStandardMaterial({ color: 0xc02a1e, roughness: 0.7 }));
    const gold = this.mat(new THREE.MeshStandardMaterial({ color: 0xd2a03a, roughness: 0.4, metalness: 0.5 }));
    const cord = this.mat(new THREE.MeshStandardMaterial({ color: 0x8e887c, roughness: 1 }));
    this.crackerTpl = new THREE.Group();
    const tube = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.0055, 0.0055, 0.042, 12)), red);
    const band = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.0058, 0.0058, 0.007, 12)), gold);
    band.position.y = 0.012;
    const capTop = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.0057, 0.0057, 0.003, 12)), gold);
    capTop.position.y = -0.0195;
    const fuse = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.0011, 0.0011, 0.016, 5)), cord);
    fuse.position.set(0.002, 0.028, 0);
    fuse.rotation.z = -0.35;
    this.crackerTpl.add(tube, band, capTop, fuse);
    this.scrapTpl = this.makeScrapTemplate();
    for (const tpl of [this.pelletTpl, this.crackerTpl, this.scrapTpl]) {
      tpl.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = true;
      });
      this.object.add(tpl);
    }
    // The fuse's spark (a small hot dot: bloom stays small) and the bang's flash.
    this.sparkGeo = this.geo(new THREE.IcosahedronGeometry(0.0035, 0));
    this.sparkMat = this.mat(new THREE.MeshBasicMaterial({ color: 0xffb04a }));
    this.flashMat = this.mat(new THREE.MeshBasicMaterial({ color: 0xfff1cc, map: this.tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 }));
    // Templates for the warm up: a puff and a flash, shown on the load's warm frame only.
    const warmPuff = this.makePuffView(new PepperPuff('warm', [0, -50, 0]), false);
    const warmSpark = new THREE.Mesh(this.sparkGeo, this.sparkMat);
    const warmFlash = new THREE.Mesh(this.quad, this.flashMat);
    warmSpark.position.set(0, -50, 0);
    warmFlash.position.set(0, -50, 0);
    this.object.add(warmSpark, warmFlash);
    this.warm = [warmPuff, warmSpark, warmFlash];
  }

  /**
   * P5-022: the fish scrap, the tail end of a mackerel (6.5 cm), lying on its flank (x along it, the cut end at -x, its back
   * toward +z, its flank up). One vertex coloured mesh: a blue green back with dark wavy bars fading to a silver belly, a
   * pink cut face at the thick end, and the forked tail fin drooping to the floor at the thin end.
   */
  private makeScrapTemplate(): THREE.Group {
    const mat = this.mat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 }));
    const finMat = this.mat(new THREE.MeshStandardMaterial({ color: 0x46606a, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide }));
    const L = 0.065;
    const R = 0.0135;
    // A capped cylinder along x: the bottom cap (y -L/2 before the turn) becomes the cut end at -x.
    const body = new THREE.CylinderGeometry(R * 0.3, R, L, 18, 8, false).rotateZ(-Math.PI / 2);
    const P = body.getAttribute('position');
    const N = body.getAttribute('normal');
    const col = new Float32Array(P.count * 3);
    const back = new THREE.Color(0x24505a);
    const bar = new THREE.Color(0x15262c);
    const belly = new THREE.Color(0xaab6bb);
    const flesh = new THREE.Color(0xd9796c);
    const c = new THREE.Color();
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const u = (x + L / 2) / L;
      // A fish's profile: fullest a third of the way from the cut, narrowing to the tail.
      const k = u < 0.35 ? 1 + 0.12 * Math.sin((u / 0.35) * (Math.PI / 2)) : 1.12 - 0.12 * ((u - 0.35) / 0.65);
      // Flattened side to side: it lies on its flank (thin in y).
      P.setXYZ(i, x, P.getY(i) * k * 0.55, P.getZ(i) * k);
      const nx = N.getX(i);
      if (nx < -0.9 && x < -L / 2 + 1e-4) c.copy(flesh).lerp(new THREE.Color(0xf0b0a4), Math.max(0, 1 - Math.hypot(P.getY(i), P.getZ(i)) / (R * 0.5)) * 0.5);
      else {
        // The flank (up, the side seen from above) and the back (+z) blue green with dark wavy bars; only the belly edge (-z)
        // and the underside are silver.
        const zz = P.getZ(i) / (R * k);
        const up = P.getY(i) / (R * k * 0.55);
        const backK = Math.min(1, Math.max(0, (zz + 0.55 + 0.4 * up) / 0.5));
        const wave = Math.sin(x * 380 + Math.sin(zz * 6) * 1.6) > 0.35 ? 1 : 0;
        c.copy(belly).lerp(back, backK);
        if (wave && backK > 0.4) c.lerp(bar, 0.75);
      }
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    body.setAttribute('color', new THREE.BufferAttribute(col, 3));
    body.computeVertexNormals();
    const bodyMesh = new THREE.Mesh(this.geo(body), mat);
    bodyMesh.castShadow = true;
    // The tail: a forked fin at the thin end, flat (in the x z plane).
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.019, 0.013);
    shape.quadraticCurveTo(0.013, 0.003, 0.0145, 0);
    shape.quadraticCurveTo(0.013, -0.003, 0.019, -0.013);
    shape.lineTo(0, 0);
    const tail = new THREE.Mesh(this.geo(new THREE.ShapeGeometry(shape, 4).rotateX(Math.PI / 2)), finMat);
    // It joins the body at its axis and droops to the floor at its tips.
    tail.position.set(L / 2 - 0.003, 0, 0);
    tail.rotation.z = -0.36;
    const holder = new THREE.Group();
    const g = new THREE.Group();
    g.add(bodyMesh, tail);
    // Resting on the floor: the flattened body's half height.
    g.position.y = R * 0.55 * 1.12 - 0.0005;
    holder.add(g);
    return holder;
  }

  /** Meshes drawn only on the warm up frame (their programs compile with the region), removed on the first step. */
  private warm: Array<THREE.Object3D | PuffView> | null;

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  private note(e: Record<string, unknown>): void {
    this.log.push({ t: Number(this.age.toFixed(3)), ...e });
    if (this.log.length > 24) this.log.shift();
  }

  /**
   * Where a throw would land now: the follow camera's centre ray (the screen centre) meets the world; the distance from the
   * rat's feet is clamped to 1 to 4 m along that bearing, and the throwable drops to the floor there. A ray into the sky,
   * or one that meets nothing in 30 m, throws the full 4 m along the camera's heading.
   */
  computeAim(range: { min: number; max: number } = { min: THROW.minRange, max: THROW.maxRange }): ThrowAim | null {
    const p = this.host.player();
    const cam = this.host.aimPose();
    if (!p || !cam) return null;
    const ph = this.host.physics;
    const [cx, cy, cz] = cam.pos;
    const [dx, dy, dz] = cam.dir;
    const hit = ph.raycastWorld({ x: cx, y: cy, z: cz }, { x: dx, y: dy, z: dz }, THROW.aimRay, false);
    const yaw = Math.atan2(dx, dz);
    let target: Vec3Tuple;
    let from: number;
    if (hit) {
      target = [hit.point.x, hit.point.y, hit.point.z];
      from = hit.point.y + 0.05;
    } else {
      target = [p.pos[0] + Math.sin(yaw) * range.max, p.pos[1], p.pos[2] + Math.cos(yaw) * range.max];
      from = p.pos[1] + 0.4;
    }
    const c = clampThrow(p.pos, target, yaw, range);
    if (c.clamped) {
      // Clamped: the ray's height over that spot (when it passes there), else a little over the rat's own height.
      const h = Math.hypot(dx, dz);
      const back = Math.hypot(c.x - cx, c.z - cz);
      const rayY = h > 1e-4 ? cy + (dy / h) * back : p.pos[1] + 0.4;
      from = Math.max(p.pos[1] + 0.25, Math.min(rayY, p.pos[1] + 2.0)) + 0.05;
    }
    const down = ph.raycastWorld({ x: c.x, y: from, z: c.z }, { x: 0, y: -1, z: 0 }, 6, false);
    const land: Vec3Tuple = [c.x, down ? down.point.y : p.pos[1], c.z];
    // Something over the rat or over the landing (a table top) keeps the arc under it.
    const up = (x: number, y: number, z: number): number | null => {
      const r = ph.raycastWorld({ x, y: y + 0.12, z }, { x: 0, y: 1, z: 0 }, 3, false);
      return r ? r.point.y : null;
    };
    const ca = up(p.pos[0], p.pos[1], p.pos[2]);
    const cb = up(land[0], land[1], land[2]);
    const ceiling = ca === null ? cb : cb === null ? ca : Math.min(ca, cb);
    return { land, dist: c.dist, clamped: c.clamped, ceiling };
  }

  /** One fixed step: the press, the flights, the puffs and the fuses. */
  step(dt: number): void {
    this.age += dt;
    if (this.first) {
      this.first = false;
      this.dropWarm();
    }
    const h = this.host;
    const p = h.player();
    const item = h.item();
    // P5-022: the first time the fish scrap is ready, say what it does (once per save, main.ts OnceHints).
    if (!this.hinted && item?.id === 'fish_scrap' && h.enabled()) {
      this.hinted = true;
      h.bus.emit('player:hint', { id: FISH_HINT.id, text: FISH_HINT.text });
    }
    const on = h.enabled() && !!p && p.free;
    const ready = on && !!item && item.left > 0;
    // P5-023: with nothing to throw, the marker shows where Ginko's distract would send her (when she can be sent).
    const ally = !ready && on ? (h.allyAim?.() ?? null) : null;
    this.aim = ready ? this.computeAim() : ally ? this.computeAim(ally.range) : null;
    const press = h.pressed();
    if (!press) this.fresh = true;
    if (press && this.fresh) {
      this.fresh = false;
      if (on && item && p) {
        if (item.left <= 0 || !this.aim) {
          if (item.left <= 0) {
            h.bus.emit('throw:event', { phase: 'empty', item: item.id, at: [...p.pos] });
            this.note({ phase: 'empty', item: item.id });
          }
        } else if (h.use(item.id)) this.toss(item.id, p, this.aim, item.left - 1);
      }
    }
    this.stepFlights(dt);
    this.stepPuffs(dt);
    this.stepFuses(dt);
    this.stepScraps(dt);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i] as Flash;
      f.t += dt;
      if (f.t >= FLASH_LIFE) {
        f.mesh.removeFromParent();
        this.flashes.splice(i, 1);
      }
    }
  }

  private dropWarm(): void {
    for (const w of this.warm ?? []) {
      if (w instanceof THREE.Object3D) w.removeFromParent();
      else this.removePuff(w);
    }
    this.warm = null;
    this.pelletTpl.visible = false;
    this.crackerTpl.visible = false;
    this.scrapTpl.visible = false;
  }

  private toss(item: ThrowItem, p: { pos: Vec3Tuple; yaw: number }, aim: ThrowAim, left: number): void {
    const dir = Math.atan2(aim.land[0] - p.pos[0], aim.land[2] - p.pos[2]);
    const M = THROW.mouth;
    const from: Vec3Tuple = [p.pos[0] + Math.sin(dir) * M.ahead, p.pos[1] + M.up, p.pos[2] + Math.cos(dir) * M.ahead];
    const lob = makeLob(from, aim.land, aim.ceiling);
    const mesh = (item === 'firecracker' ? this.crackerTpl : item === 'fish_scrap' ? this.scrapTpl : this.pelletTpl).clone();
    mesh.visible = true;
    mesh.position.set(from[0], from[1], from[2]);
    this.object.add(mesh);
    const id = `${item}_${++this.serial}`;
    this.flights.push({ id, item, lob, t: 0, prev: [...from], now: [...from], spin: dir, mesh });
    const h = this.host;
    h.bus.emit('noise:emit', { kind: 'toss', pos: [...from], radius: THROW.tossNoise, source: 'player' });
    h.bus.emit('sfx:play', { id: 'sfx_throw_toss', pos: [...from] });
    h.bus.emit('throw:event', { phase: 'toss', item, at: [...aim.land], from, left, dist: Number(aim.dist.toFixed(3)) });
    this.note({ phase: 'toss', item, id, from: from.map((v) => Number(v.toFixed(3))), land: aim.land.map((v) => Number(v.toFixed(3))), dist: Number(aim.dist.toFixed(3)), left });
  }

  private stepFlights(dt: number): void {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i] as Flight;
      f.t += dt;
      f.prev = f.now;
      f.now = lobAt(f.lob, f.t);
      if (f.t < f.lob.time - 1e-9) continue;
      this.flights.splice(i, 1);
      f.mesh.removeFromParent();
      this.land(f);
    }
  }

  private land(f: Flight): void {
    const h = this.host;
    const at: Vec3Tuple = [...f.lob.to];
    h.bus.emit('throw:event', { phase: 'land', item: f.item, at });
    if (f.item === 'pepper_pellet') {
      const puff = new PepperPuff(f.id, at);
      this.puffs.push(this.makePuffView(puff, false));
      h.bus.emit('noise:emit', { kind: 'puff', pos: [at[0], at[1] + 0.05, at[2]], radius: THROW.pellet.noise, source: 'throw' });
      h.bus.emit('sfx:play', { id: 'sfx_pepper_puff', pos: [at[0], at[1] + 0.1, at[2]] });
      h.bus.emit('throw:event', { phase: 'puff', item: f.item, at });
      this.note({ phase: 'puff', id: f.id, at: at.map((v) => Number(v.toFixed(3))) });
      // Whoever stands in it now breathes it at once.
      this.pepper(puff);
      return;
    }
    if (f.item === 'fish_scrap') {
      // P5-022: it lies on the floor (along the throw) for the cats near it.
      const mesh = this.scrapTpl.clone();
      mesh.visible = true;
      mesh.rotation.set(0, Math.atan2(f.lob.to[0] - f.lob.from[0], f.lob.to[2] - f.lob.from[2]) + Math.PI / 2, 0);
      mesh.position.set(at[0], at[1], at[2]);
      this.object.add(mesh);
      const scrap = new FishScrap(f.id, at);
      this.scraps.push({ scrap, mesh, eatT: 0 });
      h.bus.emit('noise:emit', { kind: 'drop', pos: [at[0], at[1] + 0.03, at[2]], radius: LURE.noise, source: 'throw' });
      h.bus.emit('sfx:play', { id: 'sfx_fish_scrap_throw', pos: [at[0], at[1] + 0.03, at[2]] });
      h.bus.emit('throw:event', { phase: 'scrap', item: f.item, at, id: f.id });
      this.note({ phase: 'scrap', id: f.id, at: at.map((v) => Number(v.toFixed(3))) });
      return;
    }
    const mesh = this.crackerTpl.clone();
    mesh.visible = true;
    // Lying on its side across the throw.
    mesh.rotation.set(0, Math.atan2(f.lob.to[0] - f.lob.from[0], f.lob.to[2] - f.lob.from[2]), Math.PI / 2);
    mesh.position.set(at[0], at[1] + 0.0056, at[2]);
    const spark = new THREE.Mesh(this.sparkGeo, this.sparkMat);
    mesh.add(spark);
    spark.position.set(0.004, 0.036, 0);
    this.object.add(mesh);
    this.fuses.push({ fuse: new Fuse(f.id, at), mesh, spark });
    h.bus.emit('sfx:play', { id: 'sfx_firecracker_fuse', pos: [at[0], at[1] + 0.03, at[2]] });
    h.bus.emit('throw:event', { phase: 'fuse', item: f.item, at });
    this.note({ phase: 'fuse', id: f.id, at: at.map((v) => Number(v.toFixed(3))) });
  }

  private pepper(puff: PepperPuff): void {
    const g = this.host.guards()?.pepper(puff, THROW.pellet.blind) ?? [];
    const c = this.host.cats()?.pepper(puff, THROW.pellet.blind) ?? [];
    if (g.length + c.length > 0) this.note({ phase: 'sneeze', puff: puff.id, humans: g, cats: c });
  }

  private stepPuffs(dt: number): void {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const v = this.puffs[i] as PuffView;
      const alive = v.puff.step(v.smoke ? dt * (THROW.pellet.life / BANG_SMOKE_LIFE) : dt);
      if (alive && !v.smoke) this.pepper(v.puff);
      if (!alive) {
        this.removePuff(v);
        this.puffs.splice(i, 1);
      }
    }
  }

  private stepFuses(dt: number): void {
    const h = this.host;
    for (let i = this.fuses.length - 1; i >= 0; i--) {
      const v = this.fuses[i] as FuseView;
      if (!v.fuse.step(dt)) continue;
      this.fuses.splice(i, 1);
      v.mesh.removeFromParent();
      const at: Vec3Tuple = [...v.fuse.at];
      const R = THROW.firecracker.bang;
      // The guards and the cats first (masking ignored), then the noise for everything else that listens (pups, sleepers' meters).
      const heard: NonNullable<GameEvents['throw:event']['heard']> = [];
      for (const g of h.guards()?.bang(at, R) ?? []) heard.push({ id: g.id, kind: 'human', did: g.did, dist: g.dist });
      for (const c of h.cats()?.bang(at, R) ?? []) heard.push({ id: c.id, kind: c.kind, did: c.did, dist: c.dist });
      h.bus.emit('noise:emit', { kind: 'bang', pos: [at[0], at[1] + 0.05, at[2]], radius: R, source: 'throw' });
      h.bus.emit('sfx:play', { id: 'sfx_firecracker', pos: [at[0], at[1] + 0.05, at[2]] });
      h.bus.emit('throw:event', { phase: 'bang', item: 'firecracker', at, heard });
      this.note({ phase: 'bang', id: v.fuse.id, at: at.map((x) => Number(x.toFixed(3))), heard });
      this.puffs.push(this.makePuffView(new PepperPuff(`${v.fuse.id}_smoke`, at), true));
      const flash = new THREE.Mesh(this.quad, this.flashMat);
      flash.position.set(at[0], at[1] + 0.06, at[2]);
      flash.renderOrder = 4;
      billboard(flash);
      this.object.add(flash);
      this.flashes.push({ mesh: flash, t: 0 });
    }
  }

  /**
   * P5-022: the scraps age; the cats near a fresh one are turned (`CatSystem.lure`); an eaten scrap, or a stale one no cat
   * is on, goes.
   */
  private stepScraps(dt: number): void {
    if (this.scraps.length === 0) return;
    const h = this.host;
    for (const v of this.scraps) {
      v.scrap.step(dt);
      if (v.scrap.eaters.size > 0) v.eatT += dt;
    }
    const turned = h.cats()?.lure(this.scraps.map((v) => v.scrap)) ?? [];
    for (const t of turned) {
      const v = this.scraps.find((x) => x.scrap.id === t.scrap);
      if (!v) continue;
      h.bus.emit('throw:event', { phase: 'lure', item: 'fish_scrap', at: [...v.scrap.at], id: t.scrap, cats: t.cats });
      this.note({ phase: 'lure', id: t.scrap, cats: t.cats });
    }
    for (let i = this.scraps.length - 1; i >= 0; i--) {
      const v = this.scraps[i] as ScrapView;
      if (!v.scrap.gone) continue;
      this.scraps.splice(i, 1);
      v.mesh.removeFromParent();
      const phase = v.scrap.eaten ? 'eaten' : 'gone';
      h.bus.emit('throw:event', { phase, item: 'fish_scrap', at: [...v.scrap.at], id: v.scrap.id });
      this.note({ phase, id: v.scrap.id, age: Number(v.scrap.age.toFixed(3)) });
    }
  }

  private makePuffView(puff: PepperPuff, smoke: boolean): PuffView {
    // Dust in the air catches what light there is: a little of its own colour as emissive keeps it readable in a dark room
    // (gameplay feedback: where the puff hangs), never a glow.
    const col = smoke ? SMOKE : PEPPER;
    const mat = this.mat(new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: smoke ? 0.18 : 0.42, roughness: 1, map: this.tex, emissiveMap: this.tex, transparent: true, depthWrite: false, opacity: 0 }));
    const group = new THREE.Group();
    group.position.set(puff.at[0], puff.at[1], puff.at[2]);
    const seeds: number[] = [];
    for (let i = 0; i < PUFF_BLOBS.length; i++) {
      const q = new THREE.Mesh(this.quad, mat);
      q.castShadow = false;
      q.receiveShadow = false;
      q.renderOrder = 2;
      billboard(q, i * 2.399);
      group.add(q);
      seeds.push(((i * 0.618 + puff.at[0] * 3.1 + puff.at[2] * 1.7) % 1 + 1) % 1);
    }
    this.object.add(group);
    return { puff, group, mat, smoke, seeds };
  }

  private removePuff(v: PuffView): void {
    v.group.removeFromParent();
    const k = this.mats.indexOf(v.mat);
    if (k >= 0) this.mats.splice(k, 1);
    v.mat.dispose();
  }

  /** Per render frame: the marker, the meshes in flight (interpolated), the puffs (they face the drawing camera), the spark and the flash. */
  sync(alpha: number): void {
    const a = Math.min(1, Math.max(0, alpha));
    const aim = this.aim;
    this.marker.visible = !!aim;
    if (aim) {
      this.marker.position.set(aim.land[0], aim.land[1] + 0.01, aim.land[2]);
      const item = this.host.item();
      this.markerWide.visible = item?.id === 'pepper_pellet';
      const pulse = 0.62 + 0.1 * Math.sin(this.age * 5);
      this.markerMat.opacity = pulse;
      this.pip.position.y = 0.12 + 0.015 * Math.sin(this.age * 3);
    }
    for (const f of this.flights) {
      f.mesh.position.set(f.prev[0] + (f.now[0] - f.prev[0]) * a, f.prev[1] + (f.now[1] - f.prev[1]) * a, f.prev[2] + (f.now[2] - f.prev[2]) * a);
      f.mesh.rotation.set(f.t * 9, f.spin, f.t * 4);
    }
    for (const v of this.puffs) {
      const look = v.puff.look();
      // The bang's smoke is a smaller, lower grey cloud.
      const r = THROW.pellet.radius * (v.smoke ? 0.5 : 1);
      const tall = v.smoke ? 0.35 : 1;
      v.mat.opacity = look.alpha * (v.smoke ? 0.42 : 0.62);
      // It billows up over its first 0.6 s.
      const up = 1 - Math.pow(1 - Math.min(1, v.puff.age / 0.6), 2);
      v.group.children.forEach((q, i) => {
        const b = PUFF_BLOBS[i] as [number, number, number, number];
        const s = (v.seeds[i] ?? 0) * Math.PI * 2;
        const drift = 0.04 * Math.sin(this.age * 0.9 + s);
        q.position.set(b[0] * r * look.scale + drift, (b[1] * (0.25 + 0.75 * up) + look.rise) * tall, b[2] * r * look.scale - drift);
        const size = b[3] * (v.smoke ? 0.6 : 1) * (0.55 + 0.45 * look.scale);
        q.scale.set(size, size, size);
      });
    }
    for (const v of this.scraps) {
      // Eaten down over the meal; a stale one fades into the floor over its last half second.
      const k = v.scrap.left(v.eatT);
      v.mesh.scale.setScalar(k);
    }
    for (const v of this.fuses) {
      const k = 1 - v.fuse.burnt;
      v.spark.position.set(0.004, 0.022 + 0.014 * k, 0);
      const f = 0.8 + 0.4 * Math.abs(Math.sin(this.age * 37 + v.fuse.age * 11));
      v.spark.scale.setScalar(f);
    }
    for (const f of this.flashes) {
      const k = 1 - f.t / FLASH_LIFE;
      const s = 0.18 + 0.22 * (1 - k);
      f.mesh.scale.set(s, s, s);
      this.flashMat.opacity = 0.9 * k;
    }
  }

  /** Debug read (`region('throw')`). */
  info(): Record<string, unknown> {
    const r3 = (v: readonly number[]): number[] => v.map((x) => Number(x.toFixed(3)));
    return {
      aim: this.aim ? { land: r3(this.aim.land), dist: Number(this.aim.dist.toFixed(3)), clamped: this.aim.clamped, ceiling: this.aim.ceiling === null ? null : Number(this.aim.ceiling.toFixed(3)) } : null,
      marker: this.marker.visible && this.aim !== null,
      flights: this.flights.map((f) => ({ id: f.id, item: f.item, t: Number(f.t.toFixed(3)), time: Number(f.lob.time.toFixed(3)), pos: r3(f.now), to: r3(f.lob.to) })),
      puffs: this.puffs.filter((v) => !v.smoke).map((v) => {
        let top: THREE.Object3D = v.group;
        while (top.parent) top = top.parent;
        const q = v.group.children[0];
        return { id: v.puff.id, at: r3(v.puff.at), age: Number(v.puff.age.toFixed(3)), touched: [...v.puff.touched], drawn: { inScene: top instanceof THREE.Scene, visible: v.group.visible, opacity: Number(v.mat.opacity.toFixed(3)), blobs: v.group.children.length, first: q ? r3(q.getWorldPosition(new THREE.Vector3()).toArray()) : null, size: q ? Number(q.scale.x.toFixed(3)) : 0 } };
      }),
      fuses: this.fuses.map((v) => ({ id: v.fuse.id, at: r3(v.fuse.at), age: Number(v.fuse.age.toFixed(3)) })),
      scraps: this.scraps.map((v) => ({ id: v.scrap.id, at: r3(v.scrap.at), age: Number(v.scrap.age.toFixed(3)), stale: v.scrap.stale, takers: [...v.scrap.takers], eaters: [...v.scrap.eaters], eatT: Number(v.eatT.toFixed(3)), drawn: Number(v.mesh.scale.x.toFixed(3)) })),
      log: this.log.slice(),
    };
  }

  dispose(): void {
    for (const v of this.puffs) v.group.removeFromParent();
    this.puffs.length = 0;
    this.flights.length = 0;
    this.fuses.length = 0;
    this.flashes.length = 0;
    this.scraps.length = 0;
    this.object.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.tex.dispose();
    this.dotTex.dispose();
    this.geos.length = 0;
    this.mats.length = 0;
  }
}
