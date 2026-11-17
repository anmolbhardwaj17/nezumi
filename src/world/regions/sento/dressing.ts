import * as THREE from 'three';
import type { ColliderDesc } from '../../../physics/colliders';
import type { BakeFill } from '../../../render/bakeData';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import { BASKET_SHELF, FRONT_DOOR, GETABAKO, MASSAGE, PARTITION, W_EAST } from './layout';

/**
 * P7-287 the sento's entrance and changing room (docs/environment_audit.md, Sento row 20: "the changing room is dark and bare
 * behind the bather; the entrance is one flat locker wall"):
 *   - the entrance: the umbrella stand moved into the corner by the front door (where the entrance view sees it), a third
 *     umbrella (a clear vinyl one) in it, and a low open slipper rack in front of the shoe lockers' south end with guest
 *     slippers on its two tiers, a pair of street shoes left beside it;
 *   - the changing room's east end (the dark far wall behind the bather): a warm wall lamp on a bracket over the basket shelf
 *     (its bulb and shade lit, its light a bake fill: no gem, no runtime light, so no stealth number moves), a tall rattan
 *     basket of used towels in the corner south of the shelf, and an old standing electric fan by the glass wall west of
 *     the massage chair (behind the bather on the bench, as the room's view sees it).
 * All of it stands off the routes, the anchors, the hide spots, the humans' lane and the M26 and M38 spots (`dressing.test`).
 * Parts go into the region's floor PartBuilder on surfaces it already draws (wood, paint, enamel, plastic, cloth, metal,
 * rubber); the lamp's lit bulb and shade are the region's own lamp materials (`index.ts`).
 */

const HALF_PI = Math.PI / 2;
/** A small hash in 0..1 (no Math.random in game code). */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The umbrella stand in the corner by the front door (west of the door's frame, south of the shoe lockers). */
export const UMBRELLA_STAND = { x: 0.34, z: 0.32, r: 0.1, h: 0.45 } as const;
/** The low open slipper rack in front of the shoe lockers' south end (x out from their doors, z along them). */
export const SLIPPER_RACK = { x0: GETABAKO.x1 + 0.05, x1: GETABAKO.x1 + 0.35, z0: 0.68, z1: 1.38, h: 0.34, tier: 0.17 } as const;
/** The street shoes left beside the rack. */
export const STREET_SHOES = { x: 0.88, z: 1.12 } as const;
/** The standing fan by the glass wall west of the massage chair (behind the bench's bather from the room), turned to the room. */
export const FAN = { x: MASSAGE.x0 - 0.62, z: PARTITION.z0 - 0.44, base: 0.15, head: 0.95, r: 0.17 } as const;
/** The rattan basket of used towels in the corner south of the basket shelf. */
export const TOWEL_BASKET = { x: 10.66, z: 0.34, r: 0.2, h: 0.46 } as const;
/** The wall lamp on the east wall over the basket shelf's middle (`bulb` in world space). */
export const WALL_LAMP = { z: (BASKET_SHELF.z0 + BASKET_SHELF.z1) / 2, y: 2.02, out: 0.24, bulb: [W_EAST.x0 - 0.24, 1.95, (BASKET_SHELF.z0 + BASKET_SHELF.z1) / 2] as V3 } as const;

/** Bake fills for the wall lamp: its warm pool on the wall and the shelf, a softer spill down to the corner and the floor. */
export const SENTO_DRESS_FILLS: ReadonlyArray<readonly [V3, BakeFill]> = [
  [[W_EAST.x0 - 0.3, 1.7, WALL_LAMP.z], { color: 0xffc890, intensity: 2.2, distance: 2.6, decay: 1.6 }],
  [[W_EAST.x0 - 0.7, 1.0, 0.45], { color: 0xffc890, intensity: 0.8, distance: 1.6, decay: 1.6 }],
];

export interface SentoDressHost {
  /** The floor PartBuilder (world space, y 0 is the floor). */
  b: PartBuilder;
  colliders: ColliderDesc[];
}

const boxCol = (min: V3, max: V3, tag: string, surface: ColliderDesc['surface']): ColliderDesc => ({ shape: 'box', pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], half: [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2], tag, surface });
const cylCol = (x: number, y0: number, y1: number, z: number, r: number, tag: string, surface: ColliderDesc['surface']): ColliderDesc => ({ shape: 'cylinder', pos: [x, (y0 + y1) / 2, z], halfHeight: (y1 - y0) / 2, radius: r, tag, surface });

/** A guest slipper (vinyl: a sole and a band over the toes), toes toward -x, its heel at `at`. */
function slipper(b: PartBuilder, at: V3, yaw: number, color: number): void {
  b.group({ at, rot: [0, yaw, 0] }, () => {
    b.chamferBox('rubber', 0x2a2c30, [0.24, 0.012, 0.09], 0.004, { at: [-0.12, 0.006, 0] });
    b.chamferBox('plastic', color, [0.236, 0.006, 0.086], 0.003, { at: [-0.12, 0.015, 0] });
    b.cyl('plastic', color, 0.046, 0.046, 0.11, { at: [-0.17, 0.016, 0], rot: [HALF_PI, 0, 0], scale: [1, 1, 0.75] }, 12, true);
  });
}

/** One street shoe (a canvas sneaker on a pale sole), toe toward +x local, its heel at `at`. */
function sneaker(b: PartBuilder, at: V3, yaw: number): void {
  b.group({ at, rot: [0, yaw, 0] }, () => {
    b.chamferBox('rubber', 0xd8d4ca, [0.26, 0.024, 0.092], 0.01, { at: [0.13, 0.012, 0] });
    b.chamferBox('cloth', 0x2e3a52, [0.2, 0.05, 0.082], 0.022, { at: [0.12, 0.048, 0] });
    b.chamferBox('cloth', 0x2e3a52, [0.08, 0.04, 0.08], 0.018, { at: [0.235, 0.036, 0] });
    b.box('cloth', 0xe8e4da, [0.05, 0.004, 0.05], { at: [0.16, 0.074, 0], rot: [0, 0, -0.3] });
  });
}

export function dressSento(h: SentoDressHost): void {
  const { b, colliders } = h;

  // ---- The umbrella stand by the front door: a green enamel pot, three umbrellas leaning into the corner.
  {
    const U = UMBRELLA_STAND;
    b.cyl('enamel', 0x3a4a46, U.r, U.r * 0.92, U.h, { at: [U.x, U.h / 2, U.z] }, 16);
    b.torus('enamel', 0x2e3c38, U.r, 0.008, { at: [U.x, U.h, U.z], rot: [HALF_PI, 0, 0] }, 5, 18);
    b.cyl('paint', 0x14181a, U.r - 0.012, U.r - 0.012, 0.004, { at: [U.x, U.h - 0.03, U.z] }, 14);
    // A navy umbrella and a red one leaning into the corner, a clear vinyl one with a white hook handle.
    const brolly = (dx: number, dz: number, tx: number, tz: number, top: number, color: number, grip: number): void => {
      const a: V3 = [U.x + dx, 0.06, U.z + dz];
      const c: V3 = [U.x + tx, top, U.z + tz];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      const rx = Math.atan2(c[2] - a[2], c[1] - a[1]);
      const rz = -Math.atan2(c[0] - a[0], c[1] - a[1]);
      b.group({ at: a, rot: [rx, 0, rz] }, () => {
        // The folded canopy: a spindle from the tip (in the stand) to the runner, its strap round the middle.
        const L = len * 0.8;
        b.lathe('paint', color, [[0.002, 0], [0.008, 0.02], [0.03, L * 0.45], [0.026, L * 0.75], [0.012, L], [0.004, L + 0.01]], {}, 10);
        b.cyl('paint', color, 0.032, 0.032, 0.025, { at: [0, L * 0.55, 0.006], scale: [1, 1, 0.8] }, 10);
        b.cyl('metal', 0xa8acb0, 0.005, 0.005, len - L, { at: [0, (L + len) / 2, 0] }, 6);
        // The crook: a straight grip, its hook over the top.
        const R = 0.032;
        b.cyl('plastic', grip, 0.011, 0.011, 0.09, { at: [0, len + 0.045, 0] }, 8);
        b.add('plastic', grip, new THREE.TorusGeometry(R, 0.011, 6, 12, Math.PI), { at: [R, len + 0.09, 0] });
      });
    };
    brolly(0.02, 0.01, -0.12, -0.06, 0.86, 0x1a2a4a, 0x3a2a20);
    brolly(-0.02, 0.03, -0.1, 0.08, 0.8, 0x8a2a20, 0x2a2a2c);
    brolly(0.03, -0.02, 0.02, -0.12, 0.84, 0xc8ccd0, 0xf0ece4);
    colliders.push(cylCol(U.x, 0, U.h, U.z, U.r, 'umbrella_stand', 'metal'));
  }

  // ---- The slipper rack: a low open pine rack of two tiers, guest slippers on both, a pair of street shoes beside it.
  {
    const R = SLIPPER_RACK;
    const pine = 0xb89a6a;
    for (const x of [R.x0 + 0.015, R.x1 - 0.015]) for (const z of [R.z0 + 0.015, R.z1 - 0.015]) b.box('wood', 0x9a7c50, [0.03, R.h, 0.03], { at: [x, R.h / 2, z] });
    // The tiers are slats along z (a draining rack), a rail along the back and the front of each.
    for (const y of [0.05, R.tier + 0.04]) {
      for (let k = 0; k < 4; k++) b.box('wood', k % 2 ? pine : 0xc4a676, [0.05, 0.014, R.z1 - R.z0 - 0.03], { at: [R.x0 + 0.04 + k * 0.074, y, (R.z0 + R.z1) / 2] });
      for (const x of [R.x0 + 0.015, R.x1 - 0.015]) b.box('wood', 0x9a7c50, [0.024, 0.03, R.z1 - R.z0], { at: [x, y - 0.012, (R.z0 + R.z1) / 2] });
    }
    b.box('wood', 0x9a7c50, [R.x1 - R.x0, 0.02, 0.03], { at: [(R.x0 + R.x1) / 2, R.h - 0.01, R.z0 + 0.015] });
    b.box('wood', 0x9a7c50, [R.x1 - R.x0, 0.02, 0.03], { at: [(R.x0 + R.x1) / 2, R.h - 0.01, R.z1 - 0.015] });
    // Guest slippers in pairs (toes in, heels to the room), a gap where a pair is out.
    const colors = [0x2a5a8a, 0x3a6a4a, 0x2a5a8a, 0x8a3a3a];
    const tiers = [0.057, R.tier + 0.047];
    let n = 0;
    for (const [t, y] of tiers.entries()) {
      for (let k = 0; k < 3; k++) {
        if (t === 1 && k === 1) continue;
        const zc = R.z0 + 0.12 + k * 0.23;
        const c = colors[n++ % colors.length] as number;
        for (const s of [-1, 1]) slipper(b, [R.x1 - 0.03, y, zc + s * 0.048], (hash(k, t) - 0.5) * 0.08, c);
      }
    }
    colliders.push(boxCol([R.x0, 0, R.z0], [R.x1, R.h, R.z1], 'slipper_rack', 'wood'));
    // The street shoes, one turned over on its side.
    const S = STREET_SHOES;
    sneaker(b, [S.x - 0.06, 0, S.z - 0.07], -0.25);
    sneaker(b, [S.x - 0.04, 0, S.z + 0.06], 0.35);
    colliders.push(boxCol([S.x - 0.1, 0, S.z - 0.15], [S.x + 0.16, 0.07, S.z + 0.12], 'street_shoes', 'cloth'));
  }

  // ---- The wall lamp's bracket (its shade and bulb are the region's lit lamp materials, built in index.ts).
  {
    const x0 = W_EAST.x0;
    const L = WALL_LAMP;
    b.box('paint', 0x3a3a36, [0.012, 0.12, 0.08], { at: [x0 - 0.006, L.y + 0.04, L.z] });
    b.cyl('paint', 0x3a3a36, 0.008, 0.008, L.out, { at: [x0 - L.out / 2, L.y + 0.07, L.z], rot: [0, 0, HALF_PI] }, 6);
    b.cyl('paint', 0x3a3a36, 0.006, 0.006, 0.08, { at: [x0 - L.out + 0.004, L.y + 0.035, L.z] }, 6);
    // Its cord down the wall to a switch box under the shelf's top, a tack every 0.3 m.
    b.cyl('cloth', 0x1a1612, 0.004, 0.004, L.y - 1.32, { at: [x0 - 0.006, (L.y + 1.32) / 2, L.z + 0.06] }, 4);
    b.box('enamel', 0xd8d0c0, [0.03, 0.08, 0.05], { at: [x0 - 0.015, 1.3, L.z + 0.06] });
    for (let y = 1.42; y < L.y; y += 0.18) b.box('metal', 0x8a8c90, [0.006, 0.006, 0.014], { at: [x0 - 0.008, y, L.z + 0.06] });
  }

  // ---- The standing fan: an old cream enamel base and pole, a pale blue blade behind a wire cage, turned to the room.
  {
    const F = FAN;
    b.cyl('enamel', 0xd8d2bc, F.base, F.base + 0.01, 0.03, { at: [F.x, 0.015, F.z] }, 20);
    b.cyl('enamel', 0xc8c2ac, 0.05, F.base - 0.02, 0.025, { at: [F.x, 0.04, F.z] }, 16);
    for (const [i, c] of [0x3a8a5a, 0xc8a030, 0xc83a2a].entries()) b.box('plastic', c, [0.018, 0.012, 0.018], { at: [F.x - 0.06 + i * 0.03, 0.056, F.z - 0.06] });
    b.cyl('metal', 0xb0b4b8, 0.012, 0.012, F.head - 0.06, { at: [F.x, (F.head - 0.06) / 2 + 0.05, F.z] }, 8);
    b.cyl('enamel', 0xd8d2bc, 0.022, 0.022, 0.09, { at: [F.x, F.head - 0.06, F.z] }, 10);
    // The head faces the room (-x) and a little south (toward the bench).
    const yaw = -HALF_PI - 0.35;
    b.group({ at: [F.x, F.head, F.z], rot: [0, yaw, 0] }, () => {
      b.cyl('enamel', 0xd8d2bc, 0.07, 0.06, 0.14, { at: [0, 0, -0.06], rot: [HALF_PI, 0, 0] }, 14);
      b.sphere('enamel', 0xc8c2ac, 0.05, { at: [0, 0, -0.14], scale: [1, 1, 0.7] }, 10);
      b.cyl('metal', 0x8a8e94, 0.012, 0.012, 0.03, { at: [0, 0, 0.025], rot: [HALF_PI, 0, 0] }, 8);
      // Three pale blue blades on the hub.
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3 + 0.4;
        b.box('plastic', 0x8ab4d0, [0.07, F.r * 0.78, 0.006], { at: [Math.sin(a) * F.r * 0.44, Math.cos(a) * F.r * 0.44, 0.05], rot: [0.25, 0, -a] });
      }
      b.cyl('plastic', 0x6a94b0, 0.03, 0.03, 0.02, { at: [0, 0, 0.055], rot: [HALF_PI, 0, 0] }, 12);
      // The wire cage: rings front and back, ribs over its dome, a badge on the front.
      for (const [r, z] of [[F.r, 0.035], [F.r * 0.66, 0.085], [F.r * 0.3, 0.1], [F.r, 0.075]] as const) b.torus('metal', 0xb8bcc0, r, 0.0022, { at: [0, 0, z] }, 4, 28);
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI * 2) / 12;
        b.box('metal', 0xb8bcc0, [0.003, F.r * 0.72, 0.003], { at: [Math.sin(a) * F.r * 0.64, Math.cos(a) * F.r * 0.64, 0.09], rot: [0, 0, -a] });
      }
      b.cyl('enamel', 0x2a5a8a, 0.022, 0.022, 0.006, { at: [0, 0, 0.105], rot: [HALF_PI, 0, 0] }, 12);
    });
    colliders.push(cylCol(F.x, 0, 0.05, F.z, F.base, 'fan_base', 'metal'));
    colliders.push(cylCol(F.x, 0.05, F.head + 0.18, F.z, 0.05, 'fan_pole', 'metal'));
  }

  // ---- The rattan basket of used towels: a woven tub (bands and ribs), towels heaped in it, one over the rim.
  {
    const T = TOWEL_BASKET;
    b.lathe('wood', 0xd0aa74, [[0.0, 0.0], [T.r * 0.82, 0.0], [T.r * 0.86, 0.01], [T.r, T.h], [T.r - 0.012, T.h], [T.r * 0.84, 0.02], [0.0, 0.02]], { at: [T.x, 0, T.z] }, 24);
    for (let k = 0; k < 9; k++) {
      const y = 0.03 + (k * (T.h - 0.05)) / 8;
      const r = T.r * 0.84 + (T.r * 0.16 * y) / T.h + 0.002;
      b.torus('wood', k % 2 ? 0xb08a58 : 0xc49c66, r, 0.006, { at: [T.x, y, T.z], rot: [HALF_PI, 0, 0] }, 4, 24);
    }
    b.torus('wood', 0x9a7448, T.r + 0.004, 0.012, { at: [T.x, T.h, T.z], rot: [HALF_PI, 0, 0] }, 5, 24);
    // Used towels heaped over the rim (white, a pale blue, a striped one), one hanging down the side toward the room.
    for (const [dx, dz, r, c] of [[-0.04, 0.02, 0.15, 0xe8e2d6], [0.06, -0.05, 0.12, 0x8aa4c0], [0.02, 0.07, 0.11, 0xf0ece4], [-0.06, -0.06, 0.1, 0xd8d0c2]] as const) b.sphere('cloth', c, r, { at: [T.x + dx, T.h - 0.02, T.z + dz], scale: [1.1, 0.5, 1] }, 10);
    // The hanging towel follows the basket's outer wall (it leans in toward the foot), its fold over the rim.
    const lean = Math.atan2(T.r * 0.16, T.h);
    b.box('cloth', 0xe8e2d6, [0.03, 0.02, 0.2], { at: [T.x - T.r + 0.004, T.h + 0.006, T.z + 0.02] });
    b.box('cloth', 0xe8e2d6, [0.01, 0.24, 0.2], { at: [T.x - T.r - 0.004 + 0.12 * Math.sin(lean), T.h - 0.12, T.z + 0.02], rot: [0, 0, lean] });
    b.box('cloth', 0x6a8ab0, [0.011, 0.02, 0.2], { at: [T.x - T.r - 0.004 + 0.2 * Math.sin(lean), T.h - 0.2, T.z + 0.02], rot: [0, 0, lean] });
    colliders.push(cylCol(T.x, 0, T.h, T.z, T.r, 'towel_basket', 'cloth'));
  }
}

/** Floor footprints (x, z rects) of what the dressing stands on the floor, for the route and spot checks. */
export function dressFootprints(): Array<{ id: string; min: [number, number]; max: [number, number] }> {
  const disc = (id: string, x: number, z: number, r: number): { id: string; min: [number, number]; max: [number, number] } => ({ id, min: [x - r, z - r], max: [x + r, z + r] });
  return [
    disc('umbrella_stand', UMBRELLA_STAND.x, UMBRELLA_STAND.z, UMBRELLA_STAND.r),
    { id: 'slipper_rack', min: [SLIPPER_RACK.x0, SLIPPER_RACK.z0], max: [SLIPPER_RACK.x1, SLIPPER_RACK.z1] },
    { id: 'street_shoes', min: [STREET_SHOES.x - 0.1, STREET_SHOES.z - 0.15], max: [STREET_SHOES.x + 0.16, STREET_SHOES.z + 0.12] },
    disc('fan', FAN.x, FAN.z, FAN.base),
    disc('towel_basket', TOWEL_BASKET.x, TOWEL_BASKET.z, TOWEL_BASKET.r),
  ];
}

/** The front door's span (x) on the south wall, kept clear in front of it. */
export const FRONT_DOOR_SPAN = { x0: FRONT_DOOR.x0, x1: FRONT_DOOR.x1 } as const;
