import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MorningDebris } from '../../systems/morning';
import { woodGrainTexture } from '../../render/detailTex';
import { softenMap } from '../../render/mapSoften';
import { texAnisotropy } from '../../render/textureQuality';

const COLOR: Record<MorningDebris['kind'], number> = { tile: 0x3e4246, plank: 0x6e5c46, twig: 0x3a2c1e, cloth: 0x2f6fa0, sign: 0xd8c483 };
/**
 * P7-264: a plank's sawn and split edges show paler raw wood, so the board keeps a light outline on the dark wet mat
 * (P7-291 verifier: the planks read as dark slabs from a distance).
 */
const PLANK_EDGE = 0xb09670;
/** P7-264: a roof tile shard's broken edges show the paler fired clay core (the shards read as dark slabs on the mat). */
const TILE_EDGE = 0x8a8682;
/** Every piece is flat (under 4 cm over the floor): the rat steps over it, so none needs a collider. */
const HEIGHT = 0.035;

/**
 * A storm-broken board: square sawn end, a jagged split end, 2.4 cm thick, centred on its middle (P7-291: a plain pale box
 * read as a stray untextured plank; this one is weathered, tapered and splintered like real debris).
 */
function brokenPlank(len: number): THREE.BufferGeometry {
  const w = 0.1;
  const a = len / 2;
  const sh = new THREE.Shape();
  sh.moveTo(-a, -w / 2);
  sh.lineTo(a - 0.03, -w / 2);
  sh.lineTo(a + 0.045, -w * 0.18);
  sh.lineTo(a - 0.035, w * 0.05);
  sh.lineTo(a + 0.02, w * 0.3);
  sh.lineTo(a - 0.05, w / 2);
  sh.lineTo(-a, w / 2);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.024, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  g.translate(0, 0.012, 0);
  return g;
}

function shape(d: MorningDebris): THREE.BufferGeometry {
  const s = d.size ?? 0.25;
  switch (d.kind) {
    case 'tile': return new THREE.BoxGeometry(0.2, 0.012, 0.14);
    case 'plank': return brokenPlank(s);
    case 'twig': { const g = new THREE.CylinderGeometry(0.006, 0.012, 0.36, 5); g.rotateZ(Math.PI / 2); return g; }
    case 'cloth': return new THREE.BoxGeometry(s, 0.006, s * 0.7);
    case 'sign': return new THREE.BoxGeometry(0.46, 0.015, 0.3);
  }
}

/**
 * P7-264: the planks' fibre: the shared wood grain repeats per metre of board (U along the board, V across it) and its
 * strength. P7-327: fewer, broader streaks across the 10 cm board at full strength (at 4 by 4 and 0.7 the fibre blurred
 * into a flat tan at play distance).
 */
export const PLANK_GRAIN = { repeat: [3, 1.4], strength: 1.0 } as const;

/**
 * The storm's flat debris as one merged, vertex coloured mesh laid on the floor heights `groundAt` gives: two groups,
 * the rest (one plain material) and the planks (P7-264: the shared wood grain as a grey map, no texture MB), two draws.
 */
export function buildMorningDebris(list: readonly MorningDebris[], groundAt: (x: number, z: number, from: number) => number | null): THREE.Mesh | null {
  if (list.length === 0) return null;
  const parts: THREE.BufferGeometry[] = [];
  const planks: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const edge = new THREE.Color(PLANK_EDGE);
  const tileEdge = new THREE.Color(TILE_EDGE);
  for (const d of list) {
    // The UVs stay (metres over the shape: U along a plank's length), every piece keeps them so the merge lines up.
    const g = shape(d).toNonIndexed();
    const y = groundAt(d.x, d.z, (d.y ?? 0) + 0.5) ?? d.y ?? 0;
    const h = Math.min(HEIGHT, (g.boundingBox?.max.y ?? 0.012) || 0.012);
    q.setFromAxisAngle(up, d.yaw);
    m.compose(new THREE.Vector3(d.x, y + 0.004 + h, d.z), q, new THREE.Vector3(1, 1, 1));
    color.setHex(COLOR[d.kind]);
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    for (let i = 0; i < n; i++) {
      // Weathering: boards darken toward the split end and the grain varies a little along the length.
      const k = d.kind === 'plank' ? 0.8 + 0.3 * (1 - (pos.getX(i) / ((d.size ?? 0.25) / 2) + 1) / 2) + 0.07 * Math.sin(pos.getX(i) * 31) : 1;
      const side = Math.abs(nrm.getY(i)) < 0.5;
      const base = side && d.kind === 'plank' ? edge : side && d.kind === 'tile' ? tileEdge : color;
      c.set([base.r * k, base.g * k, base.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.applyMatrix4(m);
    (d.kind === 'plank' ? planks : parts).push(g);
  }
  const count = (list: THREE.BufferGeometry[]): number => list.reduce((a, g) => a + g.getAttribute('position').count, 0);
  const nRest = count(parts);
  const nPlanks = count(planks);
  const all = [...parts, ...planks];
  const geo = mergeGeometries(all, false);
  for (const g of all) g.dispose();
  if (!geo) return null;
  geo.clearGroups();
  if (nRest > 0) geo.addGroup(0, nRest, 0);
  if (nPlanks > 0) geo.addGroup(nRest, nPlanks, 1);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const wood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const grain = woodGrainTexture().clone();
  grain.name = 'morning_plank_grain';
  grain.repeat.set(PLANK_GRAIN.repeat[0], PLANK_GRAIN.repeat[1]);
  grain.anisotropy = texAnisotropy();
  wood.map = grain;
  softenMap(wood, { mean: 0.5, strength: PLANK_GRAIN.strength, min: 0.5, max: 1.5, mono: true });
  wood.addEventListener('dispose', () => grain.dispose());
  const mesh = new THREE.Mesh(geo, [mat, wood]);
  mesh.name = 'morning_debris';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
