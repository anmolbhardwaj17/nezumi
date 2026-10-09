import * as THREE from 'three';
import type { GroundFn } from '../feet';
import { gradient, profileFields, raycast, type V2 } from '../spine/field';
import { SURFACE, type SurfaceSpec } from '../spine/surfaceFollow';

/**
 * rat_lab's corner course (P2-081, VERIFY.md rubric 17): five surface transitions, each a solid prop and a plane the
 * spine follows in. The hero's lead runs along the spine path at a set speed and the surface follow does the rest, so a
 * 12 frame side view sequence and a probe over every 60 Hz step show the spine curving through the corner.
 *
 * - floor_wall: walking at a 0.42 m block, the front goes up its face first, then the hind legs.
 * - wall_top: climbing the last of a 0.30 m block's face, over its top edge (the pull up's limbs, `crest`) onto the top.
 * - top_wall: walking off the top of a 0.30 m block head first, over its edge and down the face.
 * - outside: climbing sideways along a pillar's face, round its vertical outside corner onto the next face.
 * - pipe: over a 3 cm radius pipe lying across the floor (up, over the top, down the far side).
 */

export type CornerName = 'floor_wall' | 'wall_top' | 'top_wall' | 'outside' | 'pipe';
export const CORNER_NAMES: readonly CornerName[] = ['floor_wall', 'wall_top', 'top_wall', 'outside', 'pipe'];
export const isCornerName = (s: unknown): s is CornerName => typeof s === 'string' && (CORNER_NAMES as readonly string[]).includes(s);

export interface CornerDef {
  name: CornerName;
  spec: SurfaceSpec;
  /** The plane in the world: origin, forward (+x), up (+y); lateral (the rat's left) is up x forward. */
  origin: [number, number, number];
  forward: [number, number, number];
  up: [number, number, number];
  /** Where the lead starts (plane point, snapped to the spine path), its speed (m/s) and how long the move runs (s). */
  lead: V2;
  speed: number;
  duration: number;
  /** Holds the climb pose all along (a wall the whole way: the frame's floor is itself a wall). */
  climb: boolean;
  /** Over an edge: the crest clip's progress runs while the lead goes from `crest[0]` to `crest[1]` m of arc past the edge point. */
  crest?: { edge: V2; from: number; to: number };
  /** Side view: the camera looks at this plane point from `dist` m out on the lateral axis (moved `off` in the plane). */
  camera: { center: V2; dist: number; off?: V2 };
  /** Lateral half width of the prop (m): the solid is extruded this far either side of the plane. */
  halfWidth: number;
}

const BLOCK = { tall: 0.42, low: 0.3, depth: 0.8, half: 0.25 } as const;
export const LAB_PIPE = { r: 0.03 } as const;
const PILLAR = { side: 0.7, height: 0.27, at: 0.24 } as const;

export function cornerDef(name: CornerName): CornerDef {
  const hs = SURFACE.spineHeight;
  switch (name) {
    case 'floor_wall':
      return {
        name,
        spec: { key: 'lab_floor_wall', ...profileFields({ floor: 0, blocks: [{ x0: 0, x1: BLOCK.depth, y0: -1, y1: BLOCK.tall }] }), start: { x: -0.5, y: hs }, dir: { x: 1, y: 0 }, back: 0.4, ahead: 1.1 },
        origin: [0, 0, 0],
        forward: [0, 0, 1],
        up: [0, 1, 0],
        lead: { x: -0.16, y: hs },
        speed: 0.36,
        duration: 1.25,
        climb: false,
        camera: { center: { x: -0.16, y: 0.17 }, dist: 0.68 },
        halfWidth: BLOCK.half,
      };
    case 'wall_top':
      return {
        name,
        spec: { key: 'lab_wall_top', ...profileFields({ floor: 0, blocks: [{ x0: 0, x1: BLOCK.depth, y0: -1, y1: BLOCK.low }], edges: [{ x: 0, y: BLOCK.low }] }), start: { x: -hs, y: 0.15 }, dir: { x: 0, y: 1 }, back: 0.6, ahead: 0.8 },
        origin: [0, 0, 0],
        forward: [0, 0, 1],
        up: [0, 1, 0],
        lead: { x: -hs, y: BLOCK.low - 0.04 },
        speed: 0.3,
        duration: 1.3,
        climb: false,
        crest: { edge: { x: 0, y: BLOCK.low + hs }, from: -0.03, to: 0.2 },
        camera: { center: { x: 0.02, y: BLOCK.low - 0.03 }, dist: 0.68 },
        halfWidth: BLOCK.half,
      };
    case 'top_wall':
      return {
        name,
        spec: { key: 'lab_top_wall', ...profileFields({ floor: 0, blocks: [{ x0: -BLOCK.depth, x1: 0, y0: -1, y1: BLOCK.tall }], edges: [{ x: 0, y: BLOCK.tall }] }), start: { x: -0.3, y: BLOCK.tall + hs }, dir: { x: 1, y: 0 }, back: 0.4, ahead: 0.9 },
        origin: [0, 0, 0],
        forward: [0, 0, 1],
        up: [0, 1, 0],
        lead: { x: -0.03, y: BLOCK.tall + hs },
        speed: 0.36,
        duration: 1.3,
        climb: false,
        camera: { center: { x: -0.03, y: BLOCK.tall - 0.06 }, dist: 0.68 },
        halfWidth: BLOCK.half,
      };
    case 'outside':
      return {
        name,
        spec: { key: 'lab_outside', ...profileFields({ blocks: [{ x0: -PILLAR.side, x1: 0, y0: -PILLAR.side, y1: 0 }], edges: [{ x: 0, y: 0 }] }), start: { x: -0.3, y: hs }, dir: { x: 1, y: 0 }, back: 0.4, ahead: 0.8 },
        origin: [0, PILLAR.at, 0],
        forward: [1, 0, 0],
        up: [0, 0, 1],
        lead: { x: -0.03, y: hs },
        speed: 0.3,
        duration: 1.3,
        climb: true,
        camera: { center: { x: -0.02, y: -0.04 }, dist: 0.66, off: { x: 0.12, y: 0.12 } },
        halfWidth: PILLAR.height / 2,
      };
    case 'pipe':
      return {
        name,
        spec: { key: 'lab_pipe', ...profileFields({ floor: 0, pipes: [{ cx: 0, cy: LAB_PIPE.r, r: LAB_PIPE.r }] }), start: { x: -0.4, y: hs }, dir: { x: 1, y: 0 }, back: 0.4, ahead: 1.0 },
        origin: [0, 0, 0],
        forward: [0, 0, 1],
        up: [0, 1, 0],
        lead: { x: -0.1, y: hs },
        speed: 0.36,
        duration: 1.3,
        climb: false,
        camera: { center: { x: -0.02, y: 0.08 }, dist: 0.68 },
        halfWidth: 0.4,
      };
  }
}

const v3 = (a: readonly number[]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

export function cornerFrame(d: CornerDef): { origin: THREE.Vector3; forward: THREE.Vector3; up: THREE.Vector3; lateral: THREE.Vector3 } {
  const origin = v3(d.origin);
  const forward = v3(d.forward).normalize();
  const up = v3(d.up).normalize();
  return { origin, forward, up, lateral: new THREE.Vector3().crossVectors(up, forward).normalize() };
}

/**
 * The ground straight down under (x, z) from yRef (the feet and the tail on the floor and the block top). Only where the
 * plane is upright (its up is the world's); otherwise the lab floor.
 */
export function cornerGround(d: CornerDef): GroundFn {
  const f = cornerFrame(d);
  const upright = f.up.y > 0.99;
  const solid = d.spec.solid;
  return (x, z, yRef) => {
    if (!upright) return { y: 0, nx: 0, ny: 1, nz: 0 };
    const px = (x - f.origin.x) * f.forward.x + (z - f.origin.z) * f.forward.z;
    const lat = (x - f.origin.x) * f.lateral.x + (z - f.origin.z) * f.lateral.z;
    const py = yRef - f.origin.y;
    if (Math.abs(lat) > d.halfWidth) return yRef >= 0 ? { y: 0, nx: 0, ny: 1, nz: 0 } : null;
    const t = raycast(solid, px, py, 0, -1, 0.5);
    if (t === null) return null;
    const n = gradient(solid, px, py - t + 1e-4);
    if (n.y < 0.5) return null;
    return { y: f.origin.y + py - t, nx: f.forward.x * n.x, ny: n.y, nz: f.forward.z * n.x };
  };
}

/** The prop meshes of a transition (world placed), one material. */
export function cornerMeshes(d: CornerDef, mat: THREE.Material): THREE.Mesh[] {
  const f = cornerFrame(d);
  const out: THREE.Mesh[] = [];
  const place = (geo: THREE.BufferGeometry, px: number, py: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.matrixAutoUpdate = false;
    const basis = new THREE.Matrix4().makeBasis(f.lateral, f.up, f.forward);
    const at = f.origin.clone().addScaledVector(f.forward, px).addScaledVector(f.up, py);
    m.matrix.copy(basis).setPosition(at);
    m.castShadow = true;
    m.receiveShadow = true;
    out.push(m);
    return m;
  };
  switch (d.name) {
    case 'floor_wall':
      place(new THREE.BoxGeometry(BLOCK.half * 2, BLOCK.tall, BLOCK.depth), BLOCK.depth / 2, BLOCK.tall / 2);
      break;
    case 'wall_top':
      place(new THREE.BoxGeometry(BLOCK.half * 2, BLOCK.low, BLOCK.depth), BLOCK.depth / 2, BLOCK.low / 2);
      break;
    case 'top_wall':
      place(new THREE.BoxGeometry(BLOCK.half * 2, BLOCK.tall, BLOCK.depth), -BLOCK.depth / 2, BLOCK.tall / 2);
      break;
    case 'outside': {
      // The pillar stands on the lab floor; in the plane it is the square (-side..0) x (-side..0).
      const g = new THREE.BoxGeometry(PILLAR.height, PILLAR.side, PILLAR.side);
      const m = place(g, -PILLAR.side / 2, -PILLAR.side / 2);
      // Lateral is world up here: lift it so it stands on the floor.
      m.matrix.elements[13] = PILLAR.height / 2;
      break;
    }
    case 'pipe': {
      const g = new THREE.CylinderGeometry(LAB_PIPE.r, LAB_PIPE.r, d.halfWidth * 2, 32);
      g.rotateZ(Math.PI / 2);
      place(g, 0, LAB_PIPE.r);
      break;
    }
  }
  return out;
}
