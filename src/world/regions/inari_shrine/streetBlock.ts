import * as THREE from 'three';
import { veilOf } from './cedars';

/**
 * P7-409: the town across the side street under the shrine (west of the steps), render only. Before this the "building
 * across" was one fogged slab (x -6 to -5, z -3 to 13, 6 m high) with flat window squares: from the precinct, looking west
 * past the fox statues (M23 cp_chase), it stood as a flat blue wall with a floating beige square, and beyond its north end
 * the street stopped in the sky.
 *
 * Now a row of small three and four storey buildings of different heights faces the street from z -14 to 36 (covering the
 * old slab, which stays as the baked backing), with floor ledges, parapets, framed windows (a few lit by night, some with
 * a curtain or a blind), air conditioners, downpipes, shuttered shop fronts with doors and plain sign boxes (no text),
 * a balcony row, roof clutter (a water tank, a stair house, an antenna), and buildings closing the street's ends; the
 * street and the stone bank under the precinct run on to them.
 *
 * Like the cedars (cedars.ts), everything draws unlit and out of the fog: the light is in the vertex colours (a gradient
 * darker toward the street, the street lamp's warm wash), then veiled toward the haze by distance (`veilOf`), so the near
 * facades read as buildings, not as fog. Nothing here is a collider, a bake target or an occluder (the bake and the
 * routes never see it). One geometry, one draw.
 *
 * x runs west to east, z south to north, y up (y 0 the precinct, the street at `streetY`).
 */

/** One building along the street's west side: its front at `FRONT_X`, `z0` to `z1`, `h` over the street, `floors` storeys. */
export interface StreetBuilding {
  z0: number;
  z1: number;
  h: number;
  floors: number;
  /** Wall colour (sRGB hex, before light and veil). */
  wall: number;
  /** Ground floor: a shutter (z range), a door at `door` (its middle z). */
  shutter: readonly [number, number] | null;
  door: number;
  /** Extras: balconies on the upper floors, a roof piece. */
  balconies?: boolean;
  roof?: 'tank' | 'stair' | 'antenna';
}

/** The street front of the row (1 cm in front of the old slab's face at x -5, behind its shutter's face at -4.97). */
export const FRONT_X = -4.985;
/** How deep the row runs (its roofs cover the old slab's top, x -6 to -5). */
export const BACK_X = -14;
/** The old slab the row covers (index.ts `street_block`): z range and top. */
export const OLD_SLAB = { z0: -3, z1: 13, top: 6.0 } as const;
const STOREY = 2.8;

/**
 * The row, south to north. Every building over the old slab's z range stands over its top (`streetBlockCovers` test).
 * C keeps the old slab's shutter (z 1 to 4.6) as its shop front.
 */
export const STREET_ROW: readonly StreetBuilding[] = [
  { z0: -14, z1: -6.5, h: 6.4, floors: 2, wall: 0x3a3631, shutter: [-12.8, -9.6], door: -8.2, roof: 'stair' },
  { z0: -6.5, z1: -1.0, h: 9.3, floors: 3, wall: 0x34373a, shutter: [-5.8, -3.0], door: -1.9, balconies: true },
  { z0: -1.0, z1: 5.2, h: 8.7, floors: 3, wall: 0x3b3833, shutter: null, door: -0.2 },
  { z0: 5.2, z1: 9.6, h: 11.6, floors: 4, wall: 0x30343a, shutter: [5.8, 8.0], door: 8.9, roof: 'tank' },
  { z0: 9.6, z1: 14.4, h: 7.8, floors: 2, wall: 0x3d3934, shutter: [10.2, 12.6], door: 13.5 },
  { z0: 14.4, z1: 21.0, h: 6.2, floors: 2, wall: 0x35322f, shutter: [15.0, 18.2], door: 19.6, roof: 'antenna' },
  { z0: 21.0, z1: 28.0, h: 9.8, floors: 3, wall: 0x33363b, shutter: [21.6, 24.8], door: 26.4, balconies: true },
  { z0: 28.0, z1: 36.0, h: 7.2, floors: 2, wall: 0x3a3732, shutter: [28.8, 32.0], door: 34.0 },
];

/** Integer hash in [0, 1) (no Math.sin: Node and Chrome differ in its last bits). */
export function hashU(a: number, b: number, c = 0): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The windows of a building's upper floors: z middles of its bays (2.2 m apart, centred). */
export function bays(b: StreetBuilding): number[] {
  const n = Math.max(1, Math.floor((b.z1 - b.z0 - 0.5) / 2.2));
  const step = (b.z1 - b.z0) / n;
  return Array.from({ length: n }, (_, i) => b.z0 + step * (i + 0.5));
}

/** Which window is lit by night: about one in four, never two side by side on one floor. */
export function windowLit(bi: number, floor: number, bay: number): 'dark' | 'warm' | 'curtain' | 'blind' {
  if (bay > 0 && windowLit(bi, floor, bay - 1) !== 'dark') return 'dark';
  const u = hashU(bi * 7 + 3, floor * 13 + 1, bay * 31 + 5);
  if (u < 0.12) return 'warm';
  if (u < 0.22) return 'curtain';
  if (u < 0.3) return 'blind';
  return 'dark';
}

export interface StreetBlockLight {
  night: boolean;
  /** The haze far things are veiled toward (index.ts `crownHaze`). */
  haze: THREE.Color;
  /** The street lamp's head and colour (its warm wash on the facades, by night). */
  lamp: { pos: THREE.Vector3; color: THREE.Color } | null;
}

/** A non indexed, vertex coloured geometry under construction. */
class Quads {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  constructor(private readonly shade: (p: THREE.Vector3, base: THREE.Color, glow: boolean, out: THREE.Color) => THREE.Color) {}
  private readonly c = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()];
  private readonly v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  quad(a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, c: THREE.Vector3Tuple, d: THREE.Vector3Tuple, base: THREE.Color, glow = false): void {
    const ps = [a, b, c, d];
    for (let i = 0; i < 4; i++) {
      const p = ps[i]!;
      this.v[i]!.set(p[0], p[1], p[2]);
      this.shade(this.v[i]!, base, glow, this.c[i]!);
    }
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = this.v[i]!;
      const k = this.c[i]!;
      this.pos.push(p.x, p.y, p.z);
      this.col.push(k.r, k.g, k.b);
    }
  }
  /** A rectangle on a plane x = `x` facing +x (the street), z0..z1, y0..y1. */
  front(x: number, z0: number, z1: number, y0: number, y1: number, base: THREE.Color, glow = false): void {
    this.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], base, glow);
  }
  /** A level rectangle at `y`, x0..x1, z0..z1. */
  flat(y: number, x0: number, x1: number, z0: number, z1: number, base: THREE.Color): void {
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], base);
  }
  /** A rectangle on a plane z = `z`, x0..x1, y0..y1. */
  side(z: number, x0: number, x1: number, y0: number, y1: number, base: THREE.Color): void {
    this.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], base);
  }
  /** A box standing out of the facade or on a roof: its street face, top and both ends (no back, no bottom unless asked). */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, base: THREE.Color, under = false): void {
    this.front(x1, z0, z1, y0, y1, base);
    this.flat(y1, x0, x1, z0, z1, base);
    this.side(z0, x0, x1, y0, y1, base);
    this.side(z1, x0, x1, y0, y1, base);
    if (under) this.flat(y0, x0, x1, z0, z1, base);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    // Unlit: the normals are for the depth and normal passes only.
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** The street, the bank under the precinct and the town beyond, for a street at `streetY` (`STREET` in layout.ts). */
export function streetBlockGeometry(L: StreetBlockLight, s: { streetY: number; streetX1: number; streetZ0: number; streetZ1: number; bankZ0: number; bankZ1: number; hillZ1: number }): THREE.BufferGeometry {
  const Y0 = s.streetY;
  const tmp = new THREE.Color();
  const lampK = (p: THREE.Vector3): number => {
    if (!L.night || !L.lamp) return 0;
    const d = p.distanceTo(L.lamp.pos);
    return 0.5 / (1 + d * d * 0.09);
  };
  const shade = (p: THREE.Vector3, base: THREE.Color, glow: boolean, out: THREE.Color): THREE.Color => {
    out.copy(base);
    if (!glow) {
      // Darker toward the street (the light is the sky's), a touch of the lamp's sodium near it.
      const up = THREE.MathUtils.clamp((p.y - Y0) / 9, 0, 1);
      out.multiplyScalar(0.62 + 0.5 * up);
      const k = lampK(p);
      if (k > 0) out.add(tmp.copy(L.lamp!.color).multiplyScalar(k * 0.05));
    }
    const v = veilOf(p.x, p.y, p.z, 0.72) * (glow ? 0.55 : 0.8);
    return out.lerp(L.haze, v);
  };
  const Q = new Quads(shade);
  const C = (hex: number, k = 1): THREE.Color => new THREE.Color(hex).multiplyScalar(k);
  const frameC = C(0x1c1d1f);
  const darkGlass = C(0x1e232b);
  const darkGlassTop = C(0x2a313c);
  const ledgeC = C(0x55524c);
  const copingC = C(0x5e5a54);
  const roofC = C(0x2a2a2a);
  const pipeC = C(0x26282a);
  const acC = C(0x5e605e);
  const acGrill = C(0x2a2c2c);
  const shutterC = C(0x45474b);
  const shutterLine = C(0x2c2e31);
  const doorC = C(0x24221f);
  const signOff = C(0x4a4844);
  const warm = C(0xe8b06a, 1.05);
  const warmDim = C(0xb98a52);
  const cool = C(0xa8bcc4, 0.75);
  const night = L.night;
  const F = FRONT_X;

  STREET_ROW.forEach((b, bi) => {
    const top = Y0 + b.h;
    const wall = C(b.wall);
    // The facade, the roof, the end walls where a neighbour is lower (and at the row's two ends).
    Q.front(F, b.z0, b.z1, Y0, top, wall);
    Q.flat(top, BACK_X, F, b.z0, b.z1, roofC);
    const prev = STREET_ROW[bi - 1];
    const next = STREET_ROW[bi + 1];
    const endC = C(b.wall, 0.8);
    if (!prev || prev.h < b.h) Q.side(b.z0, BACK_X, F, prev ? Y0 + prev.h : Y0, top, endC);
    if (!next || next.h < b.h) Q.side(b.z1, BACK_X, F, next ? Y0 + next.h : Y0, top, endC);
    // Parapet coping and the floor ledges.
    Q.box(F, F + 0.05, top - 0.14, top + 0.04, b.z0, b.z1, copingC);
    for (let k = 1; k < b.floors; k++) Q.box(F, F + 0.06, Y0 + STOREY * k - 0.06, Y0 + STOREY * k + 0.06, b.z0, b.z1, ledgeC);
    // A downpipe at the north corner.
    Q.box(F, F + 0.07, Y0, top - 0.1, b.z1 - 0.2, b.z1 - 0.12, pipeC);

    // Upper floors: framed windows (sliding pairs: a middle mullion), sills, some lit, an air conditioner here and there.
    const zs = bays(b);
    for (let k = 1; k < b.floors; k++) {
      const fy = Y0 + STOREY * k;
      const y0 = fy + 0.8;
      const y1 = y0 + 1.2;
      zs.forEach((zm, j) => {
        const w = 1.25;
        const z0 = zm - w / 2;
        const z1 = zm + w / 2;
        Q.front(F + 0.004, z0 - 0.05, z1 + 0.05, y0 - 0.05, y1 + 0.05, frameC);
        const lit = night ? windowLit(bi, k, j) : 'dark';
        if (lit === 'dark') {
          // The sky in the glass: a little lighter at the top.
          Q.front(F + 0.008, z0, z1, y0 + (y1 - y0) * 0.55, y1, darkGlassTop);
          Q.front(F + 0.008, z0, z1, y0, y0 + (y1 - y0) * 0.55, darkGlass);
        } else if (lit === 'warm') Q.front(F + 0.008, z0, z1, y0, y1, warm, true);
        else if (lit === 'curtain') {
          // Drawn curtains: a dim warm glow, a brighter gap in the middle.
          Q.front(F + 0.008, z0, zm - 0.08, y0, y1, warmDim, true);
          Q.front(F + 0.008, zm + 0.08, z1, y0, y1, warmDim, true);
          Q.front(F + 0.008, zm - 0.08, zm + 0.08, y0, y1, warm, true);
        } else {
          // A blind: cool light in slats.
          for (let y = y0; y < y1 - 0.01; y += 0.1) {
            Q.front(F + 0.008, z0, z1, y, Math.min(y1, y + 0.07), cool, true);
            Q.front(F + 0.008, z0, z1, Math.min(y1, y + 0.07), Math.min(y1, y + 0.1), frameC);
          }
        }
        Q.front(F + 0.012, zm - 0.02, zm + 0.02, y0, y1, frameC);
        Q.box(F, F + 0.07, y0 - 0.1, y0 - 0.05, z0 - 0.08, z1 + 0.08, ledgeC);
        if (!b.balconies && hashU(bi + 11, k, j) < 0.35) {
          // An outdoor unit on a bracket beside the window, its fan grill toward the street.
          const az = j % 2 === 0 ? z1 + 0.15 : z0 - 0.85;
          Q.box(F, F + 0.3, y0 + 0.05, y0 + 0.6, az, az + 0.7, acC, true);
          Q.front(F + 0.302, az + 0.08, az + 0.48, y0 + 0.12, y0 + 0.52, acGrill);
        }
      });
      if (b.balconies) {
        // A balcony along the floor: its slab edge, a rail and balusters.
        const bx = F + 0.85;
        Q.box(F, bx, fy - 0.08, fy + 0.08, b.z0 + 0.3, b.z1 - 0.3, ledgeC, true);
        Q.box(bx - 0.04, bx, fy + 0.95, fy + 1.0, b.z0 + 0.3, b.z1 - 0.3, frameC);
        for (let z = b.z0 + 0.32; z < b.z1 - 0.3; z += 0.14) Q.box(bx - 0.03, bx - 0.01, fy + 0.08, fy + 0.95, z, z + 0.02, frameC);
      }
    }

    // The ground floor: a shutter (ribbed), a door with a lit transom by night, a sign box over the shop (no lettering).
    if (b.shutter) {
      const [s0, s1] = b.shutter;
      Q.front(F + 0.006, s0, s1, Y0, Y0 + 2.3, shutterC);
      for (let y = Y0 + 0.08; y < Y0 + 2.25; y += 0.09) Q.front(F + 0.01, s0, s1, y, y + 0.02, shutterLine);
      Q.box(F, F + 0.12, Y0 + 2.3, Y0 + 2.45, s0 - 0.05, s1 + 0.05, pipeC);
      const signLit = night && hashU(bi, 5, 9) < 0.6;
      Q.box(F, F + 0.1, Y0 + 2.55, Y0 + 2.95, s0 + 0.2, s1 - 0.2, signLit ? C(0x8a7e68) : signOff, true);
      if (signLit) Q.front(F + 0.101, s0 + 0.2, s1 - 0.2, Y0 + 2.55, Y0 + 2.95, C(hashU(bi, 6, 2) < 0.5 ? 0xb89a6a : 0x8aa8a0, 0.75), true);
    }
    Q.front(F + 0.006, b.door - 0.5, b.door + 0.5, Y0, Y0 + 2.15, frameC);
    Q.front(F + 0.01, b.door - 0.44, b.door + 0.44, Y0, Y0 + 1.95, doorC);
    Q.front(F + 0.01, b.door - 0.44, b.door + 0.44, Y0 + 1.98, Y0 + 2.1, night && bi % 2 === 0 ? warmDim : darkGlass, night && bi % 2 === 0);
    Q.box(F, F + 0.45, Y0 + 2.2, Y0 + 2.26, b.door - 0.65, b.door + 0.65, ledgeC, true);

    // Roof pieces.
    if (b.roof === 'tank') {
      const zc = (b.z0 + b.z1) / 2;
      for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) Q.box(-6.5 + dx - 0.04, -6.5 + dx + 0.04, top, top + 0.8, zc + dz - 0.04, zc + dz + 0.04, pipeC);
      Q.box(-7.2, -5.8, top + 0.8, top + 2.0, zc - 0.7, zc + 0.7, C(0x6a6c6e), true);
    } else if (b.roof === 'stair') {
      Q.box(-8.6, -6.4, top, top + 2.5, b.z0 + 1.0, b.z0 + 3.4, C(b.wall, 0.9));
    } else if (b.roof === 'antenna') {
      const zc = b.z0 + 2.2;
      Q.box(-6.04, -5.96, top, top + 3.2, zc - 0.04, zc + 0.04, pipeC);
      for (const [y, half] of [[top + 2.4, 0.9], [top + 2.8, 0.6], [top + 3.1, 0.4]] as const) Q.box(-6.03, -5.97, y, y + 0.03, zc - half, zc + half, pipeC);
    }
  });

  // The street on past the precinct (north and south of the baked street), the stone bank under the hill along it, and
  // the buildings closing its two ends.
  const asphalt = C(0x2c2c2e);
  const kerb = C(0x4e4c48);
  const bank = C(0x3a3c36);
  const x1 = s.streetX1;
  const ends = [
    [STREET_ROW[0]!.z0, s.streetZ0],
    [s.streetZ1, STREET_ROW[STREET_ROW.length - 1]!.z1],
  ] as const;
  for (const [z0, z1] of ends) {
    Q.flat(Y0, F, x1, z0, z1, asphalt);
    Q.box(x1 - 0.25, x1, Y0, Y0 + 0.12, z0, z1, kerb);
  }
  const zS = STREET_ROW[0]!.z0;
  const zN = STREET_ROW[STREET_ROW.length - 1]!.z1;
  // The stone bank under the hill (from the street up to the hill's soil), facing the street, either side of the precinct's
  // own bank (z 0 to 10), and the hill's soil on past the shrine's north slope (it stops at z 26).
  for (const [z0, z1] of [[zS, s.bankZ0], [s.bankZ1, zN]] as const) Q.quad([x1, Y0, z1], [x1, Y0, z0], [x1, 0, z0], [x1, 0, z1], bank);
  Q.flat(-0.02, x1, x1 + 14, s.hillZ1, zN, C(0x23251f));
  // The ends: a building across the street at each end, its face toward the shrine's steps.
  for (const [z, dir] of [[zN, -1], [zS, 1]] as const) {
    const h = 8.4;
    const wall = C(dir < 0 ? 0x34363a : 0x393531);
    Q.quad([F, Y0, z], [x1 + 1, Y0, z], [x1 + 1, Y0 + h, z], [F, Y0 + h, z], wall);
    for (let k = 1; k < 3; k++) {
      Q.quad([F, Y0 + STOREY * k - 0.05, z + dir * 0.05], [x1 + 1, Y0 + STOREY * k - 0.05, z + dir * 0.05], [x1 + 1, Y0 + STOREY * k + 0.05, z + dir * 0.05], [F, Y0 + STOREY * k + 0.05, z + dir * 0.05], ledgeC);
      for (let xw = F + 1.2; xw < x1 - 0.5; xw += 2.4) {
        const litW = night && hashU(Math.round(xw * 10), k, dir + 7) < 0.25;
        Q.quad([xw, Y0 + STOREY * k + 0.8, z + dir * 0.01], [xw + 1.2, Y0 + STOREY * k + 0.8, z + dir * 0.01], [xw + 1.2, Y0 + STOREY * k + 2.0, z + dir * 0.01], [xw, Y0 + STOREY * k + 0.8 + 1.2, z + dir * 0.01], litW ? warmDim : darkGlass, litW);
      }
    }
    Q.flat(Y0 + h, F, x1 + 1, dir < 0 ? z : z - 8, dir < 0 ? z + 8 : z, roofC);
  }
  return Q.geometry();
}
