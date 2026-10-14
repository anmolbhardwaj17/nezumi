import * as THREE from 'three';
import type { ColliderDesc } from '../../physics/colliders';
import { installOccluderDither } from '../../render/occluderDither';
import { PropKit } from '../../world/prefabs/propKit';
import { def, type PrefabDef } from '../../world/prefabs/library/types';
import { COUNTER_H, M10_CANDLE, M10_CUP, M10_FLASK, M10_RADIO, M10_SALT, M10_SEAT, M10_STOOL, SHELF } from '../../world/regions/ramen_kitchen/layout';

/**
 * M10's kitchen props (P2-034): the two red round stools by counter B (the library `stool_round`, his and the empty one), the
 * sake set on the counter (a small white cup with a drop of sake in it, the flask behind it), the transistor radio on the
 * steel rack he turns round to, the candle stub on a saucer by the back door's clogs, and the morishio salt dish on the
 * spice shelf's low board. One kit object the script adds with `addObject`, plus its colliders (`m10Colliders`).
 */

const HALF_PI = Math.PI / 2;
/** Stool cushion top (the library stool draws it at 0.47 m; its own collider stands 3 cm proud, so the mission uses these). */
export const STOOL_TOP = 0.47;

const SAKE_SET = def({
  id: 'm10_sake_set',
  label: 'sake cup and flask',
  family: 'small',
  size: [0.12, 0.13, 0.16],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: false,
  build(b) {
    // The cup (ochoko): white glaze, a thin blue ring inside the rim, the sake a pale gold disc a few mm below it. Local
    // origin at the cup; the flask (tokkuri) stands behind it to the east.
    b.lathe('enamel', 0xe9e5dc, [[0, 0], [0.017, 0], [0.019, 0.004], [0.025, 0.026], [0.026, 0.03], [0.023, 0.03], [0.021, 0.026], [0.015, 0.006], [0, 0.006]], {}, 18);
    b.torus('paint', 0x2c4a7a, 0.0215, 0.0009, { at: [0, 0.0265, 0], rot: [HALF_PI, 0, 0] }, 4, 18);
    b.cyl('glass', 0xc8b878, 0.0205, 0.0205, 0.002, { at: [0, 0.022, 0] }, 16);
    const fx = M10_FLASK.x - M10_CUP.x;
    const fz = M10_FLASK.z - M10_CUP.z;
    b.lathe('enamel', 0xddd6c6, [[0, 0], [0.032, 0], [0.04, 0.02], [0.042, 0.055], [0.036, 0.085], [0.016, 0.105], [0.012, 0.118], [0.015, 0.128], [0.012, 0.13], [0, 0.13]], { at: [fx, 0, fz] }, 18);
    b.torus('paint', 0x2c4a7a, 0.041, 0.0016, { at: [fx, 0.06, fz], rot: [HALF_PI, 0, 0] }, 4, 20);
    b.torus('paint', 0x2c4a7a, 0.039, 0.0012, { at: [fx, 0.071, fz], rot: [HALF_PI, 0, 0] }, 4, 20);
  },
});

const RADIO = def({
  id: 'm10_radio',
  label: 'transistor radio',
  family: 'small',
  size: [0.2, 0.2, 0.08],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: true,
  build(b) {
    // Cream plastic case with a dark speaker grille and a warm lit dial on its face (+z), a chrome telescope aerial.
    b.box('plastic', 0xcdbf9e, [0.18, 0.11, 0.065], { at: [0, 0.055, 0] });
    b.box('plastic', 0xb8a986, [0.184, 0.012, 0.069], { at: [0, 0.006, 0] });
    b.box('paint', 0x2a2620, [0.085, 0.07, 0.004], { at: [-0.037, 0.055, 0.0335] });
    for (let i = 0; i < 6; i++) b.box('metal', 0x8a8a86, [0.078, 0.0025, 0.002], { at: [-0.037, 0.028 + i * 0.011, 0.0358] });
    b.box('glow', 0x8a5a2a, [0.06, 0.018, 0.002], { at: [0.045, 0.075, 0.0335] });
    b.box('paint', 0x6a1e18, [0.002, 0.016, 0.003], { at: [0.04, 0.075, 0.0352] });
    b.cyl('paint', 0x3a3630, 0.011, 0.011, 0.008, { at: [0.045, 0.035, 0.035], rot: [HALF_PI, 0, 0] }, 12);
    b.cyl('metal', 0xd0d4da, 0.0018, 0.0022, 0.19, { at: [0.07, 0.2, -0.015], rot: [0, 0, -0.35] }, 6);
  },
});

const CANDLE = def({
  id: 'm10_candle',
  label: 'candle stub on a saucer',
  family: 'small',
  size: [0.09, 0.045, 0.09],
  usedBy: ['ramen_kitchen'],
  surface: 'tile',
  shadow: false,
  build(b) {
    // A chipped white saucer; the stub (the part Haru takes) is the separate `m10_candle_stub`.
    b.lathe('enamel', 0xd8d2c4, [[0, 0], [0.032, 0], [0.04, 0.004], [0.045, 0.008], [0.043, 0.009], [0.036, 0.006], [0, 0.006]], {}, 20);
    b.sphere('wax', 0xece2cc, 0.007, { at: [0.016, 0.007, -0.01], scale: [1.6, 0.35, 1.2] }, 8);
  },
});

const CANDLE_STUB = def({
  id: 'm10_candle_stub',
  label: 'candle stub (unlit)',
  family: 'small',
  size: [0.032, 0.042, 0.032],
  usedBy: ['ramen_kitchen'],
  surface: 'tile',
  shadow: false,
  build(b) {
    b.cyl('wax', 0xeee4ce, 0.014, 0.016, 0.034, { at: [0, 0.017, 0] }, 14);
    b.cyl('wax', 0xe4d8c0, 0.0145, 0.012, 0.005, { at: [0, 0.036, 0] }, 14);
    for (let i = 0; i < 3; i++) b.sphere('wax', 0xf0e6d0, 0.0035, { at: [Math.cos(i * 2.3) * 0.0145, 0.026 - i * 0.007, Math.sin(i * 2.3) * 0.0145], scale: [1, 2.2, 1] }, 6);
    b.cyl('rubber', 0x1c1814, 0.0009, 0.0007, 0.008, { at: [0, 0.042, 0], rot: [0.25, 0, 0] }, 4);
  },
});

const SALT = def({
  id: 'm10_salt',
  label: 'morishio salt dish',
  family: 'small',
  size: [0.07, 0.04, 0.07],
  usedBy: ['ramen_kitchen'],
  surface: 'tile',
  shadow: false,
  build(b) {
    // A small square saucer with a cone of white salt (morishio, for luck by the door; this one lives on the spice shelf).
    b.box('enamel', 0x2a2e34, [0.062, 0.006, 0.062], { at: [0, 0.003, 0], rot: [0, 0.785, 0] });
    b.box('enamel', 0x32363c, [0.066, 0.004, 0.066], { at: [0, 0.008, 0], rot: [0, 0.785, 0] });
    b.cyl('clay', 0xf2f0ea, 0.002, 0.022, 0.032, { at: [0, 0.026, 0] }, 14);
    for (let i = 0; i < 5; i++) b.sphere('clay', 0xf4f2ec, 0.0022, { at: [Math.cos(i * 1.3) * 0.026, 0.0105, Math.sin(i * 1.3) * 0.026] }, 5);
  },
});

const LOCAL: PrefabDef[] = [SAKE_SET, RADIO, CANDLE, CANDLE_STUB, SALT];

/** Stools turned so a leg never stands where the rat runs up to the empty one (from the west) or under the cook's heels. */
export const STOOL_YAW = { cook: 0.3, empty: 1.2 } as const;

/**
 * Colliders of one round stool at (x, z) turned by `yaw` (as drawn): its cushion (top `STOOL_TOP`, cloth: a soft landing) and
 * its three legs (the library stool's leg at angle a from +x, turned by the yaw, stands at angle a - yaw).
 */
export function stoolColliders(x: number, z: number, yaw: number, tag: string): ColliderDesc[] {
  return [
    { shape: 'cylinder', pos: [x, STOOL_TOP - 0.035, z], halfHeight: 0.035, radius: 0.17, tag, surface: 'cloth' },
    ...[0, 1, 2].map((i): ColliderDesc => {
      const a = (i / 3) * Math.PI * 2 + 0.4 - yaw;
      return { shape: 'cylinder', pos: [x + Math.cos(a) * 0.14, 0.2, z + Math.sin(a) * 0.14], halfHeight: 0.2, radius: 0.012, tag, surface: 'metal' };
    }),
  ];
}

/** The candle stub's collider (gone once Haru has taken it; the 9 mm saucer needs none). */
export function candleCollider(tag: string): ColliderDesc[] {
  return [{ shape: 'cylinder', pos: [M10_CANDLE.x, 0.02, M10_CANDLE.z], halfHeight: 0.02, radius: 0.017, tag, surface: 'tile' }];
}

/** Every other M10 kitchen collider: both stools, the cup and the flask, the radio, the salt dish. */
export function m10Colliders(tag: string): ColliderDesc[] {
  return [
    ...stoolColliders(M10_SEAT.x, M10_SEAT.z, STOOL_YAW.cook, tag),
    ...stoolColliders(M10_STOOL.x, M10_STOOL.z, STOOL_YAW.empty, tag),
    { shape: 'cylinder', pos: [M10_CUP.x, COUNTER_H + 0.015, M10_CUP.z], halfHeight: 0.015, radius: 0.025, tag, surface: 'metal' },
    { shape: 'cylinder', pos: [M10_FLASK.x, COUNTER_H + 0.065, M10_FLASK.z], halfHeight: 0.065, radius: 0.04, tag, surface: 'metal' },
    { shape: 'box', pos: [M10_RADIO.x, M10_RADIO.y + 0.055, M10_RADIO.z], half: [0.09, 0.055, 0.033], yaw: RADIO_YAW, tag, surface: 'metal' },
    { shape: 'cylinder', pos: [M10_SALT.x, SHELF.lowTop + 0.016, M10_SALT.z], halfHeight: 0.016, radius: 0.022, tag, surface: 'wood' },
  ];
}

/** The radio faces the cook on his stool (its dial toward him). */
const RADIO_YAW = Math.atan2(M10_SEAT.x - M10_RADIO.x, M10_SEAT.z - M10_RADIO.z);

/** The kitchen set for M10: one group with everything, the candle stub separate so taking it hides it. */
export class M10KitchenKit {
  readonly object = new THREE.Group();
  private readonly kit = new PropKit().register(LOCAL);
  private readonly stub: THREE.Object3D;

  constructor() {
    this.object.name = 'm10_kitchen';
    const put = (id: string, x: number, y: number, z: number, yaw = 0): THREE.Object3D => {
      const o = this.kit.object(id);
      o.position.set(x, y, z);
      o.rotation.y = yaw;
      this.object.add(o);
      return o;
    };
    put('stool_round', M10_SEAT.x, 0, M10_SEAT.z, STOOL_YAW.cook);
    put('stool_round', M10_STOOL.x, 0, M10_STOOL.z, STOOL_YAW.empty);
    put('m10_sake_set', M10_CUP.x, COUNTER_H, M10_CUP.z);
    put('m10_radio', M10_RADIO.x, M10_RADIO.y, M10_RADIO.z, RADIO_YAW);
    put('m10_candle', M10_CANDLE.x, 0, M10_CANDLE.z, 0.6);
    this.stub = put('m10_candle_stub', M10_CANDLE.x, 0.006, M10_CANDLE.z);
    put('m10_salt', M10_SALT.x, SHELF.lowTop, M10_SALT.z, 0.3);
    this.object.updateMatrixWorld(true);
    installOccluderDither(this.object);
  }

  /** The candle stub is in Haru's keeping (it leaves the saucer). */
  setCandleTaken(taken: boolean): void {
    this.stub.visible = !taken;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.kit.dispose();
  }
}
