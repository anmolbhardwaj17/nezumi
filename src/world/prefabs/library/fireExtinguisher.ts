import * as THREE from 'three';
import type { PartBuilder, V3 } from '../parts';
import type { PropMatId } from '../propMats';
import { fitUV, LABEL_ATLAS, labelDisc, labelQuad } from '../labelAtlas';
import { def, type PrefabDef } from './types';

/**
 * P7-288: the shared wall fire extinguisher (pachinko's back corridor, the Kujo lab, the koban hall; the harbor may place one
 * too). A Japanese 10 type powder extinguisher, about 0.47 m tall and 13 cm across: a lathed red body with a rounded base
 * and shoulder over a black foot cover, a chrome valve head with its carrying handle, the black squeeze lever and the
 * yellow safety pin ring, a pressure gauge on the head's front, the black hose curling down the right side to its nozzle
 * clipped low on the body, the printed front panel (label atlas), a wall bracket (a plate, two prongs under the neck, a
 * strap round the body) and a small red wall sign above it (a pictogram and an arrow, no letters).
 *
 * It adds its parts to a region's own PartBuilder (`fireExtinguisher(b, {at, yaw})`), so it costs no draw on a builder
 * that already has its surfaces: body `enamel`, chrome and bracket `metal`, black parts `plastic`, hose `rubber`, and the
 * prints `label` (the only surface most builders lack: one draw, no shadow pass). About 850 triangles with the sign.
 *
 * Local frame: the origin is the foot of the wall under the extinguisher, +z out of the wall, y up from the floor.
 */
export interface FireExtinguisherOpts {
  /** Height of the body's foot above the floor (0.45 hung on the wall, 0 standing on the floor). Default 0.45. */
  base?: number;
  /** The wall sign over it (default true); its centre height (default about 0.9 m over the foot, at least 1.2 m). */
  sign?: boolean;
  signY?: number;
  /** Surfaces, when a builder already uses others for the same look. */
  mats?: Partial<Record<'body' | 'chrome' | 'black' | 'hose' | 'bracket', PropMatId>>;
}

/** Body radius, the axis's distance from the wall, the body's height to the top of the shoulder. */
export const EXT_R = 0.066;
export const EXT_AXIS_Z = EXT_R + 0.022;
export const EXT_H = 0.5;

const RED = 0xc4241e;
const CHROME = 0xc4c8cc;
const BLACK = 0x1e1e20;
const STEEL = 0x60646a;

/** Adds the extinguisher (and its bracket and sign) to `b`, standing at `at` (the wall's foot) with the wall behind it at `yaw`. */
export function fireExtinguisher(b: PartBuilder, xf: { at: V3; yaw: number }, o: FireExtinguisherOpts = {}): void {
  const y0 = o.base ?? 0.45;
  const m = { body: 'enamel', chrome: 'metal', black: 'plastic', hose: 'rubber', bracket: 'metal', ...(o.mats ?? {}) } as const;
  const R = EXT_R;
  const Z = EXT_AXIS_Z;
  b.group({ at: xf.at, rot: [0, xf.yaw, 0] }, () => {
    // ---- The body: a rounded foot, straight sides, a soft shoulder up to the neck.
    const body: Array<[number, number]> = [
      [0, 0.012],
      [R - 0.012, 0.012],
      [R - 0.002, 0.02],
      [R, 0.034],
      [R, 0.33],
      [R - 0.005, 0.36],
      [R - 0.018, 0.385],
      [R - 0.036, 0.401],
      [0.024, 0.408],
    ];
    b.lathe(m.body, RED, body, { at: [0, y0, Z] }, 14);
    // The black foot cover (a moulded ring the body sits in).
    b.lathe(m.black, BLACK, [[0, 0], [R + 0.002, 0], [R + 0.003, 0.026], [R - 0.002, 0.03]], { at: [0, y0, Z] }, 14);
    // ---- The neck collar and the chrome valve head.
    b.cyl(m.chrome, CHROME, 0.026, 0.027, 0.024, { at: [0, y0 + 0.418, Z] }, 10);
    b.chamferBox(m.chrome, CHROME, [0.036, 0.036, 0.034], 0.005, { at: [0, y0 + 0.446, Z] });
    // The outlet spout on the right side, the hose's ferrule on it.
    b.cyl(m.chrome, CHROME, 0.0075, 0.0075, 0.022, { at: [0.026, y0 + 0.442, Z], rot: [0, 0, Math.PI / 2] }, 8);
    b.cyl(m.hose, BLACK, 0.0105, 0.0105, 0.016, { at: [0.042, y0 + 0.442, Z], rot: [0, 0, Math.PI / 2] }, 8);
    // The carrying handle (fixed, chrome) and the squeeze lever over it (black), both reaching left from the head.
    b.box(m.chrome, CHROME, [0.082, 0.007, 0.022], { at: [-0.043, y0 + 0.461, Z], rot: [0, 0, 0.05] });
    b.box(m.black, BLACK, [0.084, 0.009, 0.02], { at: [-0.04, y0 + 0.475, Z], rot: [0, 0, -0.18] });
    // The yellow safety pin ring through the head's front.
    b.torus(m.black, 0xe8c020, 0.0095, 0.0022, { at: [-0.014, y0 + 0.47, Z + 0.019] }, 3, 8);
    // ---- The pressure gauge on the head's front: a chrome cup, the dial (label atlas).
    b.cyl(m.chrome, CHROME, 0.0135, 0.0135, 0.009, { at: [0.004, y0 + 0.437, Z + 0.021], rot: [Math.PI / 2, 0, 0] }, 8);
    labelDisc(b, LABEL_ATLAS.extGauge, 0.0112, 0, { at: [0.004, y0 + 0.437, Z + 0.0258], rot: [Math.PI / 2, 0, 0] }, 10);
    // ---- The hose: off the spout, round the right side and down the body to the nozzle in its clip.
    const hx = R + 0.011;
    b.tube(
      m.hose,
      BLACK,
      [
        [0.05, y0 + 0.442, Z],
        [0.068, y0 + 0.43, Z + 0.004],
        [hx, y0 + 0.39, Z + 0.008],
        [hx + 0.002, y0 + 0.29, Z + 0.012],
        [hx, y0 + 0.17, Z + 0.016],
      ],
      0.0085,
      undefined,
      5,
      12,
    );
    // The nozzle (a black horn) and the clip that holds it to the body.
    b.cyl(m.black, BLACK, 0.0095, 0.0075, 0.07, { at: [hx, y0 + 0.135, Z + 0.016] }, 8);
    b.box(m.black, BLACK, [0.014, 0.014, 0.026], { at: [R + 0.004, y0 + 0.125, Z + 0.006] });
    // ---- The printed front panel: an arc of the body's skin 1.2 mm out (UVs from the atlas).
    const panel = new THREE.CylinderGeometry(R + 0.0012, R + 0.0012, 0.18, 10, 1, true, -1.0, 2.0);
    panel.translate(0, y0 + 0.165, Z);
    fitUV(panel, LABEL_ATLAS.extLabel);
    b.add('label', 0xffffff, panel);
    // ---- The bracket: a plate on the wall, two prongs under the neck's collar, a strap round the body to the plate.
    b.chamferBox(m.bracket, STEEL, [0.08, 0.16, 0.006], 0.002, { at: [0, y0 + 0.35, 0.003] });
    for (const sx of [-1, 1]) {
      b.box(m.bracket, STEEL, [0.006, 0.008, Z + 0.004], { at: [sx * 0.031, y0 + 0.41, (Z + 0.004) / 2] });
      // The strap's ends from the band back to the plate.
      b.box(m.bracket, STEEL, [0.004, 0.016, 0.038], { at: [sx * 0.051, y0 + 0.31, 0.025] });
    }
    const strap = new THREE.CylinderGeometry(R + 0.0025, R + 0.0025, 0.016, 12, 1, true, -2.3, 4.6);
    strap.translate(0, y0 + 0.31, Z);
    b.add(m.bracket, STEEL, strap);
    // ---- The wall sign over it: a red plate and its print 1 mm proud.
    if (o.sign ?? true) {
      const sy = o.signY ?? Math.max(1.2, y0 + 0.9);
      b.box(m.black, 0xb02420, [0.212, 0.094, 0.006], { at: [0, sy, 0.003] });
      labelQuad(b, LABEL_ATLAS.extSign, 0.204, 0.085, { at: [0, sy, 0.0071] });
    }
  });
}

/** The extinguisher as a library prefab (not in `PREFABS`: register it with a region's `PropKit` to `place` it). */
export const FIRE_EXTINGUISHER_DEF: PrefabDef = def({
  id: 'fire_extinguisher',
  label: 'Fire extinguisher on its wall bracket',
  family: 'utility',
  size: [0.18, 0.5, 0.16],
  usedBy: ['pachinko', 'kujo_facility', 'koban'],
  build: (b) => fireExtinguisher(b, { at: [0, 0, 0], yaw: 0 }, { base: 0, sign: false }),
  colliders: () => [{ shape: 'cylinder', pos: [0, 0.25, EXT_AXIS_Z], halfHeight: 0.25, radius: EXT_R }],
  surface: 'metal',
  modern: true,
});
