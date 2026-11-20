import * as THREE from 'three';
import type { BoxColliderDesc } from '../../physics/colliders';
import { WIN_AC } from '../../world/regions/rooftops/eastLayout';
import { SurfaceKit, tileBoxUVs, tileOf } from '../../world/prefabs/geom';
import { PLANK_SLIDE, SILL_PLANK } from './data';

/**
 * M27's plank back from Mori's sill (P6-080): two weathered slats side by side with a rope band near each end, lying from the
 * window unit's sun board over the slot to the sill's outer edge (`SILL_PLANK`). One tilted box collider (wood underfoot).
 * P7-179: the slats are old boards (`tex_wood_old` with its shared wood fibre detail, one board of the texture per slat, each
 * slat its own stretch and shade), and the plank slides into place (`slide`, `PLANK_SLIDE`). Built at run time by the script,
 * outside the region's bake.
 */
export interface SillPlankKit {
  object: THREE.Object3D;
  colliders(): BoxColliderDesc[];
  /** P7-179: the slide's progress, 0 (up over the window unit, `PLANK_SLIDE.dist` m back along its line) to 1 (in place). */
  slide(k: number): void;
  dispose(): void;
}

/**
 * P7-179: each slat's board of `tex_wood_old` (V range of the texture, one board about 0.11 of a tile tall, so a 10.6 cm slat
 * shows one board and its edge seams, not a seam down its middle), its stretch along U, and its tint (two old boards, one a
 * shade greyer).
 */
const SLATS = [
  { side: -1, v0: 0.575, u0: 0.13, tint: 0xd6bc9a },
  { side: 1, v0: 0.46, u0: 0.61, tint: 0xbca88e },
] as const;

/** The plank's tilt about z (radians, negative: it runs down to the east) and its length along that tilt. */
const P = SILL_PLANK;
const SLOPE = Math.atan2(P.y1 - P.y0, P.x1 - P.x0);
const LEN = Math.hypot(P.x1 - P.x0, P.y1 - P.y0);
/** The box's centre: the underside's middle, half a thickness up along the tilted normal. */
const CENTRE: [number, number, number] = [(P.x0 + P.x1) / 2 - (Math.sin(SLOPE) * P.t) / 2, (P.y0 + P.y1) / 2 + (Math.cos(SLOPE) * P.t) / 2, P.z];
const QUAT: [number, number, number, number] = [0, 0, Math.sin(SLOPE / 2), Math.cos(SLOPE / 2)];
/** Over the east parapet, between the window unit's edge and the slot (clear of the pigeon spikes under it). */
const WEST_BATTEN_X = WIN_AC.x1 + 0.1;

export function plankColliders(): BoxColliderDesc[] {
  return [{ shape: 'box', pos: [...CENTRE], half: [LEN / 2, P.t / 2, P.half], rot: [...QUAT], surface: 'wood', tag: 'm27_plank' }];
}

export function createSillPlank(): SillPlankKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const kit = new SurfaceKit();
  const geo = <T extends THREE.BufferGeometry>(g: T): T => (geos.push(g), g);
  const mat = (color: number, roughness = 0.92): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
    mats.push(m);
    return m;
  };
  const group = new THREE.Group();
  group.name = 'm27_plank';
  // The tilted frame: x along the plank, y its normal, z across.
  const frame = new THREE.Group();
  frame.position.set(...CENTRE);
  frame.rotation.z = SLOPE;
  group.add(frame);
  // Two slats with a hairline gap, two old boards (not one new plank): the texture's boards run along U, the slat's length.
  const gap = 0.008;
  const slatW = P.half - gap / 2;
  const tile = tileOf('tex_wood_old');
  for (const s of SLATS) {
    const g = geo(tileBoxUVs(new THREE.BoxGeometry(LEN, P.t, slatW), LEN, P.t, slatW, tile));
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + s.u0, uv.getY(i) + s.v0);
    uv.needsUpdate = true;
    const slat = new THREE.Mesh(g, kit.surface({ texture: 'tex_wood_old', tint: s.tint, wet: false }));
    slat.position.z = s.side * (gap / 2 + slatW / 2);
    slat.castShadow = true;
    slat.receiveShadow = true;
    frame.add(slat);
  }
  // A batten under each end across both slats (it keeps them together), and a rope band round the slats near each end.
  const battenGeo = geo(new THREE.BoxGeometry(0.045, 0.018, P.half * 2 - 0.01));
  const ropeGeo = geo(new THREE.BoxGeometry(0.022, P.t + 0.008, P.half * 2 + 0.01));
  const batten = mat(0x342a21);
  const rope = mat(0x857452, 0.98);
  // The battens hang in the open (west: over the parapet past the unit's edge; east: just inside the slot, off the sill's edge).
  const local = (x: number): number => (x - (P.x0 + P.x1) / 2) / Math.cos(SLOPE);
  for (const x of [local(WEST_BATTEN_X), local(P.x1 - 0.1)]) {
    const b = new THREE.Mesh(battenGeo, batten);
    b.position.set(x, -P.t / 2 - 0.009, 0);
    frame.add(b);
  }
  for (const x of [local(P.x0 + 0.12), local(P.x1 - 0.17)]) {
    const r = new THREE.Mesh(ropeGeo, rope);
    r.position.set(x, 0, 0);
    frame.add(r);
  }
  const dir = new THREE.Vector3(Math.cos(SLOPE), Math.sin(SLOPE), 0);
  const slide = (k: number): void => {
    const back = (1 - Math.min(1, Math.max(0, k))) * PLANK_SLIDE.dist;
    frame.position.set(CENTRE[0] - dir.x * back, CENTRE[1] - dir.y * back + PLANK_SLIDE.lift * (back / PLANK_SLIDE.dist), CENTRE[2]);
  };
  return {
    object: group,
    colliders: plankColliders,
    slide,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      kit.dispose();
    },
  };
}
