import * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';
import { ROOF } from './layout';
import { texAnisotropy } from '../../../render/textureQuality';

/**
 * The city under the storm (P6-027, the look P6-032): the street 14 m down, the blocks round the building with their tops under the roof's edge, and past them the storm
 * skyline (`backdrop_city_storm`) on a ring in front of the sky dome. Render only: 3 draws, no colliders, no bake. None take the region's fog: the storm's fog closes at about
 * 30 m and left the blocks as black slabs, so a block fades by a vertex colour with its distance instead. The windows and the street are small maps made here (about 0.4 MB).
 */
const SEED = 6027;
/** One map tile in m: a floor is 3 m, a bay 2 m. */
const WALL = { px: 256, m: [16, 24], cell: 32 } as const;
/** The grid of streets: a block and a road (m). */
export const CITY = { block: 11, road: 7, period: 18 } as const;
/** The skyline's ring (m from the roof's middle, inside the dome's 95) and the part of the image it shows: from the shore up, fading out under the painted bolts. */
export const SKYLINE = { r: 84, bottom: -24, height: 62, v: [0.3, 0.62] as const, fadeFrom: 0.6, tint: 0.46, flash: 0.5 } as const;

/** The windows: wall bands, dark glass, one in seven lit, warm or cold, a blind down on some. */
function windowMap(): THREE.DataTexture {
  const n = WALL.px;
  const c = WALL.cell;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const cx = Math.floor(x / c);
      const cy = Math.floor(y / c);
      const ix = x % c;
      const iy = y % c;
      const pane = ix >= 7 && ix < 25 && iy >= 9 && iy < 25;
      const sash = pane && (ix === 15 || ix === 16);
      const band = 22 + 5 * hashUnit(cy * 13, SEED + 2);
      let rgb: [number, number, number] = iy < 3 ? [band * 0.72, band * 0.74, band * 0.8] : [band, band * 1.04, band * 1.14];
      if (pane) {
        const lit = hashUnit(cx + cy * 37, SEED) < 0.15;
        if (!lit) rgb = [13, 15, 20];
        else {
          const warm = hashUnit(cx * 5 + cy, SEED + 1) < 0.72;
          const glow = 0.55 + 0.45 * hashUnit(cx * 3 + cy * 11, SEED + 4);
          // The blind: the top of the pane is dimmer, its edge at a hashed height.
          const blind = (iy - 9) / 16 > 0.35 + 0.5 * hashUnit(cx + cy * 7, SEED + 5) ? 0.45 : 1;
          const k = glow * blind * (0.75 + 0.25 * (1 - (iy - 9) / 16));
          rgb = warm ? [168 * k, 118 * k, 68 * k] : [104 * k, 124 * k, 140 * k];
        }
        if (sash) rgb = [rgb[0] * 0.4, rgb[1] * 0.4, rgb[2] * 0.4];
      }
      const i = (y * n + x) * 4;
      px[i] = rgb[0];
      px[i + 1] = rgb[1];
      px[i + 2] = rgb[2];
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = texAnisotropy();
  t.needsUpdate = true;
  return t;
}

/** One period of the street grid (a block's corner at 0, 0): wet road, kerbs, lamp pools at the crossing and along the roads, tail lights in the wet. */
function streetMap(): THREE.DataTexture {
  const n = 128;
  const m = n / CITY.period;
  const px = new Uint8Array(n * n * 4);
  const pools: ReadonlyArray<readonly [number, number, number, number]> = [
    // x, z, radius, strength.
    [12.0, 3.5, 2.4, 1],
    [12.0, 9.0, 2.4, 0.8],
    [3.5, 12.0, 2.4, 0.9],
    [8.0, 17.0, 2.4, 0.8],
    [14.5, 14.5, 3.4, 1.3],
  ];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const wx = x / m;
      const wz = y / m;
      const road = wx >= CITY.block || wz >= CITY.block;
      const kerb = !road && (wx > CITY.block - 0.5 || wz > CITY.block - 0.5);
      const g = road ? 12 + 8 * hashUnit(x + y * n, SEED + 6) : kerb ? 34 : 22;
      let r = g;
      let gg = g;
      let b = g * 1.1;
      for (const [px0, pz0, rad, k] of pools) {
        const d = Math.hypot(wx - px0, wz - pz0) / rad;
        if (d < 1) {
          const f = (1 - d) * (1 - d) * k;
          r += 120 * f;
          gg += 78 * f;
          b += 40 * f;
        }
      }
      // A car's lights smeared along the wet road.
      if (Math.abs(wx - 13.0) < 0.14 && wz > 4 && wz < 7.5) r += 90 * Math.sin(((wz - 4) / 3.5) * Math.PI);
      if (Math.abs(wx - 16.0) < 0.16 && wz > 1 && wz < 3.6) {
        const f = Math.sin(((wz - 1) / 2.6) * Math.PI);
        r += 70 * f;
        gg += 70 * f;
        b += 60 * f;
      }
      const i = (y * n + x) * 4;
      px[i] = Math.min(255, r);
      px[i + 1] = Math.min(255, gg);
      px[i + 2] = Math.min(255, b);
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** One block as a box of its four sides and a dark top; its UVs in window cells at a hashed offset, its colours lit from the street. */
function pushBlock(pos: number[], uv: number[], col: number[], idx: number[], x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, seed: number): void {
  // Far blocks go down into the rain.
  const away = Math.hypot((x0 + x1) / 2 - 10, (z0 + z1) / 2 - 8);
  const k = 1 - 0.55 * Math.min(1, Math.max(0, (away - 25) / 50));
  const ou = Math.floor(hashUnit(seed, SEED + 7) * 8) / 8;
  const ov = Math.floor(hashUnit(seed, SEED + 8) * 8) / 8;
  const low = 1.5 * k;
  const top = 0.8 * k;
  const wall = (ax: number, az: number, bx: number, bz: number): void => {
    const b = pos.length / 3;
    const len = Math.hypot(bx - ax, bz - az);
    const [um, vm] = WALL.m;
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
    uv.push(ou, ov, ou + len / um, ov, ou + len / um, ov + (y1 - y0) / vm, ou, ov + (y1 - y0) / vm);
    col.push(low, low * 0.85, low * 0.7, low, low * 0.85, low * 0.7, top, top, top, top, top, top);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  wall(x1, z0, x0, z0);
  wall(x0, z0, x0, z1);
  wall(x0, z1, x1, z1);
  wall(x1, z1, x1, z0);
  const b = pos.length / 3;
  pos.push(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0);
  // The top samples a kerb of wall.
  uv.push(0.01, 0.005, 0.01, 0.005, 0.01, 0.005, 0.01, 0.005);
  for (let i = 0; i < 12; i++) col.push(0.7 * k);
  idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
}

export interface BuiltCity {
  /** Each frame: the flash lifts the skyline. */
  update: (flash: number) => void;
  dispose: () => void;
}

/** The skyline's ring: the image twice round, the second mirrored so the seams meet, its top fading through the vertex alpha into the dome. */
function skylineGeometry(): THREE.CylinderGeometry {
  const S = SKYLINE;
  const rows = 8;
  const g = new THREE.CylinderGeometry(S.r, S.r, S.height, 96, rows, true);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(uv.count * 4);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i) * 2;
    const k = Math.floor(Math.min(1.9999, u));
    const f = u - k;
    const h = pos.getY(i) / S.height + 0.5;
    uv.setXY(i, k % 2 === 0 ? f : 1 - f, S.v[0] + (S.v[1] - S.v[0]) * h);
    const a = h <= S.fadeFrom ? 1 : Math.max(0, 1 - (h - S.fadeFrom) / (1 - S.fadeFrom));
    col.set([1, 1, 1, a * a * (3 - 2 * a)], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return g;
}

export function buildCity(root: THREE.Object3D, skyline: THREE.Texture | null): BuiltCity {
  const map = windowMap();
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  // Rings of blocks round the building, past a 7 m street.
  const { block: size, road: gap, period } = CITY;
  for (let i = -3; i <= 4; i++) {
    for (let j = -3; j <= 4; j++) {
      const x0 = ROOF.x0 - gap - size + i * period + 18;
      const z0 = ROOF.z0 - gap - size + j * period + 18;
      const x1 = x0 + size;
      const z1 = z0 + size;
      const inner = x1 > ROOF.x0 - gap + 0.1 && x0 < ROOF.x1 + gap - 0.1 && z1 > ROOF.z0 - gap + 0.1 && z0 < ROOF.z1 + gap - 0.1;
      if (inner) continue;
      const h = hashUnit(i * 7 + j * 31, SEED + 3);
      // Stepped heights a floor at a time, the odd taller block over the roof's edge far out only.
      const far = Math.max(Math.abs(i - 0.5), Math.abs(j - 0.5)) > 2;
      const top = Math.round((-8 + 6 * h + (h > 0.86 && far ? 8 : 0)) / 3) * 3 - 0.4;
      pushBlock(pos, uv, col, idx, x0, z0, x1, z1, ROOF.streetY, top, i * 19 + j * 7);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, vertexColors: true, fog: false });
  mat.name = 'kurosawa_city';
  mat.userData['noOccluderDither'] = true;
  const blocks = new THREE.Mesh(g, mat);
  blocks.name = 'kurosawa_city';
  blocks.userData['reflectCard'] = false;
  root.add(blocks);

  const streetTex = streetMap();
  const streetGeo = new THREE.PlaneGeometry(240, 240);
  streetGeo.rotateX(-Math.PI / 2);
  const at = { x: 10, z: 8 };
  {
    // The map in world metres, so its roads lie between the blocks.
    const p = streetGeo.getAttribute('position') as THREE.BufferAttribute;
    const u = streetGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) u.setXY(i, (p.getX(i) + at.x) / period, (p.getZ(i) + at.z) / period);
  }
  const streetMat = new THREE.MeshBasicMaterial({ map: streetTex, fog: false });
  streetMat.name = 'kurosawa_street';
  streetMat.userData['noOccluderDither'] = true;
  const street = new THREE.Mesh(streetGeo, streetMat);
  street.position.set(at.x, ROOF.streetY, at.z);
  street.name = 'kurosawa_street';
  street.userData['reflectCard'] = false;
  root.add(street);

  let ringMat: THREE.MeshBasicMaterial | null = null;
  let ringGeo: THREE.CylinderGeometry | null = null;
  let ring: THREE.Mesh | null = null;
  if (skyline) {
    ringGeo = skylineGeometry();
    ringMat = new THREE.MeshBasicMaterial({ map: skyline, transparent: true, depthWrite: false, fog: false, side: THREE.BackSide, vertexColors: true });
    ringMat.name = 'kurosawa_skyline';
    ringMat.userData['noOccluderDither'] = true;
    ringMat.color.setScalar(SKYLINE.tint);
    ring = new THREE.Mesh(ringGeo, ringMat);
    ring.name = 'kurosawa_skyline';
    ring.position.set(10, SKYLINE.bottom + SKYLINE.height / 2, 8);
    ring.frustumCulled = false;
    // Over the dome (-9), under everything else that blends.
    ring.renderOrder = -8;
    ring.userData['reflectCard'] = false;
    root.add(ring);
  }
  return {
    update: (flash) => ringMat?.color.setScalar(SKYLINE.tint * (1 + SKYLINE.flash * flash)),
    dispose: () => {
      blocks.removeFromParent();
      street.removeFromParent();
      ring?.removeFromParent();
      g.dispose();
      mat.dispose();
      map.dispose();
      streetGeo.dispose();
      streetMat.dispose();
      streetTex.dispose();
      ringGeo?.dispose();
      ringMat?.dispose();
    },
  };
}
