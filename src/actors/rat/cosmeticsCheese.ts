import * as THREE from 'three';
import type { Cosmetic } from './ratModel';
import { add, finish, HARU_SOCKET_AT, haruBody, mix, once, rgb, sheet, wear, type Rgb, type V3 } from './cosmeticsCh2';

/**
 * The hidden cheese prizes (P6-006): a wedge of cheese worn as a hat, one geometry in four rinds, one a chapter
 * (cheeseSet.ts). The apex points over Haru's brow and the rind faces the camera behind him. Cut for Haru like the other
 * shop pieces: built on his body field, one mesh with vertex colours (one draw call). The walls run down until they meet
 * the fur, so a flat wedge shows no gap over the round skull; clearance is unit tested in cosmeticsCh2.test.ts.
 */

/** Rind colours by prize (Chapters 1 to 4). */
export const RIND_COLORS = { rind: 0xa96a2a, red: 0xb3261e, smoked: 0x3b2a20, blue: 0x2c6f7a } as const;

/** Sizes (m, hat frame: y up, z ahead): the apex ahead of the arc's middle, the arc's radius and half angle, the height. */
export const RIND_HAT = {
  apex: 0.0115,
  radius: 0.0165,
  half: 0.5,
  h: 0.0082,
  /** Seat in the head socket frame: ahead of the crown top, as the fedora; `sink`: how far the base goes under the skull's top. */
  seat: { z: 0.0078, pitch: 0.13, roll: -0.08, gap: 0.0004, sink: 0.0016 },
  paste: 0xf0c24a,
  pasteDeep: 0xd9a436,
  hole: 0x9a6a1e,
  /** Holes on the top face: x, z (hat frame) and radius. */
  holes: [[-0.0016, 0.0022, 0.0012], [0.0021, -0.0012, 0.0015], [-0.0024, -0.0027, 0.0009], [0.0006, 0.0058, 0.0008]],
} as const;

const SIDES = 3;
const ARC = 14;

/** The wedge's outline in plan, apex first, round the arc: `SIDES` steps down each cut, `ARC` round the rind. */
function arcPoint(u: number): [number, number] {
  const { apex, radius, half } = RIND_HAT;
  const a = half * (2 * u - 1);
  return [Math.sin(a) * radius, apex - Math.cos(a) * radius];
}

/** Plan point on a cut face: `side` -1 or 1, `u` 0 at the apex, 1 at the arc's end. */
function cutPoint(side: number, u: number): [number, number] {
  const end = arcPoint(side > 0 ? 1 : 0);
  return [end[0] * u, RIND_HAT.apex + (end[1] - RIND_HAT.apex) * u];
}

function rindHatGeometry(rindHex: number): THREE.BufferGeometry {
  const { seat, h, holes } = RIND_HAT;
  const f = haruBody();
  const head = HARU_SOCKET_AT.head;
  const tilt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(seat.pitch, 0, seat.roll, 'XYZ'));
  const up = new THREE.Vector3(0, 1, 0).applyMatrix4(tilt);
  const upV: V3 = [up.x, up.y, up.z];
  const base: V3 = [head[0], head[1], head[2] + seat.z];
  const tilted = (x: number, y: number, z: number): V3 => {
    const v = new THREE.Vector3(x, y, z).applyMatrix4(tilt);
    return add(base, [v.x, v.y, v.z]);
  };
  const clear = (p: V3): number => f(p[0], p[1], p[2]);

  // How high the base must stand to clear the skull, then sunk a little so the walls are short and the hat sits on the head.
  const plan: Array<[number, number]> = [];
  for (let i = 0; i <= ARC; i++) plan.push(arcPoint(i / ARC));
  for (const side of [-1, 1]) for (let i = 0; i <= SIDES; i++) plan.push(cutPoint(side, i / SIDES));
  plan.push([0, 0]);
  let lift = 0.012;
  while (lift > -0.01 && plan.every(([x, z]) => clear(add(tilted(x, 0, z), upV, lift - 0.0001)) >= seat.gap)) lift -= 0.0001;
  lift -= seat.sink;

  const at = (x: number, y: number, z: number): V3 => add(tilted(x, y, z), upV, lift);
  /** The wall's foot under a top edge point: straight down the hat's axis to `seat.gap` off the fur. */
  const foot = (x: number, z: number): V3 => {
    let y = h;
    while (y > -0.012 && clear(at(x, y - 0.0001, z)) >= seat.gap) y -= 0.0001;
    return at(x, y, z);
  };

  const paste = rgb(RIND_HAT.paste);
  const deep = rgb(RIND_HAT.pasteDeep);
  const hole = rgb(RIND_HAT.hole);
  const rind = rgb(rindHex);
  const pieces: THREE.BufferGeometry[] = [];

  const wall = (cols: number, edge: (u: number) => [number, number], c: (v: number) => Rgb): void => {
    pieces.push(
      sheet(3, cols, (i, j) => {
        const u = j / (cols - 1);
        const [x, z] = edge(u);
        const top = at(x, h, z);
        const low = foot(x, z);
        const v = i / 2;
        return { p: [top[0] + (low[0] - top[0]) * v, top[1] + (low[1] - top[1]) * v, top[2] + (low[2] - top[2]) * v], c: c(v) };
      }),
    );
  };
  // The rind round the back, the two cut faces (the left one wound the other way, so both face out).
  wall(ARC + 1, (u) => arcPoint(1 - u), (v) => mix(rind, rgb(0x000000), 0.18 * v));
  wall(SIDES * 3 + 1, (u) => cutPoint(1, u), (v) => mix(paste, deep, v));
  wall(SIDES * 3 + 1, (u) => cutPoint(-1, 1 - u), (v) => mix(paste, deep, v));

  // The top: rows from the apex to the arc, the last ones in the rind.
  const ROWS = 9;
  pieces.push(
    sheet(ROWS, ARC + 1, (i, j) => {
      const r = i / (ROWS - 1);
      const [ax, az] = arcPoint(1 - j / ARC);
      const x = ax * r;
      const z = RIND_HAT.apex + (az - RIND_HAT.apex) * r;
      return { p: at(x, h, z), c: r > 0.9 ? rind : paste };
    }),
  );
  // The holes: flat dark discs a hair over the top face.
  for (const [hx, hz, hr] of holes) {
    pieces.push(
      sheet(2, 9, (i, j) => {
        const a = -(j / 9) * Math.PI * 2;
        const rr = i * hr;
        return { p: at(hx + Math.sin(a) * rr, h + 0.00012, hz + Math.cos(a) * rr * 0.8), c: hole };
      }, true),
    );
  }
  return finish(pieces, head);
}

/** A rind hat for the `head` socket (P6-006): `rindHex` is the wax or rind colour of its chapter. */
export function makeRindHat(rindHex: number): Cosmetic {
  const geo = once(`rindHat:${rindHex}`, () => rindHatGeometry(rindHex));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide });
  return wear('rindHat', geo, mat);
}
