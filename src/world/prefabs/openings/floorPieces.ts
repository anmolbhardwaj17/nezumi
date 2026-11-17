// P7-309 floor cutter, shared since P7-325 (shotengai halves and the ramen kitchen floor).
/** An axis aligned floor rectangle (x0..x1, z0..z1). */
export interface FloorRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/**
 * P7-309: a floor rectangle cut into plain rectangles round a small `pad` m square about each drain (the only pieces with
 * a hole). One slab with the hole in it triangulates into long slivers from the hole to the far corners, and the bake's
 * vertex light spread along them in hard edged wedges. The pieces tile the rectangle exactly (no gaps, no overlaps).
 * Drains are cut in x order; a drain whose square would cross another's is not expected (the arcade has one per half).
 */
export function floorPieces(x0: number, x1: number, z0: number, z1: number, drains: ReadonlyArray<{ x: number; z: number }>, pad: number): FloorRect[] {
  const out: FloorRect[] = [];
  let x = x0;
  for (const d of [...drains].sort((a, b) => a.x - b.x)) {
    const a = Math.max(x, d.x - pad);
    const b = Math.min(x1, d.x + pad);
    const c = Math.max(z0, d.z - pad);
    const e = Math.min(z1, d.z + pad);
    if (a > x) out.push({ x0: x, x1: a, z0, z1 });
    if (c > z0) out.push({ x0: a, x1: b, z0, z1: c });
    out.push({ x0: a, x1: b, z0: c, z1: e });
    if (e < z1) out.push({ x0: a, x1: b, z0: e, z1 });
    x = b;
  }
  if (x < x1) out.push({ x0: x, x1, z0, z1 });
  return out;
}
