/**
 * Small quaternion helpers on flat arrays (x, y, z, w), so the clip math stays pure and fast (no three.js objects per
 * bone per frame). Euler order YXZ, the same as the gait adapter and `THREE.Euler(..., 'YXZ')`.
 */

export type QuatArray = Float64Array | number[];

/** Writes the quaternion of euler (x, y, z) in YXZ order into `out` at `o`. */
export function quatFromEuler(x: number, y: number, z: number, out: QuatArray, o = 0): void {
  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);
  out[o] = s1 * c2 * c3 + c1 * s2 * s3;
  out[o + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  out[o + 2] = c1 * c2 * s3 - s1 * s2 * c3;
  out[o + 3] = c1 * c2 * c3 + s1 * s2 * s3;
}

/** Spherical blend of quaternion a (at ao) toward b (at bo) by t, written to out at oo (may alias a). Shortest path. */
export function slerpInto(a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number, t: number, out: QuatArray, oo: number): void {
  const ax = a[ao] as number;
  const ay = a[ao + 1] as number;
  const az = a[ao + 2] as number;
  const aw = a[ao + 3] as number;
  let bx = b[bo] as number;
  let by = b[bo + 1] as number;
  let bz = b[bo + 2] as number;
  let bw = b[bo + 3] as number;
  if (t <= 0) {
    out[oo] = ax;
    out[oo + 1] = ay;
    out[oo + 2] = az;
    out[oo + 3] = aw;
    return;
  }
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (t >= 1) {
    out[oo] = bx;
    out[oo + 1] = by;
    out[oo + 2] = bz;
    out[oo + 3] = bw;
    return;
  }
  let ka: number;
  let kb: number;
  if (cos > 0.9995) {
    ka = 1 - t;
    kb = t;
  } else {
    const th = Math.acos(Math.min(1, cos));
    const s = Math.sin(th);
    ka = Math.sin((1 - t) * th) / s;
    kb = Math.sin(t * th) / s;
  }
  const x = ax * ka + bx * kb;
  const y = ay * ka + by * kb;
  const z = az * ka + bz * kb;
  const w = aw * ka + bw * kb;
  const n = Math.hypot(x, y, z, w) || 1;
  out[oo] = x / n;
  out[oo + 1] = y / n;
  out[oo + 2] = z / n;
  out[oo + 3] = w / n;
}

/** out = a * b (apply b first, then a), all at offsets; out may alias a or b. */
export function mulInto(a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number, out: QuatArray, oo: number): void {
  const ax = a[ao] as number;
  const ay = a[ao + 1] as number;
  const az = a[ao + 2] as number;
  const aw = a[ao + 3] as number;
  const bx = b[bo] as number;
  const by = b[bo + 1] as number;
  const bz = b[bo + 2] as number;
  const bw = b[bo + 3] as number;
  out[oo] = ax * bw + aw * bx + ay * bz - az * by;
  out[oo + 1] = ay * bw + aw * by + az * bx - ax * bz;
  out[oo + 2] = az * bw + aw * bz + ax * by - ay * bx;
  out[oo + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** Angle (rad) between two rotations. */
export function quatAngle(a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number): number {
  const d = Math.abs((a[ao] as number) * (b[bo] as number) + (a[ao + 1] as number) * (b[bo + 1] as number) + (a[ao + 2] as number) * (b[bo + 2] as number) + (a[ao + 3] as number) * (b[bo + 3] as number));
  return 2 * Math.acos(Math.min(1, d));
}

/** Rotates vector v by quaternion q (at qo); returns a new tuple. */
export function rotateVec(q: ArrayLike<number>, qo: number, v: readonly [number, number, number]): [number, number, number] {
  const x = q[qo] as number;
  const y = q[qo + 1] as number;
  const z = q[qo + 2] as number;
  const w = q[qo + 3] as number;
  // t = 2 * cross(q.xyz, v); v' = v + w t + cross(q.xyz, t)
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

export const IDENTITY: readonly number[] = [0, 0, 0, 1];
