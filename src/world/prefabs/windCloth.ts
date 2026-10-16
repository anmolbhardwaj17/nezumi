import { PartBuilder } from './parts';
import type { PropMatId } from './propMats';
import type { WindGeometry, WindTag } from '../../render/wind';

type V3 = [number, number, number];

/** A piece placed like a prop: its origin at `at`, turned `yaw` about y. */
export interface WindPlace {
  at: V3;
  yaw?: number;
}

const turn = (v: V3, yaw: number): V3 => [v[0] * Math.cos(yaw) + v[2] * Math.sin(yaw), v[1], -v[0] * Math.sin(yaw) + v[2] * Math.cos(yaw)];

/**
 * P2B-027: builds one swaying piece with a `PartBuilder` (in its own coordinates, like a prefab) and adds it to a region's
 * wind geometry with its hinge (`tag`, in the piece's coordinates) placed the same way. Only parts of surface `mat` are
 * kept (a wind mesh has one material); the rest are dropped.
 */
export function addWindPiece(wg: WindGeometry, id: string, kind: string, place: WindPlace, tag: WindTag, build: (b: PartBuilder) => void, mat: PropMatId = 'cloth'): void {
  const yaw = place.yaw ?? 0;
  const b = new PartBuilder();
  b.group({ at: place.at, rot: [0, yaw, 0] }, () => build(b));
  const geos = b.build();
  const at = (v: V3): V3 => {
    const r = turn(v, yaw);
    return [r[0] + place.at[0], r[1] + place.at[1], r[2] + place.at[2]];
  };
  for (const [m, g] of geos) {
    if (m !== mat) {
      g.dispose();
      continue;
    }
    wg.add(id, kind, g, { ...tag, pivot: at(tag.pivot), axis: turn(tag.axis, yaw), ...(tag.down ? { down: turn(tag.down, yaw) } : {}) });
  }
}
