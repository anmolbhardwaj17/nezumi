import * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';
import { ROOF } from './layout';

/**
 * The city under the storm (P6-027): the street 14 m down and the blocks round the building, their tops under the roof's edge, a few lit
 * windows. Render only, one draw for the blocks and one for the street, no colliders, no bake. A placeholder until the look pass (P6-032)
 * stands the backdrop behind it; it is here so a rat at the edge looks down at a city and not at the sky's floor.
 */
const SEED = 6027;
const WIN = 64;

/** Lit windows in the green channel's mask: dark glass with one pane in five lit, warm or cold. */
function windowMap(): THREE.DataTexture {
  const px = new Uint8Array(WIN * WIN * 4);
  for (let y = 0; y < WIN; y++) {
    for (let x = 0; x < WIN; x++) {
      const cx = Math.floor(x / 4);
      const cy = Math.floor(y / 6);
      const pane = x % 4 !== 3 && y % 6 < 4;
      const lit = pane && hashUnit(cx + cy * 37, SEED) < 0.14;
      const warm = hashUnit(cx * 5 + cy, SEED + 1) < 0.7;
      const i = (y * WIN + x) * 4;
      px[i] = lit ? (warm ? 150 : 104) : 20;
      px[i + 1] = lit ? (warm ? 104 : 122) : 23;
      px[i + 2] = lit ? (warm ? 58 : 138) : 27;
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, WIN, WIN, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** One block as a box of its four sides and a dark top, its UVs in window cells (16 m by 24 m a tile). */
function pushBlock(pos: number[], uv: number[], idx: number[], x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): void {
  const wall = (ax: number, az: number, bx: number, bz: number): void => {
    const b = pos.length / 3;
    const len = Math.hypot(bx - ax, bz - az);
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
    uv.push(0, 0, len / 16, 0, len / 16, (y1 - y0) / 24, 0, (y1 - y0) / 24);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  wall(x1, z0, x0, z0);
  wall(x0, z0, x0, z1);
  wall(x0, z1, x1, z1);
  wall(x1, z1, x1, z0);
  const b = pos.length / 3;
  pos.push(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0);
  // The top samples a dark pane.
  uv.push(0.1, 0.9, 0.1, 0.9, 0.1, 0.9, 0.1, 0.9);
  idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
}

export function buildCity(root: THREE.Object3D): { dispose: () => void } {
  const map = windowMap();
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  // Rings of blocks round the building, past a 7 m street.
  const gap = 7;
  const size = 11;
  for (let i = -3; i <= 4; i++) {
    for (let j = -3; j <= 4; j++) {
      const x0 = ROOF.x0 - gap - size + i * (size + gap) + 18;
      const z0 = ROOF.z0 - gap - size + j * (size + gap) + 18;
      const x1 = x0 + size;
      const z1 = z0 + size;
      const inner = x1 > ROOF.x0 - gap + 0.1 && x0 < ROOF.x1 + gap - 0.1 && z1 > ROOF.z0 - gap + 0.1 && z0 < ROOF.z1 + gap - 0.1;
      if (inner) continue;
      const h = hashUnit(i * 7 + j * 31, SEED + 3);
      pushBlock(pos, uv, idx, x0, z0, x1, z1, ROOF.streetY, -8 + 6 * h + (h > 0.9 ? 9 : 0));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
  mat.name = 'kurosawa_city';
  mat.userData['noOccluderDither'] = true;
  const blocks = new THREE.Mesh(g, mat);
  blocks.name = 'kurosawa_city';
  blocks.userData['reflectCard'] = false;
  root.add(blocks);
  const streetGeo = new THREE.PlaneGeometry(240, 240);
  streetGeo.rotateX(-Math.PI / 2);
  const streetMat = new THREE.MeshBasicMaterial({ color: 0x1c1a1c });
  streetMat.name = 'kurosawa_street';
  streetMat.userData['noOccluderDither'] = true;
  const street = new THREE.Mesh(streetGeo, streetMat);
  street.position.set(10, ROOF.streetY, 8);
  street.name = 'kurosawa_street';
  street.userData['reflectCard'] = false;
  root.add(street);
  return {
    dispose: () => {
      blocks.removeFromParent();
      street.removeFromParent();
      g.dispose();
      mat.dispose();
      map.dispose();
      streetGeo.dispose();
      streetMat.dispose();
    },
  };
}
