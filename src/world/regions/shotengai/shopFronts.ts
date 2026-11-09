import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SG } from './layout';

/**
 * P6-038: the shop fronts behind the half raised shutters of the arcade's morning (`time: 'day'`): a shallow lit room painted
 * into an atlas (four kinds of shop), behind a steel sill. Render only: the shutter's collider stays whole, so nothing changes
 * for the rat (the sill shows where he stops), and none of it is a bake occluder (a Basic material, in no static batch).
 */
export const SHOP_FRONT = { halfUpY: 1.4, depth: 0.27, sillH: 0.24, kinds: 4 } as const;

export interface ShopBay {
  row: -1 | 1;
  x0: number;
  x1: number;
  h: number;
  seed: number;
}

/** The back wall of a bay (its kind picks one atlas column) and its dark sides and ceiling (a dark corner of the atlas). */
export function shopInteriorGeometry(bays: readonly ShopBay[]): THREE.BufferGeometry | null {
  if (bays.length === 0) return null;
  const parts: THREE.BufferGeometry[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], uv: [number, number, number, number]): void => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    const [u0, v0, u1, v1] = uv;
    g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], 2));
    parts.push(g);
  };
  const dark: [number, number, number, number] = [0.002, 0.002, 0.012, 0.012];
  for (const b of bays) {
    const zf = SG.front;
    const zb = zf + SHOP_FRONT.depth;
    const s = b.row;
    const kind = ((b.seed % SHOP_FRONT.kinds) + SHOP_FRONT.kinds) % SHOP_FRONT.kinds;
    const u0 = kind / SHOP_FRONT.kinds + 0.008;
    const u1 = (kind + 1) / SHOP_FRONT.kinds - 0.008;
    // The winding faces the arcade (row -1: +z).
    const flip = s < 0;
    const P = (x: number, y: number, z: number): number[] => [x, y, s * z];
    const q = (a: number[], b2: number[], c: number[], d: number[], uv: [number, number, number, number]): void => (flip ? quad(a, b2, c, d, uv) : quad(b2, a, d, c, uv));
    q(P(b.x0, 0, zb), P(b.x1, 0, zb), P(b.x1, b.h, zb), P(b.x0, b.h, zb), [u0, 0.02, u1, 0.98]);
    // Sides and ceiling.
    q(P(b.x1, 0, zb), P(b.x1, 0, zf), P(b.x1, b.h, zf), P(b.x1, b.h, zb), dark);
    q(P(b.x0, 0, zf), P(b.x0, 0, zb), P(b.x0, b.h, zb), P(b.x0, b.h, zf), dark);
    q(P(b.x0, b.h, zb), P(b.x1, b.h, zb), P(b.x1, b.h, zf), P(b.x0, b.h, zf), dark);
  }
  const geo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return geo ?? null;
}

const rnd = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

/**
 * The atlas: four shop interiors side by side (RGBA, sRGB), bottom row first: warm walls, a lit strip along the top, three
 * shelves of goods, a counter. Pixels only, deterministic.
 */
export function shopInteriorPixels(w = 512, h = 256): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  const set = (x: number, y: number, c: readonly [number, number, number]): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
    px[i + 3] = 255;
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, c: readonly [number, number, number]): void => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, c);
  };
  const walls: Array<readonly [number, number, number]> = [[186, 166, 132], [166, 180, 170], [194, 172, 150], [174, 170, 188]];
  const goods: Array<Array<readonly [number, number, number]>> = [
    [[196, 72, 58], [226, 196, 96], [92, 134, 180], [230, 226, 212]],
    [[90, 150, 98], [236, 222, 150], [156, 110, 70], [210, 94, 74]],
    [[120, 96, 168], [232, 210, 188], [76, 160, 168], [214, 142, 60]],
    [[60, 120, 150], [228, 200, 120], [190, 70, 100], [150, 182, 140]],
  ];
  const cell = Math.floor(w / SHOP_FRONT.kinds);
  for (let k = 0; k < SHOP_FRONT.kinds; k++) {
    const r = rnd(101 + k * 37);
    const x0 = k * cell;
    const x1 = x0 + cell;
    const wall = walls[k] ?? walls[0]!;
    const pal = goods[k] ?? goods[0]!;
    fill(x0, 0, x1, h, wall);
    // A floor band and a counter along the bottom (a third of the height).
    fill(x0, 0, x1, Math.floor(h * 0.06), [78, 70, 60]);
    fill(x0 + 6, Math.floor(h * 0.06), x1 - 6, Math.floor(h * 0.3), [122, 94, 66]);
    fill(x0 + 6, Math.floor(h * 0.29), x1 - 6, Math.floor(h * 0.31), [64, 50, 38]);
    // Three shelves with goods.
    for (const yf of [0.38, 0.58, 0.78]) {
      const y = Math.floor(h * yf);
      fill(x0 + 8, y, x1 - 8, y + 3, [84, 66, 50]);
      let x = x0 + 12;
      while (x < x1 - 16) {
        const wide = 6 + Math.floor(r() * 10);
        const tall = 12 + Math.floor(r() * 22);
        const c = pal[Math.floor(r() * pal.length)] ?? pal[0]!;
        fill(x, y + 3, x + wide, y + 3 + tall, c);
        fill(x, y + 3 + tall - 3, x + wide, y + 3 + tall, [Math.min(255, c[0] + 34), Math.min(255, c[1] + 34), Math.min(255, c[2] + 34)]);
        x += wide + 2 + Math.floor(r() * 5);
      }
    }
    // The lit strip along the top of the room.
    fill(x0 + 4, Math.floor(h * 0.93), x1 - 4, Math.floor(h * 0.96), [255, 240, 208]);
    // A dark gap between the cells so a side wall sample never catches a shelf.
    fill(x0, 0, x0 + 2, h, [40, 36, 32]);
  }
  fill(0, 0, 8, 8, [36, 32, 28]);
  return px;
}
