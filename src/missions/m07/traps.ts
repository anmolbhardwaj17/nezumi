import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { ColliderDesc } from '../../physics/colliders';
import { PropKit } from '../../world/prefabs/propKit';
import { installOccluderDither } from '../../render/occluderDither';
import { CAGE_PLATE } from './data';

/**
 * M07's traps (P2-030), built from the library prefabs (`glue_trap`, `cage_trap`) with the few moving parts the mission
 * needs on top: the glue trap's paper flap that peels up as Haru gnaws it, and the cage's sliding door and its trigger
 * string (a twine line from the door's latch over the roof and down the back to the bait lever). Pure helpers
 * (`insideCage`, `cageColliders`) are unit tested; the kits are three objects the script adds with `addObject`.
 */

const TWINE = 0xe2d6b8;
const TWINE_R = 0.0016;

/** A thin twine segment from `a` to `b` (local), as a cylinder. */
function twine(a: THREE.Vector3, b: THREE.Vector3, mat: THREE.Material): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const geo = new THREE.CylinderGeometry(TWINE_R, TWINE_R, len, 5, 1);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.castShadow = false;
  return m;
}

/** The flap's stand by the binding's step (rad) and how far the tear lines run north from the edge (m, of `TEAR_LEN`). */
const FLAP_UP = [0, 0.42, 0.85, 2.9] as const;
const FLAP = { w: 0.11, d: 0.052 } as const;
/** P6-051: the tear runs to Kobu's near feet (his flank is 6 cm in from the edge). */
const TEAR_LEN = 0.058;
const TEAR_K = [0, 0.45, 0.85, 1] as const;

/**
 * Kobu's glue trap: the library prefab and the paper under his near feet, cut free in steps as Haru chews (P6-051): two tear
 * lines run in from the south edge, the strip between them peels up toward Haru, and on the release it folds right over onto
 * the floor with the dark gap showing where it was, so the way out is there to see.
 */
export class GlueTrapKit {
  readonly object = new THREE.Group();
  private readonly kit = new PropKit();
  private readonly flap: THREE.Mesh;
  private readonly flapMat: THREE.MeshStandardMaterial;
  private readonly glueMat: THREE.MeshStandardMaterial;
  private readonly tearMat: THREE.MeshStandardMaterial;
  private readonly tears: THREE.Mesh[] = [];
  private readonly gap: THREE.Mesh;
  private readonly geos: THREE.BufferGeometry[] = [];
  private angle = 0;
  private want = 0;

  constructor(at: Vec3Tuple, depth: number) {
    this.object.name = 'm07_glue_trap';
    this.object.add(this.kit.object('glue_trap'));
    // The flap: a strip of the cardboard backing along the south edge, hinged on the edge, folding up as it is chewed loose;
    // glue on its under side. The hinge is the south edge, so it folds toward Haru.
    this.flapMat = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.9 });
    this.glueMat = new THREE.MeshStandardMaterial({ color: 0xc4ae68, roughness: 0.55 });
    this.tearMat = new THREE.MeshStandardMaterial({ color: 0x241a10, roughness: 1 });
    const geo = new THREE.BoxGeometry(FLAP.w, 0.003, FLAP.d);
    geo.translate(0, 0.0015, -FLAP.d / 2);
    const under = new THREE.BoxGeometry(FLAP.w - 0.004, 0.001, FLAP.d - 0.004);
    under.translate(0, -0.0002, -FLAP.d / 2);
    this.flap = new THREE.Mesh(geo, this.flapMat);
    this.flap.add(new THREE.Mesh(under, this.glueMat));
    this.flap.position.set(0, 0.0145, depth / 2 - 0.004);
    this.flap.visible = false;
    this.object.add(this.flap);
    // The gap the strip leaves: the bare floor, dark, in the glue's face.
    const gapGeo = new THREE.BoxGeometry(FLAP.w - 0.006, 0.0006, FLAP.d - 0.008);
    this.gap = new THREE.Mesh(gapGeo, this.tearMat);
    this.gap.position.set(0, 0.0146, depth / 2 - 0.004 - FLAP.d / 2);
    this.gap.visible = false;
    this.object.add(this.gap);
    // The two tear lines, scaled along z by the step.
    const tearGeo = new THREE.BoxGeometry(0.0024, 0.0008, 1);
    tearGeo.translate(0, 0, -0.5);
    for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(tearGeo, this.tearMat);
      t.position.set(sx * (FLAP.w / 2 + 0.001), 0.0148, depth / 2 - 0.004);
      t.visible = false;
      this.tears.push(t);
      this.object.add(t);
    }
    this.geos.push(geo, under, gapGeo, tearGeo);
    this.object.position.set(...at);
    this.object.updateMatrixWorld(true);
    installOccluderDither(this.object);
  }

  /** The paper's step (`gnawStage`, 3 through): the tears run in and the strip peels; `step` eases it there. */
  setStage(stage: number): void {
    const s = Math.min(3, Math.max(0, stage));
    this.want = FLAP_UP[s] as number;
    const k = TEAR_K[s] as number;
    for (const t of this.tears) {
      t.visible = k > 0;
      t.scale.z = Math.max(0.001, k * TEAR_LEN);
    }
    this.gap.visible = s >= 2;
    this.gap.scale.z = s >= 3 ? 1 : 0.6;
  }

  /** 0..1 of the paper chewed through between steps: a bite shows at once (a small lift from the first bite). */
  setTorn(k: number): void {
    const t = Math.min(1, Math.max(0, k));
    this.flap.visible = t > 0.02;
    if (this.want < (FLAP_UP[2] as number)) this.want = Math.max(this.want, t * (FLAP_UP[2] as number) * 0.9);
  }

  /** Eases the flap to its step (a sim or render step, s). */
  step(dt: number): void {
    this.angle += (this.want - this.angle) * (1 - Math.exp(-14 * dt));
    this.flap.rotation.x = this.angle;
  }

  /** Straight to the end (a restart after the release). */
  setFreed(): void {
    this.setStage(3);
    this.flap.visible = true;
    this.angle = this.want;
    this.flap.rotation.x = this.angle;
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const g of this.geos) g.dispose();
    this.flapMat.dispose();
    this.glueMat.dispose();
    this.tearMat.dispose();
    this.kit.dispose();
  }
}

/** Are a rat's feet on the trigger plate of the cage at (cx, cz) (long axis along x, door end east)? The armed trap springs then. */
export function insideCage(feet: Vec3Tuple, cx: number, cz: number): boolean {
  const dx = feet[0] - cx;
  return dx > CAGE_PLATE.x0 && dx < CAGE_PLATE.x1 && Math.abs(feet[2] - cz) < CAGE_PLATE.halfZ && feet[1] < 0.1;
}

/** The library cage's colliders (yaw 0) in world space at (x, 0, z): roof, two sides, the back wall; the door end is open. */
export function cageColliders(x: number, z: number, tag: string, specs: ReadonlyArray<{ shape: string; pos?: number[]; half?: number[] }>): ColliderDesc[] {
  const out: ColliderDesc[] = [];
  for (const s of specs) {
    if (s.shape !== 'box' || !s.pos || !s.half) continue;
    out.push({ shape: 'box', pos: [x + (s.pos[0] ?? 0), s.pos[1] ?? 0, z + (s.pos[2] ?? 0)], half: [s.half[0] ?? 0, s.half[1] ?? 0, s.half[2] ?? 0], tag, surface: 'metal' });
  }
  return out;
}

/** Cage frame numbers (the library `cage_trap`): length along x, width along z, height. */
const CAGE = { L: 0.32, W: 0.125, H: 0.145 } as const;
/** The door's swing while the trap is set (rad: hinged at the top of the open end, swung up and in under the roof), and the drop (s). */
const DOOR_SET = -1.45;
const DROP_S = 0.12;

/**
 * The cage over the drain: the library prefab, the door at its east end (hinged at the top, swung up and in under the roof
 * while the trap is set), the trigger string from the door's free edge under the roof back to the back wall and down its
 * outside to the bait lever (the bite), and its colliders' specs. `cut()` shows the string chewed through (a short loose end
 * under the roof's back edge, the stub on the lever); `snap()` swings the door down shut.
 */
export class CageKit {
  readonly object = new THREE.Group();
  private readonly kit = new PropKit();
  private readonly door = new THREE.Group();
  private readonly twineMat = new THREE.MeshStandardMaterial({ color: TWINE, roughness: 0.95 });
  private readonly wireMat: THREE.MeshStandardMaterial;
  private readonly pegMat = new THREE.MeshStandardMaterial({ color: 0xc89a3c, roughness: 0.4, metalness: 0.5 });
  private readonly down: THREE.Mesh;
  private readonly loose: THREE.Mesh;
  private readonly stub: THREE.Mesh;
  private readonly geos: THREE.BufferGeometry[] = [];
  private dropT = -1;
  readonly specs: ReadonlyArray<{ shape: string; pos?: number[]; half?: number[] }>;

  constructor(at: Vec3Tuple) {
    this.object.name = 'm07_cage_trap';
    this.object.add(this.kit.object('cage_trap'));
    this.specs = (this.kit.def('cage_trap').colliders?.() ?? []) as ReadonlyArray<{ shape: string; pos?: number[]; half?: number[] }>;
    this.wireMat = new THREE.MeshStandardMaterial({ color: 0xc4c8ce, roughness: 0.45, metalness: 0.45 });
    // The door: a wire panel hanging from its hinge at the top of the open end (vertical bars, three rails).
    const dh = CAGE.H - 0.008;
    const bar = new THREE.BoxGeometry(0.003, dh, 0.003);
    const rail = new THREE.BoxGeometry(0.003, 0.003, CAGE.W - 0.012);
    this.geos.push(bar, rail);
    for (let i = 0; i <= 5; i++) {
      const m = new THREE.Mesh(bar, this.wireMat);
      m.position.set(0, -dh / 2, -CAGE.W / 2 + 0.008 + (i * (CAGE.W - 0.016)) / 5);
      this.door.add(m);
    }
    for (const y of [-dh + 0.002, -dh / 2, -0.002]) {
      const m = new THREE.Mesh(rail, this.wireMat);
      m.position.set(0, y, 0);
      this.door.add(m);
    }
    this.door.position.set(CAGE.L / 2 - 0.006, CAGE.H - 0.004, 0);
    this.door.rotation.z = DOOR_SET;
    this.object.add(this.door);
    // The string: from the set door's free edge back under the roof to the back wall, then down its outside to the bait
    // lever (a brass peg through the wall), where Haru bites it.
    const edge = new THREE.Vector3(CAGE.L / 2 - 0.006 + Math.sin(DOOR_SET) * dh, CAGE.H - 0.004 - Math.cos(DOOR_SET) * dh - 0.004, 0);
    const backIn = new THREE.Vector3(-CAGE.L / 2 + 0.006, CAGE.H - 0.012, 0);
    const backOut = new THREE.Vector3(-CAGE.L / 2 - 0.006, CAGE.H - 0.016, 0);
    const lever = new THREE.Vector3(-CAGE.L / 2 - 0.012, 0.04, 0);
    const over = twine(edge, backIn, this.twineMat);
    const through = twine(backIn, backOut, this.twineMat);
    this.down = twine(backOut, lever, this.twineMat);
    this.loose = twine(backOut, new THREE.Vector3(backOut.x - 0.004, backOut.y - 0.035, 0.004), this.twineMat);
    this.stub = twine(lever, new THREE.Vector3(lever.x - 0.002, lever.y + 0.018, 0), this.twineMat);
    this.loose.visible = this.stub.visible = false;
    for (const m of [over, through, this.down, this.loose, this.stub]) {
      this.geos.push(m.geometry);
      this.object.add(m);
    }
    const pegGeo = new THREE.CylinderGeometry(0.003, 0.003, 0.03, 6);
    pegGeo.rotateZ(Math.PI / 2);
    this.geos.push(pegGeo);
    const peg = new THREE.Mesh(pegGeo, this.pegMat);
    peg.position.set(-CAGE.L / 2 - 0.004, 0.04, 0);
    this.object.add(peg);
    this.object.position.set(...at);
    this.object.updateMatrixWorld(true);
    installOccluderDither(this.object);
  }

  /** P6-051: the string thins in steps where the teeth work (`gnawStage`). */
  setStage(stage: number): void {
    const k = stage >= 2 ? 0.34 : stage === 1 ? 0.66 : 1;
    this.down.scale.set(k, 1, k);
  }

  /** The string chewed through: the door stays up, the trigger pulls nothing. */
  cut(): void {
    this.down.visible = false;
    this.loose.visible = this.stub.visible = true;
  }

  /** The door slams down (the armed trap sprung). */
  snap(): void {
    if (this.dropT < 0) this.dropT = 0;
  }

  get snapped(): boolean {
    return this.dropT >= 0;
  }

  /** Animates the door drop (render or sim time, s). */
  step(dt: number): void {
    if (this.dropT < 0 || this.dropT >= DROP_S) return;
    this.dropT = Math.min(DROP_S, this.dropT + dt);
    const k = this.dropT / DROP_S;
    this.door.rotation.z = DOOR_SET * (1 - k * k);
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const g of this.geos) g.dispose();
    this.twineMat.dispose();
    this.wireMat.dispose();
    this.pegMat.dispose();
    this.kit.dispose();
  }
}
