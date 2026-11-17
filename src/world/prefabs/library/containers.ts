import * as THREE from 'three';
import { def, type PrefabDef } from './types';
import { hashNoise, pointsOf, smoothBlob, type PartBuilder, type V3 } from '../parts';
import { LABEL_ATLAS, labelQuad } from '../labelAtlas';

const HALF_PI = Math.PI / 2;

/** Crates, boxes, bins and the rest of what gets stacked and dumped in a back alley. */
function bagGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.25, 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 1 + hashNoise(Math.round(x * 40), Math.round(y * 40), Math.round(z * 40), 3) * 0.11;
    // Soft sag: wider low down, a flat bottom, a squeezed top where the knot is.
    const squeeze = y > 0.1 ? 1 - (y - 0.1) * 1.4 : 1;
    pos.setXYZ(i, x * k * squeeze * 1.05, Math.max(-0.2, y * k * 0.9) + 0.2, z * k * squeeze);
  }
  // P2-128: weld before shading; the non indexed icosahedron shaded per face and the bag read as a faceted rock.
  return smoothBlob(g);
}

/**
 * P7-240: the bag's drawn body: a sphere pushed out in four soft bulges and in along two folds, sagging wide at the
 * bottom (flat on the floor) and gathered at the top into the neck. Its envelope stays inside the old hull's size.
 */
function bagBody(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.25, 18, 12);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const bulges: Array<[number, number, number, number]> = [
    [0.8, -0.3, 0.55, 0.2],
    [-0.7, -0.2, 0.7, 0.15],
    [-0.4, 0.05, -0.9, 0.18],
    [0.75, 0.3, -0.6, 0.12],
  ];
  const folds: Array<[number, number]> = [[0.6, 0.09], [2.9, 0.08], [4.4, 0.07]];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    const n = v.clone().normalize();
    let k = 1;
    for (const [bx, by, bz, amt] of bulges) {
      const d = n.x * bx + n.y * by + n.z * bz;
      const len = Math.hypot(bx, by, bz);
      k += amt * Math.max(0, d / len) ** 2;
    }
    // Folds: a narrow crease along a meridian, strongest round the middle.
    const az = Math.atan2(n.z, n.x);
    for (const [a0, amt] of folds) {
      const da = Math.atan2(Math.sin(az - a0), Math.cos(az - a0));
      k -= amt * Math.exp(-((da / 0.28) ** 2)) * (1 - Math.abs(n.y));
    }
    // Gathered creases running up into the neck.
    if (n.y > 0.2) k -= 0.14 * ((n.y - 0.2) / 0.8) * Math.abs(Math.sin(az * 2.5 + 0.5));
    k += hashNoise(Math.round(v.x * 40), Math.round(v.y * 40), Math.round(v.z * 40), 7) * 0.03;
    const squeeze = n.y > 0.3 ? 1 - (n.y - 0.3) * 1.3 : 1;
    const x = v.x * k * squeeze * 0.93;
    const z = v.z * k * squeeze * 0.92;
    const y = Math.max(-0.2, v.y * k * 0.9) + 0.2;
    pos.setXYZ(i, x, y, z);
  }
  return smoothBlob(g);
}

/** P7-240: the green grey street bin (about 850 triangles on paint and rubber). */
function buildTrashBin(b: PartBuilder): void {
  const body = 0x4d5c52;
  // Outside, bottom to top: the foot, three ribs, the rolled rim under the lid.
  const profile: Array<[number, number]> = [
    [0.192, 0], [0.2, 0.02], [0.203, 0.05],
    [0.205, 0.13], [0.218, 0.142], [0.218, 0.156], [0.207, 0.168],
    [0.214, 0.31], [0.227, 0.322], [0.227, 0.336], [0.216, 0.348],
    [0.223, 0.48], [0.236, 0.492], [0.236, 0.506], [0.225, 0.518],
    [0.232, 0.585], [0.239, 0.596],
  ];
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 16);
  // A dent low on one side: pushed in up to 1.4 cm round a point on the -x side.
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const az = Math.atan2(z, x);
    const da = Math.atan2(Math.sin(az - 2.6), Math.cos(az - 2.6));
    const f = Math.exp(-((da / 0.42) ** 2) - (((y - 0.24) / 0.09) ** 2));
    const r = Math.hypot(x, z);
    const s = r > 0 ? (r - 0.014 * f) / r : 1;
    pos.setXYZ(i, x * s, y, z * s);
  }
  g.computeVertexNormals();
  b.add('paint', body, g);
  // The lid: under the lip, the outer edge, the gently domed top.
  b.lathe('paint', 0x3b4840, [[0.226, 0.596], [0.247, 0.6], [0.248, 0.617], [0.238, 0.628], [0.08, 0.65], [0.0, 0.654]], undefined, 16);
  b.bevelBox('paint', 0x2c3631, [0.12, 0.022, 0.034], { axis: 'z', r: [0, 0, 0.008, 0.008] }, { at: [0, 0.664, 0] });
  // Side handles: a rubber loop on two bosses each side.
  for (const s of [-1, 1]) {
    // A half torus with its ends on the wall (along z) and the loop out from it (along x).
    const loop = new THREE.TorusGeometry(0.04, 0.0065, 4, 8, Math.PI);
    loop.rotateX(-HALF_PI);
    loop.rotateY(s > 0 ? -HALF_PI : HALF_PI);
    b.add('rubber', 0x20262a, loop, { at: [s * 0.222, 0.4, 0] });
    for (const dz of [-0.04, 0.04]) b.box('paint', 0x3b4840, [0.012, 0.024, 0.014], { at: [s * 0.226, 0.4, dz] });
  }
}

/** P7-302: the cardboard box (45 x 35 x 30 cm, 4 mm board). */
function buildCardboardBox(b: PartBuilder): void {
  const W = 0.45, D = 0.35, H = 0.3, t = 0.004, fd = 0.175;
  const inside = 0xb08a5c;
  const edge = 0x9a774c;
  const A = LABEL_ATLAS;
  // The board shell: four walls and the floor (paint), the cut top edges a little darker.
  for (const s of [-1, 1]) {
    b.box('paint', inside, [W, H, t], { at: [0, H / 2, s * (D / 2 - t / 2)] });
    b.box('paint', inside, [t, H, D - 2 * t], { at: [s * (W / 2 - t / 2), H / 2, 0] });
    b.box('paint', edge, [W, 0.0012, t + 0.0004], { at: [0, H + 0.0006, s * (D / 2 - t / 2)] });
    b.box('paint', edge, [t + 0.0004, 0.0012, D - 2 * t], { at: [s * (W / 2 - t / 2), H + 0.0006, 0] });
  }
  b.box('paint', 0x7a5e3e, [W - 2 * t, t, D - 2 * t], { at: [0, t / 2, 0] });
  // The printed outsides, 0.6 mm proud of the shell.
  labelQuad(b, A.kraft, W, H, { at: [0, H / 2, D / 2 + 0.0006] });
  labelQuad(b, A.kraft, W, H, { at: [0, H / 2, -D / 2 - 0.0006], rot: [0, Math.PI, 0] }, 0xf2ece4);
  labelQuad(b, A.kraftEnd, D, H, { at: [W / 2 + 0.0006, H / 2, 0], rot: [0, HALF_PI, 0] }, 0xf6f0e8);
  labelQuad(b, A.kraftEnd, D, H, { at: [-W / 2 - 0.0006, H / 2, 0], rot: [0, -HALF_PI, 0] }, 0xeee6dc);
  // A flap: hinged on the outer top edge of a wall that faces +z in the hinge frame, `lean` radians outward from upright.
  const flap = (len: number, at: V3, yaw: number, lean: number, tape: boolean): void => {
    b.group({ at, rot: [0, yaw, 0] }, () => {
      b.group({ rot: [lean, 0, 0] }, () => {
        b.box('paint', inside, [len, fd, t], { at: [0, fd / 2, -t / 2] });
        b.box('paint', edge, [len, 0.0012, t + 0.0004], { at: [0, fd + 0.0006, -t / 2] });
        labelQuad(b, { ...A.kraftEnd, h: 26 }, len, fd, { at: [0, fd / 2, 0.0006] }, 0xf4eee6);
        // Half the slit tape along the free edge.
        if (tape) b.box('paint', 0xc89a58, [len * 0.98, 0.026, 0.0008], { at: [0, fd - 0.013, 0.0012] });
      });
    });
  };
  flap(W - 0.004, [0, H, D / 2], 0, 0.6, true);
  flap(W - 0.004, [0, H, -D / 2], Math.PI, 0.3, true);
  flap(D - 2 * t - 0.004, [W / 2, H, 0], HALF_PI, -0.32, false);
  flap(D - 2 * t - 0.004, [-W / 2, H, 0], -HALF_PI, -1.2, false);
  // The cut tape's ends down both end walls, and a shipping sticker with three printed rules.
  for (const s of [-1, 1]) {
    b.box('paint', 0xc89a58, [0.0008, 0.07, 0.05], { at: [s * (W / 2 + 0.0012), H - 0.035, 0.004 * s] });
    b.box('paint', 0xb08446, [0.0008, 0.004, 0.05], { at: [s * (W / 2 + 0.0016), H - 0.0705, 0.004 * s], rot: [0.08 * s, 0, 0] });
  }
  b.box('paint', 0xe8e4da, [0.12, 0.075, 0.0008], { at: [-0.11, 0.15, D / 2 + 0.0014], rot: [0, 0, 0.03] });
  for (const [dy, w] of [[0.018, 0.08], [0.004, 0.09], [-0.012, 0.055]] as const) b.box('paint', 0x3a3530, [w, 0.005, 0.0006], { at: [-0.115 + (w - 0.09) / 2, 0.15 + dy, D / 2 + 0.0024], rot: [0, 0, 0.03] });
  // The printed handling marks (this way up, fragile) in a ruled box, 1 mm proud of the print: sharp at the rat's eye.
  const ink = 0x3a2e24;
  const mz = D / 2 + 0.0016;
  const mx = 0.135, my = 0.2, fw = 0.075, fh = 0.105, lw = 0.0035;
  for (const s of [-1, 1]) {
    b.box('paint', ink, [fw, lw, 0.0006], { at: [mx, my + s * (fh / 2 - lw / 2), mz] });
    b.box('paint', ink, [lw, fh - 2 * lw, 0.0006], { at: [mx + s * (fw / 2 - lw / 2), my, mz] });
    // An up arrow: shaft and head.
    b.box('paint', ink, [0.004, 0.022, 0.0006], { at: [mx + s * 0.016, my + 0.016, mz] });
    b.add('paint', ink, new THREE.CircleGeometry(0.0095, 3), { at: [mx + s * 0.016, my + 0.031, mz], rot: [0, 0, HALF_PI] });
  }
  b.box('paint', ink, [0.052, 0.003, 0.0006], { at: [mx, my - 0.003, mz] });
  // The glass: an upturned triangle bowl, a stem and a foot.
  b.add('paint', ink, new THREE.CircleGeometry(0.011, 3), { at: [mx, my - 0.019, mz], rot: [0, 0, -HALF_PI] });
  b.box('paint', ink, [0.003, 0.012, 0.0006], { at: [mx, my - 0.03, mz] });
  b.box('paint', ink, [0.016, 0.003, 0.0006], { at: [mx, my - 0.037, mz] });
}

/** P7-302: the foam fish crate (55 x 40 x 27 cm, 3 cm walls) and its lid slid 20 cm off to +x. */
function buildStyroCrate(b: PartBuilder): void {
  const W = 0.55, D = 0.4, H = 0.27, T = 0.03;
  const foam = 0xffffff;
  const shade = 0xe6e8e4;
  b.bevelBox('styrofoam', shade, [W - 0.01, T, D - 0.01], { axis: 'y', r: 0.02, seg: 2 }, { at: [0, T / 2, 0] });
  for (const s of [-1, 1]) {
    b.bevelBox('styrofoam', foam, [W - 0.04, H, T], { axis: 'x', r: 0.007, seg: 2 }, { at: [0, H / 2, s * (D / 2 - T / 2)] });
    b.bevelBox('styrofoam', foam, [T, H, D - 0.04], { axis: 'z', r: 0.007, seg: 2 }, { at: [s * (W / 2 - T / 2), H / 2, 0] });
    // The rim band (a little proud all round) and the raised rib round the middle.
    b.bevelBox('styrofoam', foam, [W - 0.05, 0.03, T + 0.008], { axis: 'x', r: 0.008, seg: 2 }, { at: [0, H - 0.015, s * (D / 2 - T / 2 + 0.004)] });
    b.bevelBox('styrofoam', foam, [T + 0.008, 0.03, D - 0.05], { axis: 'z', r: 0.008, seg: 2 }, { at: [s * (W / 2 - T / 2 + 0.004), H - 0.015, 0] });
    b.bevelBox('styrofoam', shade, [W - 0.09, 0.016, 0.006], { axis: 'x', r: 0.003 }, { at: [0, 0.12, s * (D / 2 + 0.002)] });
    b.bevelBox('styrofoam', shade, [0.006, 0.016, D - 0.09], { axis: 'z', r: 0.003 }, { at: [s * (W / 2 + 0.002), 0.12, 0] });
    // The hand hold: a dark recess under the rim band in each end.
    b.bevelBox('styrofoam', 0x8c8e8a, [0.0015, 0.022, 0.11], { axis: 'x', r: 0.008, seg: 2 }, { at: [s * (W / 2 + 0.0008), H - 0.06, 0] });
  }
  // Rounded corner posts over the wall joints.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.bevelBox('styrofoam', foam, [0.05, H, 0.05], { axis: 'y', r: 0.018, seg: 3 }, { at: [sx * (W / 2 - 0.025), H / 2, sz * (D / 2 - 0.025)] });
  // Crushed ice in the open end: a pale bed and lumps.
  b.box('plastic', 0xb4c6ce, [W - 2 * T, 0.004, D - 2 * T], { at: [0, 0.16, 0] });
  for (let i = 0; i < 12; i++) {
    const x = -0.22 + (i % 4) * 0.045 + hashNoise(i, 3, 1, 5) * 0.02;
    const z = -0.13 + Math.floor(i / 4) * 0.12 + hashNoise(i, 7, 2, 5) * 0.03;
    const r = 0.022 + (i % 3) * 0.006;
    b.add('plastic', i % 2 ? 0xd8e6ec : 0xc6d8e0, new THREE.IcosahedronGeometry(r, 0), { at: [x, 0.163 + r * 0.4, z], rot: [i * 0.7, i * 1.3, 0], scale: [1, 0.7, 1] });
  }
  // The lid, slid off: rounded edges, a raised panel on top, a lip underneath along its edges.
  b.group({ at: [0.2, H, 0.01], rot: [0, 0.08, 0] }, () => {
    b.bevelBox('styrofoam', foam, [W, T, D], { axis: 'y', r: 0.022, seg: 3 }, { at: [0, T / 2, 0] });
    b.bevelBox('styrofoam', shade, [W - 0.12, 0.006, D - 0.12], { axis: 'y', r: 0.02, seg: 2 }, { at: [0, T + 0.003, 0] });
    b.bevelBox('styrofoam', foam, [W - 0.02, 0.012, 0.012], { axis: 'x', r: 0.005 }, { at: [0, T + 0.006, D / 2 - 0.035] });
  });
}

/** P7-302: the mop bucket (a lathe in one piece, outside up, over the rim, inside down). */
function buildBucket(b: PartBuilder): void {
  const body = 0xc6a02a;
  const profile: Array<[number, number]> = [
    [0, 0.004], [0.112, 0.004], [0.118, 0], [0.124, 0.002], [0.125, 0.016], [0.121, 0.022],
    [0.126, 0.09], [0.131, 0.094], [0.131, 0.104], [0.128, 0.108],
    [0.134, 0.17], [0.139, 0.174], [0.139, 0.184], [0.136, 0.188],
    [0.148, 0.262], [0.156, 0.265], [0.159, 0.272], [0.157, 0.279], [0.15, 0.282], [0.143, 0.279],
    [0.139, 0.26], [0.117, 0.016], [0, 0.014],
  ];
  const from = b.parts.length;
  b.lathe('plastic', body, profile, undefined, 20);
  // The inside reads in shade: darker the deeper, by the wall radius at that height.
  b.shade(from, (x, y, z) => {
    const r = Math.hypot(x, z);
    const outer = 0.121 + (Math.max(0.022, Math.min(0.262, y)) - 0.022) * 0.11375;
    return r < outer - 0.003 && y < 0.276 ? 0.62 + 0.3 * Math.min(1, y / 0.276) : 1;
  });
  // Grey mop water two thirds up.
  b.cyl('paint', 0x4a4a40, 0.1325, 0.1325, 0.002, { at: [0, 0.18, 0] }, 20);
  // Lugs under the rim, the bail's ends, the bail laid back over the rim, and its plastic grip.
  const bail: V3[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI;
    bail.push([Math.cos(a) * 0.163, Math.sin(a) * 0.1, 0]);
  }
  for (const s of [-1, 1]) {
    b.bevelBox('plastic', 0xb08c20, [0.014, 0.034, 0.03], { axis: 'x', r: 0.006, seg: 2 }, { at: [s * 0.152, 0.252, 0] });
    b.cyl('plastic', 0x80868e, 0.0055, 0.0055, 0.006, { at: [s * 0.161, 0.255, 0], rot: [0, 0, HALF_PI] }, 8);
  }
  b.group({ at: [0, 0.255, 0], rot: [-1.05, 0, 0] }, () => {
    b.tube('plastic', 0x9aa0a8, bail, 0.0032, undefined, 5, 16);
    b.cyl('plastic', 0x2c3036, 0.0085, 0.0085, 0.085, { at: [0, 0.1, 0], rot: [0, 0, HALF_PI] }, 8);
  });
}

/** Which of the crate's 5 x 4 cells hold a bottle (row major from -x, -z). */
const CRATE_BOTTLES = [0, 1, 2, 4, 6, 7, 9, 13, 18];

export interface BeerCrateOpts {
  w: number;
  d: number;
  h: number;
  color: number;
  /** Cells (row major over 5 along x by 4 along z) that hold a bottle. */
  bottles: readonly number[];
  /** Bottles drawn as plain glass cylinders with no neck or cap (a crate under another one). */
  plainBottles?: boolean;
  /** P7-245: divider height as a fraction of the crate's (default 0.6); 0 leaves them out. */
  dividers?: number;
}

/**
 * P7-240: a moulded plastic beer crate, origin on the floor: four walls built as frames (a foot band, a middle rail and
 * a top band, joined by posts, so there are two rows of open windows), handle slots in the end walls' top bands, corner
 * ribs, an outer rim lip, a 5 x 4 grid of dividers, and bottles in the listed cells with their caps level with the rim.
 * About 590 triangles for the crate plus about 100 per bottle (12 per plain bottle), on plastic and glass only.
 */
export function beerCrate(b: PartBuilder, o: BeerCrateOpts): void {
  const { w: W, d: D, h: H, color } = o;
  const dark = new THREE.Color(color).multiplyScalar(0.82).getHex();
  const t = 0.012;
  const foot = 0.045, top = 0.05, rail = 0.02;
  const y0 = foot, y1 = H - top;
  const ym = (y0 + y1) / 2;
  b.box('plastic', dark, [W - 2 * t, 0.012, D - 2 * t], { at: [0, 0.006, 0] });
  // A wall frame of length L, its middle at `at`, `rotY` 0 runs along x.
  const wall = (L: number, at: V3, rotY: number, posts: number, slot: boolean): void => {
    b.group({ at, rot: [0, rotY, 0] }, () => {
      b.box('plastic', color, [L, foot, t], { at: [0, foot / 2, 0] });
      b.box('plastic', color, [L, rail, t], { at: [0, ym, 0] });
      if (slot) {
        // The handle slot: two side pieces and the grip bar over a 3.2 cm hole.
        const sw = 0.12;
        const side = (L - sw) / 2;
        for (const s of [-1, 1]) b.box('plastic', color, [side, top, t], { at: [s * (sw / 2 + side / 2), H - top / 2, 0] });
        b.box('plastic', color, [sw, top - 0.032, t * 1.3], { at: [0, H - (top - 0.032) / 2, 0] });
      } else b.box('plastic', color, [L, top, t], { at: [0, H - top / 2, 0] });
      for (let i = 1; i <= posts; i++) b.box('plastic', color, [0.018, y1 - y0, t], { at: [-L / 2 + (L * i) / (posts + 1), (y0 + y1) / 2, 0] });
      // The rim lip, proud of the outside face.
      b.box('plastic', dark, [L, 0.012, t + 0.008], { at: [0, H - 0.006, 0.004] });
    });
  };
  wall(W, [0, 0, D / 2 - t / 2], 0, 3, false);
  wall(W, [0, 0, -D / 2 + t / 2], Math.PI, 3, false);
  wall(D - 2 * t, [W / 2 - t / 2, 0, 0], HALF_PI, 2, true);
  wall(D - 2 * t, [-W / 2 + t / 2, 0, 0], -HALF_PI, 2, true);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.bevelBox('plastic', color, [0.028, H, 0.028], { axis: 'y', r: 0.008 }, { at: [sx * (W / 2 - 0.01), H / 2, sz * (D / 2 - 0.01)] });
  // Dividers: 4 across x, 3 across z, 60% of the height.
  const dh = H * (o.dividers ?? 0.6);
  if (dh > 0) for (let i = 1; i < 5; i++) b.box('plastic', dark, [0.006, dh, D - 2 * t], { at: [-W / 2 + (W * i) / 5, dh / 2 + 0.012, 0] });
  if (dh > 0) for (let j = 1; j < 4; j++) b.box('plastic', dark, [W - 2 * t, dh, 0.006], { at: [0, dh / 2 + 0.012, -D / 2 + (D * j) / 4] });
  // Bottles.
  const cw = (W - 2 * t) / 5, cd = (D - 2 * t) / 4;
  const br = Math.min(cw, cd) / 2 - 0.006;
  for (const c of o.bottles) {
    const x = -W / 2 + t + cw * ((c % 5) + 0.5);
    const z = -D / 2 + t + cd * (Math.floor(c / 5) + 0.5);
    if (o.plainBottles) {
      b.add('glass', 0x4a2a12, new THREE.CylinderGeometry(br, br, H - 0.03, 6, 1, true), { at: [x, 0.012 + (H - 0.03) / 2, z] });
      continue;
    }
    const top2 = H - 0.003;
    b.lathe('glass', 0x4a2a12, [[br, 0.012], [br, H * 0.55], [br * 0.7, H * 0.74], [0.0125, H * 0.86], [0.0125, top2 - 0.008], [0.0142, top2 - 0.006]], { at: [x, 0, z] }, 7);
    b.lathe('plastic', 0xc9a650, [[0.0152, top2 - 0.008], [0.0152, top2 - 0.001], [0, top2]], { at: [x, 0, z] }, 7);
  }
}

export const CONTAINER_PREFABS: PrefabDef[] = [
  def({
    id: 'crate_wood',
    label: 'wooden crate',
    family: 'container',
    size: [0.5, 0.315, 0.35],
    usedBy: ['back_alley', 'harbor', 'fish_market', 'shotengai'],
    surface: 'wood',
    build(b) {
      const W = 0.5, D = 0.35, H = 0.3;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('wood', 0xe6d6bc, [0.04, H, 0.04], { at: [sx * (W / 2 - 0.02), H / 2, sz * (D / 2 - 0.02)] });
      for (let i = 0; i < 4; i++) {
        const y = 0.05 + i * 0.075;
        const tone = i % 2 ? 0xf2e6d0 : 0xd8c6a8;
        for (const sz of [-1, 1]) b.box('wood', tone, [W, 0.06, 0.012], { at: [0, y + 0.01, sz * (D / 2 - 0.006)] });
        for (const sx of [-1, 1]) b.box('wood', tone, [0.012, 0.06, D - 0.08], { at: [sx * (W / 2 - 0.006), y + 0.01, 0] });
      }
      b.box('wood', 0xcdbb9c, [W - 0.08, 0.014, D - 0.08], { at: [0, 0.007, 0] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.15, 0], half: [0.25, 0.15, 0.175] }],
  }),
  def({
    // P7-241 (P7-234 audit row 1): a moulded beer crate: framed walls with two rows of windows, handle slots in the ends,
    // corner ribs, a rim lip, a 5 x 4 divider grid, nine bottles standing in their cells with the caps level with the rim
    // (a crate stacks on a crate, and a rat on top stands on the caps).
    id: 'crate_beer',
    label: 'beer crate with bottles',
    family: 'container',
    size: [0.408, 0.25, 0.308],
    usedBy: ['back_alley', 'gadoshita'],
    surface: 'tile',
    build(b) {
      beerCrate(b, { w: 0.4, d: 0.3, h: 0.25, color: 0xb23a24, bottles: CRATE_BOTTLES });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.125, 0], half: [0.2, 0.125, 0.15] }],
  }),
  def({
    // P7-302: the side print is the label atlas's kraft (soft mottle, a printed handling box, a damp tide mark) on a plain
    // board shell (paint: the plain kraft inside and the cut edges, and it casts the shadow the print does not). Four
    // flaps hinged on the walls' top edges (two open out, one leans in, one fallen in), cut tape on the ends, a sticker.
    id: 'cardboard_box',
    label: 'cardboard box, flaps open',
    family: 'container',
    size: [0.452, 0.473, 0.494],
    usedBy: ['back_alley', 'shotengai', 'konbini', 'ramen_kitchen', 'koban'],
    surface: 'cardboard',
    build(b) {
      buildCardboardBox(b);
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.15, 0], half: [0.225, 0.15, 0.175] }],
  }),
  def({
    id: 'cardboard_flat',
    label: 'flattened cardboard, three sheets',
    family: 'container',
    size: [0.67, 0.032, 0.63],
    usedBy: ['back_alley', 'shotengai', 'konbini'],
    surface: 'cardboard',
    shadow: false,
    build(b) {
      for (let i = 0; i < 3; i++) {
        const tone = [0xffffff, 0xe6d8c0, 0xf4e8d2][i] ?? 0xffffff;
        b.box('cardboard', tone, [0.6 - i * 0.04, 0.006, 0.45 - i * 0.03], { at: [i * 0.012, 0.003 + i * 0.0065, i * 0.01], rot: [0, i * 0.35, i === 2 ? 0.05 : 0] });
      }
    },
  }),
  def({
    // P7-302: moulded foam with soft edges: rounded walls and corner posts, a thicker rim band, a raised rib round the
    // middle, hand holds in the ends, the lid slid off one side (its own raised panel on top), crushed ice inside. The
    // `styrofoam` surface keeps its map's stains faint (`soften`). Same colliders.
    id: 'styro_crate',
    label: 'styrofoam fish crate, lid ajar',
    family: 'container',
    size: [0.77, 0.3, 0.44],
    usedBy: ['fish_market'],
    surface: 'cardboard',
    build(b) {
      buildStyroCrate(b);
    },
    colliders: () => {
      const W = 0.55, D = 0.4, H = 0.27, T = 0.03;
      return [
        { shape: 'box', pos: [0, T / 2, 0], half: [W / 2, T / 2, D / 2] },
        { shape: 'box', pos: [0, H / 2, D / 2 - T / 2], half: [W / 2, H / 2, T / 2] },
        { shape: 'box', pos: [0, H / 2, -D / 2 + T / 2], half: [W / 2, H / 2, T / 2] },
        { shape: 'box', pos: [W / 2 - T / 2, H / 2, 0], half: [T / 2, H / 2, D / 2 - T] },
        { shape: 'box', pos: [-W / 2 + T / 2, H / 2, 0], half: [T / 2, H / 2, D / 2 - T] },
        { shape: 'box', pos: [0.2, H + T / 2, 0.01], half: [W / 2, T / 2, D / 2], rot: [0, 0.08, 0] },
      ];
    },
  }),
  def({
    // P7-302: a moulded mop bucket: a foot ring, two ribs, a rolled rim lip, the inside wall down to grey water, two lugs
    // under the rim holding a wire bail laid back with its grip. Same collider.
    id: 'bucket',
    label: 'mop bucket',
    family: 'container',
    size: [0.326, 0.314, 0.32],
    usedBy: ['ramen_kitchen', 'sento', 'back_alley'],
    surface: 'tile',
    build(b) {
      buildBucket(b);
    },
    colliders: () => [{ shape: 'convex', points: pointsOf(new THREE.CylinderGeometry(0.15, 0.12, 0.28, 14), { at: [0, 0.14, 0] }) }],
  }),
  def({
    // P7-240 (audit row 3): four soft bulges, two folds, a twisted neck and a knot with two ears; satin, not a mirror.
    // The collider is the old hull (`bagGeometry`), so hide spots and routes round the bags are unchanged.
    id: 'trash_bag',
    label: 'tied trash bag',
    family: 'container',
    size: [0.53, 0.5, 0.52],
    usedBy: ['back_alley', 'shotengai', 'konbini', 'gadoshita'],
    surface: 'cloth',
    build(b) {
      b.add('bag', 0x4a505e, bagBody());
      // The neck: a twisted, tapering tube up from the gathered top, the knot, and the two tie ears.
      b.tube('bag', 0x3c414c, [[0, 0.385, 0], [0.004, 0.41, 0.002], [-0.002, 0.43, -0.003], [0.003, 0.445, 0.001]], 0.014, undefined, 6, 6);
      b.add('bag', 0x363b46, new THREE.IcosahedronGeometry(0.02, 0), { at: [0.002, 0.452, 0], scale: [1.1, 0.8, 1] });
      b.cyl('bag', 0x3a3f4a, 0.002, 0.012, 0.055, { at: [0.024, 0.47, 0.01], rot: [0.3, 0, -0.9], scale: [1, 1, 0.35] }, 5);
      b.cyl('bag', 0x3a3f4a, 0.002, 0.012, 0.05, { at: [-0.022, 0.468, -0.012], rot: [-0.4, 0, 1.0], scale: [1, 1, 0.35] }, 5);
    },
    colliders: () => [{ shape: 'convex', points: pointsOf(bagGeometry()) }],
  }),
  def({
    // P7-240 (audit row 2): a moulded bin: a lathe body with three ribs and a foot, a dent low on one side, two side
    // handles on bosses, a rimmed lid with a grip. Same collider as before.
    id: 'trash_bin',
    label: 'lidded trash bin',
    family: 'container',
    size: [0.526, 0.678, 0.496],
    usedBy: ['back_alley', 'shotengai', 'gadoshita'],
    surface: 'tile',
    build(b) {
      buildTrashBin(b);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.32, 0], halfHeight: 0.32, radius: 0.235 }],
  }),
  def({
    id: 'pallet',
    label: 'wooden pallet',
    family: 'container',
    size: [1.2, 0.16, 1.0],
    usedBy: ['fish_market', 'harbor', 'back_alley'],
    surface: 'wood',
    shadow: true,
    build(b) {
      for (let i = 0; i < 7; i++) b.box('wood', i % 2 ? 0xf0e4cc : 0xd9c8aa, [0.1, 0.02, 1.0], { at: [-0.55 + i * 0.183, 0.15, 0] });
      for (const z of [-0.455, 0, 0.455]) b.box('wood', 0xcdbb9c, [1.2, 0.125, 0.09], { at: [0, 0.0875, z] });
      for (const x of [-0.55, 0, 0.55]) b.box('wood', 0xe0d0b4, [0.09, 0.015, 1.0], { at: [x, 0.0075, 0] });
    },
    colliders: () => [
      { shape: 'box', pos: [0, 0.15, 0], half: [0.6, 0.01, 0.5] },
      ...[-0.455, 0, 0.455].map((z) => ({ shape: 'box' as const, pos: [0, 0.0875, z] as V3, half: [0.6, 0.0625, 0.045] as V3 })),
      ...[-0.55, 0, 0.55].map((x) => ({ shape: 'box' as const, pos: [x, 0.0075, 0] as V3, half: [0.045, 0.0075, 0.5] as V3 })),
    ],
  }),
  def({
    id: 'drum_steel',
    label: 'steel drum',
    family: 'container',
    size: [0.6, 0.91, 0.6],
    usedBy: ['harbor', 'fish_market', 'kujo_facility', 'back_alley'],
    surface: 'metal',
    build(b) {
      b.cyl('rust', 0x8fa4b8, 0.29, 0.29, 0.86, { at: [0, 0.43, 0] }, 20);
      for (const y of [0.2, 0.43, 0.66]) b.cyl('rust', 0xb8b0a4, 0.3, 0.3, 0.03, { at: [0, y, 0] }, 20);
      b.cyl('steel', 0x9aa0a8, 0.3, 0.3, 0.03, { at: [0, 0.885, 0] }, 20);
      b.cyl('steel', 0x80868e, 0.27, 0.27, 0.004, { at: [0, 0.9, 0] }, 20);
      b.cyl('steel', 0xaaaeb5, 0.032, 0.032, 0.014, { at: [0.1, 0.907, 0.08] }, 10);
      b.cyl('steel', 0xaaaeb5, 0.02, 0.02, 0.012, { at: [-0.12, 0.906, -0.06] }, 10);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.45, 0], halfHeight: 0.45, radius: 0.3 }],
  }),
  def({
    id: 'brick',
    label: 'brick',
    family: 'masonry',
    size: [0.21, 0.065, 0.1],
    usedBy: ['back_alley', 'shotengai', 'storm_drains'],
    surface: 'concrete',
    shadow: false,
    // P7-245 (P7-234 audit row 13): a chamfered brick on the fired clay surface (grain, specks, pits), 44 triangles.
    build(b) {
      b.chamferBox('clay', BRICK_TINTS[0], [0.21, 0.065, 0.1], 0.006, { at: [0, 0.0325, 0] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.0325, 0], half: [0.105, 0.0325, 0.05] }],
  }),
  def({
    id: 'brick_stack',
    label: 'stack of bricks',
    family: 'masonry',
    size: [0.5, 0.2, 0.22],
    usedBy: ['back_alley', 'storm_drains'],
    surface: 'concrete',
    // P7-245: twelve chamfered clay bricks, each a little different in tint, length and depth (the colliders keep the
    // nominal 21 x 6.5 x 10 cm), 528 triangles.
    build(b) {
      brickStackBoxes().forEach((k, i) => {
        const j = hashNoise(i, 7, 3, 11) * 0.5;
        const tint = BRICK_TINTS[(i * 5 + 1) % BRICK_TINTS.length] ?? BRICK_TINTS[0];
        b.chamferBox('clay', tint, [0.21 + j * 0.006, 0.065, 0.1 - Math.abs(j) * 0.004], 0.005 + Math.abs(j) * 0.004, { at: k.at, rot: [0, k.yaw, 0] });
      });
    },
    colliders: () => brickStackBoxes().map((k) => ({ shape: 'box' as const, pos: k.at, half: [0.105, 0.0325, 0.05] as V3, rot: [0, k.yaw, 0] as V3 })),
  }),
];

/** Fired clay brick tints on the `clay` surface (its map is dark, about 0.42, so the vertex colour carries the red). */
const BRICK_TINTS = [0xffa080, 0xf49474, 0xffb090, 0xec8a6a, 0xffa888] as const;

function brickStackBoxes(): Array<{ at: V3; yaw: number }> {
  const out: Array<{ at: V3; yaw: number }> = [];
  for (let layer = 0; layer < 3; layer++) {
    const shift = layer % 2 ? 0.1 : 0;
    for (let row = 0; row < 2; row++) for (let col = 0; col < 2; col++) {
      out.push({ at: [-0.11 + col * 0.215 + shift * 0.5 - (layer === 2 ? 0.02 : 0), 0.0325 + layer * 0.067, -0.055 + row * 0.105], yaw: (layer * 0.05 - 0.03) * (row ? 1 : -1) });
    }
  }
  return out;
}
