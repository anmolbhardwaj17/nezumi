import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boxFromBounds, type ColliderDesc } from '../physics/colliders';
import { PartBuilder, triangleCount } from '../world/prefabs/parts';
import { KEEPSAKE_SHELF, keepsakeSlot } from '../world/regions/den/layout';
import { KEEPSAKE_SHAPES, shinyMat } from './keepsakeShapes';

/**
 * Haru's keepsake shelf (P6-005): a low two tier stand against the den's west wall by his nest, built from what rats find
 * (two old wooden rulers on bottle caps and matchboxes), a small dark felt ring in every slot and one keepsake on each ring
 * of a finished core mission. A hub overlay like the raid's dressing (`denAftermath.ts`): dynamic meshes added at the hub's
 * load and taken away at its exit, so the den keeps its bake (no rebake, no light) and missions never show it. Two draw
 * calls, matte and shiny, plus one for the small ring round the keepsake Haru stands at. The collider stands 1 m tall so a
 * rat never lands among the keepsakes.
 */
const WOOD = 0x8f6f4c;
const WOOD_DARK = 0x7a5c3e;
const TICK = 0x35261a;
/** A ring a shade under the plank: where a keepsake sits, and an empty one reads as a place kept, not a hole. */
const FELT = 0x5a4029;
const FOCUS_RING = { R: 0.0275, r: 0.0011, color: 0xd9b57a } as const;
/** How much of its own colour a surface gives off (M04's capsule does the same): the west room's red lantern would turn every keepsake one red. No light is added. */
const LIFT = { matte: 0.13, shiny: 0.1 } as const;
/** Bottle caps under the front tier and matchboxes under the back tier, along the shelf (0..1). */
const FEET = [0.03, 0.2, 0.4, 0.6, 0.8, 0.97];
const BOXES = [0.04, 0.5, 0.96];
/** The collider stands this far past the front tier: a rat walking straight at it stops with its nose at the edge, off the keepsakes. */
const NOSE_ROOM = 0.06;

/** The stand, in den coordinates. */
function stand(b: PartBuilder): void {
  const S = KEEPSAKE_SHELF;
  const zAt = (t: number): number => S.zNest + t * (S.zFar - S.zNest);
  const len = S.zNest - S.zFar;
  const mid = zAt(0.5);
  for (const [t, tint] of [[S.front, WOOD], [S.back, WOOD_DARK]] as const) {
    b.box('paint', tint, [t.x1 - t.x0, S.plank, len], { at: [(t.x0 + t.x1) / 2, t.top - S.plank / 2, mid] });
  }
  // The ruler's marks along the front edge of the front tier: a tall mark every 10 cm.
  const front = S.front;
  for (let i = 0; i <= Math.round(len / 0.02); i++) {
    const h = i % 5 === 0 ? 0.0085 : 0.0045;
    b.box('paint', TICK, [0.0006, h, 0.0012], { at: [front.x1 + 0.0002, front.top - h / 2, S.zFar + 0.01 + i * 0.02 - 0.01] });
  }
  FEET.forEach((t, i) => {
    const h = front.top - S.plank;
    b.cyl('metal', i % 2 === 0 ? 0x8d3a30 : 0x8a8d8e, 0.021, 0.0245, h, { at: [(front.x0 + front.x1) / 2 + 0.008, h / 2, zAt(t)] }, 12);
  });
  const back = S.back;
  BOXES.forEach((t, i) => {
    const h = back.top - S.plank;
    const z = zAt(t);
    const x = (back.x0 + back.x1) / 2;
    b.box('paper', 0x8d7c5e, [0.085, h, 0.055], { at: [x, h / 2, z], rot: [0, (i - 1) * 0.04, 0] });
    b.box('paint', 0x9a3a2e, [0.0007, h * 0.55, 0.032], { at: [x + 0.0428, h * 0.5, z] });
  });
  // A dark ring in every slot: the keepsake's contact shade, and the empty ones show what is still to come.
  for (let i = 0; i < S.slots; i++) {
    const p = keepsakeSlot(i);
    b.cyl('cloth', FELT, 0.022, 0.022, 0.001, { at: [p.x, p.y + 0.0005, p.z] }, 14);
  }
}

export interface KeepsakeShelf {
  object: THREE.Group;
  colliders: ColliderDesc[];
  /** The ring round a slot's keepsake (null: none). */
  focus(slot: number | null): void;
  dispose(): void;
  describe(): Record<string, unknown>;
}

/** A vertex coloured surface that gives off `lift` of its own colour. */
function lifted(roughness: number, metalness: number, lift: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * ${lift.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => `keepsake_lift_${lift}`;
  return m;
}

/** A keepsake's mesh parts for a slot (a shelf's and a test's). */
export function placeKeepsake(b: PartBuilder, id: string, slot: number): void {
  const draw = KEEPSAKE_SHAPES[id];
  if (!draw) return;
  const p = keepsakeSlot(slot);
  // Turned to the room, a little off square so the row reads as set down by paw.
  const jitter = ((slot * 7) % 5) * 0.09 - 0.18;
  b.group({ at: [p.x, p.y + 0.001, p.z], rot: [0, Math.PI / 2 + jitter, 0] }, () => draw(b));
}

/** P6-005: the shelf with the keepsakes on `shown` (`DenHub.populate`). */
export function buildKeepsakeShelf(shown: ReadonlyArray<{ id: string; slot: number }>): KeepsakeShelf {
  const b = new PartBuilder();
  stand(b);
  for (const k of shown) placeKeepsake(b, k.id, k.slot);
  const built = b.build();
  const object = new THREE.Group();
  object.name = 'den_keepsake_shelf';
  const matte: THREE.BufferGeometry[] = [];
  const shiny: THREE.BufferGeometry[] = [];
  for (const [mat, g] of built) (shinyMat(mat) ? shiny : matte).push(g);
  // A dim room turns high metalness black (M04's capsule found the same): brass and tin stay at a low metalness.
  const mats = [lifted(0.68, 0, LIFT.matte), lifted(0.3, 0.38, LIFT.shiny)];
  const geos: THREE.BufferGeometry[] = [];
  const tris = triangleCount(built.values());
  [matte, shiny].forEach((list, i) => {
    const mat = mats[i];
    if (list.length === 0 || !mat) return;
    const g = list.length === 1 ? (list[0] as THREE.BufferGeometry) : (mergeGeometries(list, false) as THREE.BufferGeometry);
    if (list.length > 1) for (const p of list) p.dispose();
    g.computeBoundingSphere();
    geos.push(g);
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = i === 0 ? 'den_keepsakes_matte' : 'den_keepsakes_shiny';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    object.add(mesh);
  });
  const ringGeo = new THREE.TorusGeometry(FOCUS_RING.R, FOCUS_RING.r, 5, 28).rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: FOCUS_RING.color });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.name = 'den_keepsake_ring';
  ring.visible = false;
  object.add(ring);
  object.updateMatrixWorld(true);
  const S = KEEPSAKE_SHELF;
  let focused: number | null = null;
  return {
    object,
    colliders: [boxFromBounds([S.back.x0, 0, S.zFar], [S.front.x1 + NOSE_ROOM, 1, S.zNest], { tag: 'hub_shelf', surface: 'wood' })],
    focus(slot) {
      focused = slot;
      ring.visible = slot !== null;
      if (slot === null) return;
      const p = keepsakeSlot(slot);
      ring.position.set(p.x, p.y + 0.0022, p.z);
      ring.updateMatrixWorld(true);
    },
    dispose() {
      for (const g of geos) g.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      for (const m of mats) m.dispose();
      object.removeFromParent();
    },
    describe: () => ({ shown: shown.length, triangles: tris, meshes: object.children.length, focused }),
  };
}
