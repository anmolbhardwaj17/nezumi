import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../core/events';
import type { ColliderDesc } from '../../physics/colliders';
import { lineBinding, LINE_STYLES, type GnawBindingView } from '../../world/gnawBinding';
import { KUJO_CAGE, buildKujoCageMesh } from '../../world/raid/kujoCage';
import { boxFromBounds } from '../../physics/colliders';
import { BEAM, CAGES, type DeckCage } from './data';

/**
 * M46's props on the Kujo boat (P6-026). The three cages that open: the region's stacks are lashed scenery, these are the Kujo field cage
 * (`buildKujoCageMesh`, shut and open, one geometry of each for all three), each door tied with a lock string (`lineBinding`, P6-051's
 * rule: what holds a rat is drawn, frays in steps and whips back) and a wax seal on it. The group goes on the boat's group
 * (`stageRegion({boat: {attach}})`): the cages sail with her in the last scene. No texture: the cage's vertex colours.
 */
export interface CageView {
  string: GnawBindingView;
  /** The door drops (`instant`: a restart past it). */
  open(instant?: boolean): void;
}

export interface DeckProps {
  object: THREE.Object3D;
  cages: Record<string, CageView>;
  step(dt: number): void;
  dispose(): void;
}

export function buildDeckCages(): DeckProps {
  const root = new THREE.Group();
  root.name = 'm46_deck_cages';
  const shut = buildKujoCageMesh();
  const open = buildKujoCageMesh({ open: true });
  const seal = new THREE.MeshStandardMaterial({ color: 0x8a2a20, roughness: 0.42, metalness: 0.05 });
  const sealGeo = new THREE.SphereGeometry(0.009, 8, 6);
  const views: Record<string, CageView> = {};
  const strings: GnawBindingView[] = [];
  for (const c of CAGES) {
    const a = new THREE.Mesh(shut.geometry, shut.material);
    const b = new THREE.Mesh(open.geometry, open.material);
    for (const m of [a, b]) {
      m.position.set(...c.at);
      m.rotation.y = c.rot;
      m.name = `m46_cage_${c.id}`;
      m.castShadow = true;
      root.add(m);
    }
    b.visible = false;
    const string = lineBinding(c.latch, c.ring, { ...LINE_STYLES.string, radius: 0.0026 }, biteAt(c));
    root.add(string.object);
    strings.push(string);
    const wax = new THREE.Mesh(sealGeo, seal);
    wax.position.set(...c.latch);
    wax.scale.set(1.2, 0.8, 1);
    root.add(wax);
    views[c.id] = {
      string,
      open(instant = false): void {
        a.visible = false;
        b.visible = true;
        wax.visible = false;
        if (instant) string.object.visible = false;
      },
    };
  }
  return {
    object: root,
    cages: views,
    step(dt): void {
      for (const s of strings) s.step(dt);
    },
    dispose(): void {
      root.removeFromParent();
      for (const s of strings) s.dispose();
      shut.geometry.dispose();
      (shut.material as THREE.Material).dispose();
      open.geometry.dispose();
      (open.material as THREE.Material).dispose();
      seal.dispose();
      sealGeo.dispose();
    },
  };
}

const BEAM_LAYERS = [[1, 0.012], [0.86, 0.015], [0.72, 0.018], [0.58, 0.021], [0.45, 0.025]] as const;
/** The fall off along the beam: under 1 keeps its far half, the part a rat at the door sees past row 1 (P6-026 attempt 2). */
const BEAM_FALL = 0.8;

/**
 * The boat's searchlight (P6-024's verifier: from warehouse_door row 1 hides her): a pale beam from her mast out west over the water, north
 * of the rows, in the rain. Five faint additive cones nested for a soft edge (a bright one trips the bloom), strong at the lamp, gone at the end, merged into one
 * draw; no texture, no light and no static mesh (the script hangs it on the boat's moving group), so the bake has nothing to redo.
 */
export function buildBeam(): { object: THREE.Object3D; step(t: number): void; dispose(): void } {
  const root = new THREE.Group();
  root.name = 'm46_beam';
  const a = new THREE.Vector3(...BEAM.from);
  const b = new THREE.Vector3(...BEAM.to);
  const len = a.distanceTo(b);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  mat.userData['noOccluderDither'] = true;
  const geos: THREE.BufferGeometry[] = [];
  for (const [k, gain] of BEAM_LAYERS) {
    const g = new THREE.CylinderGeometry(BEAM.r1 * k, BEAM.r0, len, 18, 6, true);
    // Local y runs from the lamp (0) to the far end (`len`).
    g.translate(0, len / 2, 0);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const u = Math.max(0, 1 - p.getY(i) / len);
      const v = gain * Math.pow(u, BEAM_FALL);
      col.set([v * 1.0, v * 0.93, v * 0.78], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  }
  const merged = mergeGeometries(geos);
  for (const g of geos) g.dispose();
  const m = new THREE.Mesh(merged, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  root.add(m);
  root.position.copy(a);
  const base = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  const sway = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  root.quaternion.copy(base);
  return {
    object: root,
    step(t): void {
      sway.setFromAxisAngle(up, Math.sin(t * BEAM.rate) * BEAM.sway);
      root.quaternion.copy(base).premultiply(sway);
    },
    dispose(): void {
      root.removeFromParent();
      merged.dispose();
      mat.dispose();
    },
  };
}

/** Where along the string the bite falls (its share from the latch). */
const biteAt = (c: DeckCage): number => {
  const d = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  return d(c.latch, c.bite) / Math.max(1e-3, d(c.latch, c.ring));
};

/** The two cages on the deck boards are solid to the rat (the crate under Tetsu's is the region's). `group: 'item'`: no camera ray stops on one. */
export function cageColliders(): ColliderDesc[] {
  const out: ColliderDesc[] = [];
  for (const c of CAGES.slice(1)) {
    const along = Math.abs(Math.sin(c.rot)) > 0.5;
    const hx = (along ? KUJO_CAGE.length : KUJO_CAGE.width) / 2 + 0.01;
    const hz = (along ? KUJO_CAGE.width : KUJO_CAGE.length) / 2 + 0.01;
    out.push(boxFromBounds([c.at[0] - hx, c.at[1], c.at[2] - hz], [c.at[0] + hx, c.at[1] + KUJO_CAGE.height + 0.02, c.at[2] + hz], { tag: `m46_cage_${c.id}`, surface: 'metal' }));
  }
  return out;
}
