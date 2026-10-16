import * as THREE from 'three';
import { WindGeometry } from '../../render/wind';

/**
 * A noren (P2-181): the split cloth curtain over a shop door. Panels hang from a rod with soft vertical folds that deepen
 * toward the hem, a sleeve band where the cloth wraps the rod and a hemmed bottom (vertex colours shade the folds), and
 * one picture is spread across all the panels (the sign's text runs over the slits like a real noren's). Each panel swings
 * on its own from the rod in the region's wind (P2B-027, `src/render/wind.ts`). The group origin is the top centre (the rod line); the cloth faces +z.
 */
export interface NorenOpts {
  panels?: number;
  /** The slit between panels (m). */
  gap?: number;
  /** Fold depth at the hem (m). */
  fold?: number;
  seed?: number;
  /** The band of the picture (v, bottom to top) the cloth shows: a poster's tape strips at both ends stay off the cloth. */
  v?: [number, number];
  /** How far a panel swings in the wind (laundry 1). Default 0.7. */
  stiffness?: number;
  /**
   * A rod in the cloth's own mesh (no draw of its own, never sways): `overhang` past each side, `wall` the distance back to
   * a wall behind (two hooks hold it there), `uv` a dark spot of the picture it takes its colour from, `shade` its darkness.
   */
  rod?: { overhang: number; wall?: number; uv: [number, number]; shade?: number };
}

export interface Noren {
  group: THREE.Group;
  /** All panels in one mesh (one draw): each panel's vertices carry its hinge on the rod for the wind sway (P2B-027). */
  mesh: THREE.Mesh;
  /** The panels' hinges (`WindSet.adoptMesh`). */
  pieces: WindGeometry['pieces'];
  panels: number;
  dispose(): void;
}

/** One panel's cloth: `pw` wide, `h` tall, its top centre at the origin, x in [-pw/2, pw/2], spread over u0..u1. */
export function norenPanelGeometry(pw: number, h: number, u0: number, u1: number, fold: number, phase: number, tone: number, v0 = 0, v1 = 1): THREE.BufferGeometry {
  const cols = 10;
  const rows = 14;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const sleeve = Math.min(0.045, h * 0.12);
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    const y = -t * h;
    // No folds in the sleeve round the rod; they open toward the hem.
    const below = Math.max(0, (-y - sleeve) / Math.max(1e-6, h - sleeve));
    const amp = fold * (0.25 + 0.75 * below) * (below > 0 ? 1 : 0.15);
    for (let i = 0; i <= cols; i++) {
      const s = i / cols;
      const x = (s - 0.5) * pw;
      const wave = Math.sin(s * Math.PI * 2 * 1.5 + phase);
      // A slight belly out from the middle of the panel, and the folds.
      const z = amp * wave + 0.006 * below * (1 - (2 * s - 1) ** 2);
      pos.push(x, y, z);
      uv.push(u0 + (u1 - u0) * s, v1 - (v1 - v0) * t);
      // Crests lighter, troughs darker; the sleeve band and a seam under it darker; the hem a little darker.
      let k = 0.9 + 0.12 * wave * (0.3 + 0.7 * below);
      if (-y < sleeve) k *= 0.82;
      else if (-y < sleeve + 0.008) k *= 0.62;
      if (t > 0.94) k *= 0.8;
      // Edges of a panel catch a little less light (the cloth turns away).
      k *= 1 - 0.12 * (2 * s - 1) ** 4;
      k *= tone;
      col.push(k, k, k);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      const b = a + cols + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * P2B-027: the panels are merged into one mesh (one draw, was one per panel) and sway in the region's wind on the GPU
 * (`useWindSway`, adopted by the region's `WindSet`): each panel turns about the rod, out of step with the next, the hems
 * billowing out (+z) in a gust. Panel stiffness `stiffness` (a lined cotton noren is heavier than laundry).
 */
export function createNoren(width: number, height: number, material: THREE.Material, o: NorenOpts = {}): Noren {
  const n = Math.max(1, Math.round(o.panels ?? 4));
  const gap = o.gap ?? 0.012;
  const fold = o.fold ?? 0.009;
  const seed = o.seed ?? 1;
  const k = o.stiffness ?? 0.7;
  const pw = (width - gap * (n - 1)) / n;
  const group = new THREE.Group();
  group.name = 'noren';
  const wind = new WindGeometry();
  for (let i = 0; i < n; i++) {
    const x0 = -width / 2 + i * (pw + gap);
    const tone = 0.96 + 0.08 * Math.sin(seed * 3.1 + i * 2.3);
    const geo = norenPanelGeometry(pw, height, (x0 + width / 2) / width, (x0 + pw + width / 2) / width, fold, seed + i * 1.9, tone, o.v?.[0] ?? 0, o.v?.[1] ?? 1);
    const cx = x0 + pw / 2;
    geo.translate(cx, 0, 0);
    // A panel a little stiffer or lighter than the next, each out of step.
    wind.add(`noren_panel_${i}`, 'noren', geo, { pivot: [cx, 0, 0], axis: [0, 0, k * (0.9 + 0.2 * Math.sin(seed + i * 2.7))], phase: seed * 0.7 + i * 1.9, ripple: true });
  }
  if (o.rod) {
    const r = o.rod;
    const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.011, 0.011, width + 2 * r.overhang, 8).rotateZ(Math.PI / 2).translate(0, -0.004, 0)];
    if (r.wall !== undefined) for (const sx of [-1, 1]) parts.push(new THREE.BoxGeometry(0.014, 0.018, r.wall).translate(sx * (width / 2 + r.overhang * 0.6), -0.004, -r.wall / 2));
    for (const g of parts) {
      const n = g.getAttribute('position').count;
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) uv.set(r.uv, i * 2);
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(r.shade ?? 0.3), 3));
      wind.add('noren_rod', 'rod', g, { pivot: [0, 0, 0], axis: [0, 0, 0], phase: 0 });
    }
  }
  const pieces = [...wind.pieces];
  const g = wind.build() as THREE.BufferGeometry;
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'noren_cloth';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  group.add(mesh);
  return {
    group,
    mesh,
    pieces,
    panels: n,
    dispose: () => g.dispose(),
  };
}

/**
 * P2-181 / P2B-027: a poster sign's flat face becomes a split cloth noren hung from a rod 2 cm over the sign's top: the face
 * mesh is removed, its material (the sign's picture) is made a double sided cloth with the dye glowing in the shop light.
 * Returns null when the sign has no face mesh.
 */
export function clothNorenFromSign(group: THREE.Group, width: number, height: number, o: NorenOpts & { emissive?: number; emissiveIntensity?: number } = {}): { noren: Noren; material: THREE.MeshStandardMaterial } | null {
  const face = group.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh | undefined;
  const mat = face?.material as THREE.MeshStandardMaterial | undefined;
  if (!face || !mat) return null;
  face.removeFromParent();
  face.geometry.dispose();
  mat.vertexColors = true;
  mat.side = THREE.DoubleSide;
  mat.roughness = 0.92;
  mat.emissiveMap = mat.map;
  mat.emissive.setHex(o.emissive ?? 0xa86a3a);
  mat.emissiveIntensity = o.emissiveIntensity ?? 0.28;
  mat.needsUpdate = true;
  const n = createNoren(width, height + 0.02, mat, o);
  n.group.position.set(0, height / 2 + 0.02, 0);
  group.add(n.group);
  return { noren: n, material: mat };
}
