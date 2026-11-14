import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { texAnisotropyAtLeast } from '../../render/textureQuality';

/**
 * P7-272: several small faces that never move (signs' faces, a marquee's bulbs) drawn as ONE mesh with one material:
 * their pictures packed into one colour atlas, the lit ones' glow into a second atlas over the top rows only (the unlit
 * pieces sample its black edge), and each piece its own channel: an emissive level the region writes every frame (a neon
 * buzz, a bulb chase, the time of day), and its own roughness and metalness (`aFaceCh` per vertex, uniforms per channel).
 * Looks as the separate faces did; one draw instead of one per face. Needs a DOM (canvases).
 */
export interface FacePiece {
  name: string;
  /** The piece's colour picture (sRGB) and its glow picture (null: unlit). Same size. */
  map: HTMLCanvasElement;
  glow: HTMLCanvasElement | null;
  /** The piece's geometry in the atlas mesh's space, with uv 0..1 over the picture (a sign's plane, moved into place). */
  geo: THREE.BufferGeometry;
  roughness: number;
  metalness: number;
  /** Packed a quarter turn round (a tall sign in a row of wide ones). */
  rotate?: boolean;
  /** The emissive level the piece starts at. */
  level?: number;
}

export interface PackedRect {
  x: number;
  y: number;
  w: number;
  h: number;
  rotate: boolean;
}

export interface FaceAtlasLayout {
  w: number;
  h: number;
  /** Rows (from the top) the glow atlas covers. */
  glowH: number;
  rects: PackedRect[];
}

const PAD = 4;
/** Black rows under the glow pieces (the unlit pieces sample the glow atlas's clamped bottom edge, at every mip). */
const GLOW_FOOT = 16;

/**
 * Pure: packs piece sizes (w x h px, glow or not, rotate or not) in shelves: the glowing pieces first from the top, the
 * unlit ones under them. Width: the widest piece. Each rect is the packed (maybe turned) size.
 */
export function packFaces(sizes: ReadonlyArray<{ w: number; h: number; glow: boolean; rotate?: boolean }>): FaceAtlasLayout {
  const dims = sizes.map((s) => (s.rotate ? { w: s.h, h: s.w } : { w: s.w, h: s.h }));
  const W = Math.max(16, ...dims.map((d) => d.w + 2 * PAD));
  const rects: PackedRect[] = sizes.map(() => ({ x: 0, y: 0, w: 0, h: 0, rotate: false }));
  let y = 0;
  let glowH = 0;
  const shelf = (ids: number[]): void => {
    ids.sort((a, b) => (dims[b]?.h ?? 0) - (dims[a]?.h ?? 0));
    let x = 0;
    let rowH = 0;
    for (const i of ids) {
      const d = dims[i] as { w: number; h: number };
      if (x + d.w + 2 * PAD > W) {
        y += rowH;
        x = 0;
        rowH = 0;
      }
      rects[i] = { x: x + PAD, y: y + PAD, w: d.w, h: d.h, rotate: sizes[i]?.rotate === true };
      x += d.w + 2 * PAD;
      rowH = Math.max(rowH, d.h + 2 * PAD);
    }
    y += rowH;
  };
  const lit = sizes.map((s, i) => (s.glow ? i : -1)).filter((i) => i >= 0);
  const unlit = sizes.map((s, i) => (s.glow ? -1 : i)).filter((i) => i >= 0);
  if (lit.length) {
    shelf(lit);
    y += GLOW_FOOT;
    glowH = y;
  }
  if (unlit.length) shelf(unlit);
  return { w: W, h: Math.max(16, y), glowH, rects };
}

/** Pure: the atlas uv of a piece's uv (u, v up) in its packed rect (half a texel in from the edges). */
export function faceUV(r: PackedRect, W: number, H: number, u: number, v: number): [number, number] {
  // Picture pixel (from its top left): px = u * w, py = (1 - v) * h; a quarter turn clockwise puts it at (h - py, px).
  const pw = r.rotate ? r.h : r.w;
  const ph = r.rotate ? r.w : r.h;
  const ax = r.rotate ? v * ph : u * pw;
  const ay = r.rotate ? u * pw : (1 - v) * ph;
  const x = r.x + 0.5 + (ax / Math.max(1, r.w)) * (r.w - 1);
  const y = r.y + 0.5 + (ay / Math.max(1, r.h)) * (r.h - 1);
  return [x / W, 1 - y / H];
}

const VERT_DECL = /* glsl */ `
attribute float aFaceCh;
uniform vec3 faceCh[ FACE_CHANNELS ];
varying vec3 vFaceCh;`;

/** The shader patch on its own (tests). */
export function patchFaceAtlas(shader: { vertexShader: string; fragmentShader: string }, channels: number): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n#define FACE_CHANNELS ${channels}${VERT_DECL}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFaceCh = faceCh[ int( aFaceCh + 0.5 ) ];');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vFaceCh;')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = vFaceCh.y;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n\tmetalnessFactor = vFaceCh.z;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vFaceCh.x;');
}

export interface FaceAtlas {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
  geometry: THREE.BufferGeometry;
  layout: FaceAtlasLayout;
  /** Sets piece `i`'s emissive level (its glow picture times this). */
  setLevel(i: number, level: number): void;
  level(i: number): number;
}

const canvasTexture = (c: HTMLCanvasElement, name: string): THREE.CanvasTexture => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = texAnisotropyAtLeast(8);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.name = name;
  return t;
};

/** Builds the atlas mesh for `pieces` (their geometries are consumed: merged and disposed). */
export function buildFaceAtlas(pieces: readonly FacePiece[], name: string): FaceAtlas {
  const layout = packFaces(pieces.map((p) => ({ w: p.map.width, h: p.map.height, glow: p.glow !== null, ...(p.rotate ? { rotate: true } : {}) })));
  const { w: W, h: H, glowH } = layout;
  const mapC = document.createElement('canvas');
  mapC.width = W;
  mapC.height = H;
  const mg = mapC.getContext('2d') as CanvasRenderingContext2D;
  mg.fillStyle = '#000';
  mg.fillRect(0, 0, W, H);
  const glowC = glowH > 0 ? document.createElement('canvas') : null;
  const gg = glowC ? (glowC.getContext('2d') as CanvasRenderingContext2D) : null;
  if (glowC && gg) {
    glowC.width = W;
    glowC.height = glowH;
    gg.fillStyle = '#000';
    gg.fillRect(0, 0, W, glowH);
  }
  const put = (g: CanvasRenderingContext2D, img: HTMLCanvasElement, r: PackedRect): void => {
    g.save();
    if (r.rotate) {
      g.translate(r.x + img.height, r.y);
      g.rotate(Math.PI / 2);
    } else g.translate(r.x, r.y);
    g.drawImage(img, 0, 0);
    g.restore();
  };
  const parts: THREE.BufferGeometry[] = [];
  pieces.forEach((p, i) => {
    const r = layout.rects[i] as PackedRect;
    put(mg, p.map, r);
    if (p.glow && gg) put(gg, p.glow, r);
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    if (g !== p.geo) p.geo.dispose();
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, ...faceUV(r, W, H, uv.getX(k), uv.getY(k)));
    const ch = new Float32Array(uv.count).fill(i);
    g.setAttribute('aFaceCh', new THREE.BufferAttribute(ch, 1));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'aFaceCh') g.deleteAttribute(k);
    parts.push(g);
  });
  const geometry = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
  for (const g of parts) g.dispose();
  const map = canvasTexture(mapC, `${name}_map`);
  const glow = glowC ? canvasTexture(glowC, `${name}_glow`) : null;
  if (glow) {
    // The glow atlas covers the map's top `glowH` rows: v_glow = (v - (1 - glowH / H)) * H / glowH.
    glow.repeat.set(1, H / glowH);
    glow.offset.set(0, -(H - glowH) / glowH);
  }
  const uniforms = { faceCh: { value: pieces.map((p) => new THREE.Vector3(p.level ?? (p.glow ? 1 : 0), p.roughness, p.metalness)) } };
  const material = new THREE.MeshStandardMaterial({
    map,
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    emissive: glow ? 0xffffff : 0x000000,
    emissiveMap: glow,
    emissiveIntensity: 1,
    // As the sign faces: a depth bias keeps a face over the frame box it lies 0.5 mm in front of, at any distance.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  material.name = name;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchFaceAtlas(shader, pieces.length);
  };
  material.customProgramCacheKey = () => `faceAtlas${pieces.length}`;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  // Its lit pieces get explicit reflection cards from the region (the atlas's average is no one piece's colour).
  mesh.userData['reflectCard'] = false;
  return {
    mesh,
    material,
    textures: glow ? [map, glow] : [map],
    geometry,
    layout,
    setLevel: (i, level) => {
      const v = uniforms.faceCh.value[i];
      if (v) v.x = level;
    },
    level: (i) => uniforms.faceCh.value[i]?.x ?? 0,
  };
}
