import * as THREE from 'three';
import type { WindGeometry } from '../../../render/wind';

type V3 = [number, number, number];

/**
 * P4-020: a hanging sheet or towel as one swaying piece of the rooftops' laundry wind mesh (`render/wind.ts`): a finely
 * divided cloth panel (folds deepen toward the hem) in world space, its colour in the vertex colours, pegged along its top
 * edge (the hinge on the line) and swinging across its own face. Both blocks' laundry (the west canopy's lines, the east
 * maze) goes through here, so the sheets of the whole region are one draw.
 */
export interface SheetSpec {
  id: string;
  /** Width along the line and drop from the line (m). */
  w: number;
  h: number;
  /** The middle of the top edge on the line (world m). */
  top: V3;
  /** The line runs along x (the sheet faces z) or along z (it faces x). */
  along: 'x' | 'z';
  /** sRGB hex. */
  color: number;
  seed: number;
  /** Fold depth at the top and the extra toward the hem (m). */
  fold?: [number, number];
  /** Light cloth 1, a heavy towel less. */
  stiffness?: number;
}

/** Adds a sheet to `wg` (consumes nothing of the caller's). Returns its hinge (the top's middle). */
export function addSheet(wg: WindGeometry, s: SheetSpec): V3 {
  const segW = Math.max(6, Math.round(s.w * 9));
  const g = new THREE.PlaneGeometry(s.w, s.h, segW, 8);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const [f0, f1] = s.fold ?? [0.012, 0.028];
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i);
    const v = (s.h / 2 - p.getY(i)) / s.h;
    p.setZ(i, (f0 + f1 * v) * Math.sin(u * 18 + s.seed) + 0.009 * v * Math.sin(u * 7 + s.seed * 2));
  }
  // Hang it from its top edge, turn it onto its line and move it there.
  g.translate(0, -s.h / 2, 0);
  if (s.along === 'z') g.rotateY(Math.PI / 2);
  g.translate(s.top[0], s.top[1], s.top[2]);
  g.computeVertexNormals();
  const c = new THREE.Color(s.color);
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    // A little darker in the folds' troughs and toward the hem (the cloth's weight), never flat.
    const v = Math.min(1, Math.max(0, (s.top[1] - p.getY(i)) / s.h));
    const k = 0.94 + 0.06 * (1 - v);
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const k = s.stiffness ?? 1;
  const axis: V3 = s.along === 'x' ? [0, 0, k] : [k, 0, 0];
  wg.add(s.id, 'laundry', g, { pivot: [s.top[0], s.top[1], s.top[2]], down: [0, -1, 0], axis, phase: 0.6 + s.seed * 1.37, ripple: true });
  return [s.top[0], s.top[1], s.top[2]];
}

/** The laundry's cloth: one double sided matte material carrying the sheets' colours (the wind patch goes on it). */
export function sheetMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  m.name = 'rt_laundry_cloth';
  m.envMapIntensity = 0.3;
  return m;
}
