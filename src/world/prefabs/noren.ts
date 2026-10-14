import * as THREE from 'three';

/**
 * A noren (P2-181): the split cloth curtain over a shop door. Panels hang from a rod with soft vertical folds that deepen
 * toward the hem, a sleeve band where the cloth wraps the rod and a hemmed bottom (vertex colours shade the folds), and
 * one picture is spread across all the panels (the sign's text runs over the slits like a real noren's). Each panel swings
 * on its own from the rod (`update`). The group origin is the top centre (the rod line); the cloth faces +z.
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
}

export interface Noren {
  group: THREE.Group;
  panels: THREE.Mesh[];
  /** Sways the panels (seconds); `draft` > 0 billows the hems out (+z). */
  update(t: number, draft?: number): void;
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

export function createNoren(width: number, height: number, material: THREE.Material, o: NorenOpts = {}): Noren {
  const n = Math.max(1, Math.round(o.panels ?? 4));
  const gap = o.gap ?? 0.012;
  const fold = o.fold ?? 0.009;
  const seed = o.seed ?? 1;
  const pw = (width - gap * (n - 1)) / n;
  const group = new THREE.Group();
  group.name = 'noren';
  const panels: THREE.Mesh[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = -width / 2 + i * (pw + gap);
    const tone = 0.96 + 0.08 * Math.sin(seed * 3.1 + i * 2.3);
    const geo = norenPanelGeometry(pw, height, (x0 + width / 2) / width, (x0 + pw + width / 2) / width, fold, seed + i * 1.9, tone, o.v?.[0] ?? 0, o.v?.[1] ?? 1);
    const m = new THREE.Mesh(geo, material);
    m.name = `noren_panel_${i}`;
    m.position.set(x0 + pw / 2, 0, 0);
    m.castShadow = false;
    m.receiveShadow = true;
    group.add(m);
    panels.push(m);
  }
  return {
    group,
    panels,
    update: (t, draft = 0.4) => {
      panels.forEach((p, i) => {
        // A slow swing in the draught from the door, each panel a little out of step, the hems billowed out.
        p.rotation.x = -0.025 * draft - 0.03 * Math.sin(t * 0.9 + i * 1.3) * (0.7 + 0.3 * Math.sin(t * 0.37 + i));
        p.rotation.z = 0.012 * Math.sin(t * 0.6 + i * 2.1);
      });
    },
    dispose: () => {
      for (const p of panels) p.geometry.dispose();
    },
  };
}
