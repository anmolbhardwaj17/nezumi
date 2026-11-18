import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { noiseRingMeters } from './layout';

/** What the HUD wants the floor ring to show this frame (null: nothing). */
export interface NoiseRingState {
  /** The rat's feet (world). */
  pos: Vec3Tuple;
  /** Standing noise level, in meters the noise carries (decays). */
  level: number;
  /** 0..1 opacity of the standing ring. */
  opacity: number;
  /** A loud sound's pulse: the meters it carried and 0..1 through its life, or null. */
  pulse: { meters: number; k: number } | null;
  /**
   * P2-076 attempt 2: in a tube the ring is drawn only on its floor strip (the axis yaw through the feet, the floor's half
   * width), so the flat disc never cuts across the round pipe walls. Null or missing: the whole ring.
   */
  strip?: { yaw: number; halfWidth: number } | null;
  /**
   * P3-008: the masking factor at the rat while a zone masks there (a train overhead: 0.2), else null. The ring then draws
   * the masked radius (how far the noise carries for a guard in the zone) in its own tint, with a faint cyan ghost at the
   * unmasked radius.
   */
  masked?: number | null;
}


/** P2-131: how far down the ring looks for the floor under the rat's feet (m). */
export const RING_FLOOR_RAY = 1.5;
/** The ring keeps full strength while the feet are this close to the floor (a step, a hop on uneven ground). */
const RING_AIR_FULL = 0.04;
/** ... and is gone when the feet are this high over it (a full jump peaks near 0.5 m). */
const RING_AIR_GONE = 0.3;

/**
 * P2-131: where the ring goes when the rat is in the air. It stays flat on the floor under the rat (`floorY`, from a ray
 * down from the feet) and fades as the feet rise over it, so a jumping rat never carries a ring in mid air; with no floor
 * within RING_FLOOR_RAY it is hidden. Returns the ring's height and a 0..1 strength.
 */
export function ringOnFloor(feetY: number, floorY: number | null): { y: number; fade: number } {
  if (floorY === null) return { y: feetY, fade: 0 };
  const h = Math.max(0, feetY - floorY);
  const fade = h <= RING_AIR_FULL ? 1 : Math.max(0, 1 - (h - RING_AIR_FULL) / (RING_AIR_GONE - RING_AIR_FULL));
  return { y: Math.min(feetY, floorY), fade };
}

const CYAN = 0x2ee6d6;
const SODIUM = 0xff9e3d;
/**
 * P3-008: the masked ring's tint: a soft violet between the HUD cyan and the sign magenta, so it reads as "not the usual
 * ring" on pale tile (warm) and on dark asphalt alike; the ink edge is stronger while masked.
 */
export const MASKED_TINT = 0xb08cff;
/** Lift over the floor (m): above the floor's own decals, far under the rat's 13 mm belly. */
const LIFT = 0.004;

/**
 * The noise ring (P2-115) as a flat ring on the floor under the rat, drawn depth tested, so the rat's body always hides
 * the part of it that passes under the body and the ring never draws over the rat (the old SVG ellipse did). A standing
 * cyan ring plus a sodium pulse for a loud sound. Basic materials, no tone mapping, no depth write, drawn after the
 * opaque world. One per region with a player (`RegionRuntime`), disposed with it.
 */
export class NoiseRingFx {
  readonly object = new THREE.Group();
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly fill: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly pulse: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** A thin ink edge just outside the cyan band, so the ring reads on pale floors too (kitchen tiles). */
  private readonly ink: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** P3-008: a thin faint cyan ring at the unmasked radius while masked. */
  private readonly ghost: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** What was drawn last (for `debug.ui('state')` and the shots). P3-008: `masked` the factor, `full` the unmasked radius. */
  last: { radius: number; pulse: number | null; visible: boolean; y?: number; strip?: number | null; masked?: number | null; full?: number | null; tint?: string } = { radius: 0, pulse: null, visible: false };

  /** Rest positions of each mesh's geometry, for the floor strip (`strip`), keyed by mesh. */
  private readonly base = new Map<THREE.Mesh, Float32Array>();
  /** True while the geometry is pressed into a strip (else the rest shape). */
  private stripOn = false;

  constructor() {
    const mat = (color: number, opacity: number): THREE.MeshBasicMaterial =>
      // P7-346: forceSinglePass: three draws a transparent double sided material twice (back faces, then front), setting
      // `needsUpdate` before each, so every frame looked up its program twice per part (the hitch trace's program churn).
      // The ring is flat on the floor: one pass draws the same.
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: true, toneMapped: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72, 1), mat(CYAN, 0.8));
    this.fill = new THREE.Mesh(new THREE.CircleGeometry(0.93, 72), mat(CYAN, 0.07));
    this.pulse = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72, 1), mat(SODIUM, 0.7));
    this.ink = new THREE.Mesh(new THREE.RingGeometry(1, 1.045, 72, 1), mat(0x0b0e14, 0.4));
    this.ghost = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 72, 1), mat(CYAN, 0.3));
    for (const m of [this.ink, this.ghost, this.ring, this.fill, this.pulse]) {
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = false;
      m.name = 'hud_noise_ring';
      this.object.add(m);
    }
    this.object.name = 'hud_noise_ring';
    // Visible but fully transparent until the HUD first sets it: the region's warm up frame (culling off) compiles its
    // program at load, so the program count never depends on whether a noise was made (region_travel leak check).
    for (const m of [this.ink, this.ghost, this.ring, this.fill, this.pulse]) m.material.opacity = 0;
    this.object.visible = true;
  }

  /**
   * P2-169: every part shown (at its current opacity) until the returned undo runs. A background compile of the next region
   * (`RenderSystem.precompile`, a variant of its extras) compiles and draws the ring this way whether or not the rat is making
   * a noise at that moment; a ring hidden then had its two programs linked in the swap frame instead (15 to 60 ms under load).
   */
  showAll(): () => void {
    const parts = [this.object, this.ink, this.ghost, this.ring, this.fill, this.pulse];
    const was = parts.map((o) => o.visible);
    for (const o of parts) o.visible = true;
    return () => parts.forEach((o, i) => (o.visible = was[i] as boolean));
  }

  set(s: NoiseRingState | null): void {
    if (!s) {
      this.object.visible = false;
      this.last = { radius: 0, pulse: null, visible: false };
      return;
    }
    this.object.visible = true;
    this.object.position.set(s.pos[0], s.pos[1] + LIFT, s.pos[2]);

    const showRing = s.opacity > 0.01;
    // P3-008: masked, the ring shows how far the noise carries for a guard in the zone (the level times the factor).
    const mask = s.masked !== undefined && s.masked !== null && s.masked < 0.999 ? Math.max(0, s.masked) : null;
    const full = noiseRingMeters(s.level);
    const r = mask === null ? full : noiseRingMeters(s.level * mask);
    const tint = mask === null ? CYAN : MASKED_TINT;
    this.ring.material.color.setHex(tint);
    this.fill.material.color.setHex(tint);
    this.pulse.material.color.setHex(mask === null ? SODIUM : MASKED_TINT);
    this.ring.visible = showRing;
    this.fill.visible = showRing;
    this.ink.visible = showRing;
    this.ghost.visible = showRing && mask !== null;
    this.ring.scale.setScalar(r);
    this.fill.scale.setScalar(r);
    this.ink.scale.setScalar(r);
    this.ghost.scale.setScalar(full);
    this.ring.material.opacity = 0.8 * s.opacity;
    this.ink.material.opacity = (mask === null ? 0.4 : 0.6) * s.opacity;
    this.fill.material.opacity = (mask === null ? 0.045 : 0.07) * s.opacity;
    this.ghost.material.opacity = 0.35 * s.opacity;
    let pr: number | null = null;
    if (s.pulse) {
      pr = noiseRingMeters(s.pulse.meters * (mask ?? 1)) * (0.7 + 0.5 * s.pulse.k);
      this.pulse.visible = true;
      this.pulse.scale.setScalar(pr);
      this.pulse.material.opacity = 0.65 * (1 - s.pulse.k);
    } else this.pulse.visible = false;
    // P2-076 attempt 2: in a tube every vertex off the floor strip is pressed onto its edge (the ring becomes two arcs
    // joined along the floor's edges), so the flat ring never cuts across the round walls. Geometry only: a shader clip
    // made a program of its own that region_travel counted as a leak.
    if (s.strip) {
      for (const m of [this.ink, this.ghost, this.ring, this.fill, this.pulse]) if (m.visible) this.pressToStrip(m, s.strip.yaw, s.strip.halfWidth);
      this.stripOn = true;
    } else if (this.stripOn) {
      for (const m of [this.ink, this.ghost, this.ring, this.fill, this.pulse]) this.restore(m);
      this.stripOn = false;
    }
    this.last = {
      radius: showRing ? Number(r.toFixed(3)) : 0,
      pulse: pr === null ? null : Number(pr.toFixed(3)),
      visible: showRing || pr !== null,
      y: Number(s.pos[1].toFixed(4)),
      strip: s.strip ? Number(s.strip.halfWidth.toFixed(3)) : null,
      masked: mask === null ? null : Number(mask.toFixed(3)),
      full: mask === null ? null : Number(full.toFixed(3)),
      tint: mask === null ? 'cyan' : 'masked',
    };
  }

  /**
   * Presses the mesh's rest shape into the strip |across| <= halfWidth (world meters) round the ring's centre. The mesh
   * lies flat (rotation.x -PI/2: geometry (x, y) is world (x, -z)) and is scaled by its own radius.
   */
  private pressToStrip(m: THREE.Mesh, yaw: number, halfWidth: number): void {
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    let base = this.base.get(m);
    if (!base) {
      base = Float32Array.from(pos.array as ArrayLike<number>);
      this.base.set(m, base);
    }
    // World across (cos yaw, -sin yaw) is geometry (cos yaw, sin yaw).
    const cx = Math.cos(yaw);
    const cy = Math.sin(yaw);
    const lim = halfWidth / Math.max(1e-4, m.scale.x);
    const arr = pos.array as Float32Array;
    for (let i = 0; i < base.length; i += 3) {
      const x = base[i] ?? 0;
      const y = base[i + 1] ?? 0;
      const d = x * cx + y * cy;
      const over = Math.abs(d) > lim ? d - Math.sign(d) * lim : 0;
      arr[i] = x - over * cx;
      arr[i + 1] = y - over * cy;
      arr[i + 2] = base[i + 2] ?? 0;
    }
    pos.needsUpdate = true;
  }

  private restore(m: THREE.Mesh): void {
    const base = this.base.get(m);
    if (!base) return;
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    (pos.array as Float32Array).set(base);
    pos.needsUpdate = true;
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const m of [this.ink, this.ghost, this.ring, this.fill, this.pulse]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
