import * as THREE from 'three';
import { hashNoise, type PartBuilder, type Xf } from '../parts';
import { fitUV, LABEL_ATLAS, labelDisc, labelWrap, type LabelRect } from '../labelAtlas';

/**
 * P7-241: drink cans on the shared label atlas. `buildCan` is the full can (about 360 triangles), `buildLowCan` a cheap
 * one for set dressing seen from a metre off (about 40), `crushedWrap` the printed body of a stepped on can.
 */

const R = 0.0325;

export function buildCan(b: PartBuilder, rect: LabelRect, xf?: Xf): void {
  b.group(xf ?? {}, () => {
    // Foot: from the dome in the middle out and up to the body (a profile running out from the axis faces down).
    b.lathe('metal', 0xd8d8d8, [[0, 0.006], [0.024, 0], [0.0285, 0.003], [R, 0.012]], undefined, 14);
    labelWrap(b, rect, R, 0.012, 0.108, undefined, 16, 2);
    // The shadow core: labels cast no shadow (one draw a batch cell), so a plain tube 1 mm inside the print casts the body's.
    b.add('metal', 0x808080, new THREE.CylinderGeometry(R - 0.001, R - 0.001, 0.098, 10, 1, true), { at: [0, 0.06, 0] });
    // Necked shoulder, the rolled rim (out, over, down inside) and the lid's well.
    b.lathe('metal', 0xd0d0d0, [[R, 0.108], [0.0298, 0.119], [0.0288, 0.1225], [0.0294, 0.1245], [0.0288, 0.1262], [0.0272, 0.1255], [0.0266, 0.1228]], undefined, 16);
    labelDisc(b, LABEL_ATLAS.canTop, 0.0266, 0.1228, undefined, 14, 0xe8e8e8);
    // Pull tab: a flat rounded tongue with a finger hole, lying on the lid from the rivet toward the rim.
    const tab = new THREE.Shape();
    const w = 0.0055, l0 = -0.004, l1 = 0.015, c = 0.003;
    tab.moveTo(-w, l0 + c);
    tab.quadraticCurveTo(-w, l0, -w + c, l0);
    tab.lineTo(w - c, l0);
    tab.quadraticCurveTo(w, l0, w, l0 + c);
    tab.lineTo(w, l1 - c);
    tab.quadraticCurveTo(w, l1, w - c, l1);
    tab.lineTo(-w + c, l1);
    tab.quadraticCurveTo(-w, l1, -w, l1 - c);
    tab.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-0.003, 0.006);
    hole.lineTo(0.003, 0.006);
    hole.lineTo(0.003, 0.0125);
    hole.lineTo(-0.003, 0.0125);
    hole.closePath();
    tab.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(tab, { depth: 0.0007, bevelEnabled: false, curveSegments: 2 });
    g.rotateX(-Math.PI / 2);
    b.add('metal', 0xe4e4e4, g, { at: [0, 0.1229, 0.0] });
  });
}

/** A cheap standing can: the printed wrap, the lid disc and a flat foot. Seen from a metre off (set dressing). */
export function buildLowCan(b: PartBuilder, rect: LabelRect, xf?: Xf): void {
  b.group(xf ?? {}, () => {
    labelWrap(b, rect, R, 0.004, 0.116, undefined, 10, 2);
    b.lathe('metal', 0xd0d0d0, [[R, 0.116], [0.028, 0.122]], undefined, 10);
    labelDisc(b, LABEL_ATLAS.canTop, 0.028, 0.122, undefined, 10, 0xe8e8e8);
    b.lathe('metal', 0xc8c8c8, [[0.026, 0], [R, 0.004]], undefined, 10);
  });
}

/**
 * The printed body of a crushed can, lying along x and centred on its middle: a 10 cm cylinder squashed to 62% of its
 * height, pinched into a fold in the middle, its skin rippled. The wrap shows the rect once round.
 */
export function crushedWrap(rect: LabelRect): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.03, 0.03, 0.1, 12, 6, true);
  fitUV(g, rect);
  g.rotateZ(Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const pinch = 1 - 0.3 * Math.exp(-((x / 0.018) ** 2));
    const n = 1 + hashNoise(Math.round(x * 300), Math.round(y * 300), Math.round(z * 300), 5) * 0.08;
    y *= 0.62 * pinch * n;
    z *= 1.3 * (1 - 0.12 * Math.exp(-((x / 0.02) ** 2))) * n;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}
