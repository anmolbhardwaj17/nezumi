/**
 * P5-054 catch cam (pure): where the camera cuts to on a catch so the player sees who caught the rat. The camera frames
 * two points, the rat and the captor's key point (a guard's face, a cat's head over its paws, a CCTV lens), both inside a
 * safe box of the frame, from a spot with a clear sphere around it and clear lines to both points. Candidates ring the rat
 * (every 30 degrees, three heights, five distances); the best is the one where the rat reads at a comfortable size, the
 * camera sits low (rat scale) and on the rat's side of the captor (the captor looms behind it). The caller supplies the
 * world queries (Rapier sphere and ray casts, the drawn mesh index, the actor boxes), so tests run on plain shapes.
 */

export type V3 = readonly [number, number, number];

export const CATCH_CAM = {
  /** Vertical lens (degrees). */
  fov: 64,
  /** Both points' centres stay inside this share of the half frame (NDC). */
  safe: 0.7,
  /** The rat's drawn half size around its centre (m), kept inside the safe box too. */
  ratR: 0.09,
  /** Camera to rat distances tried (m). */
  dists: [0.55, 0.8, 1.1, 1.5, 2.0],
  /** Camera heights over the rat's centre, as elevation angles from it (radians). */
  elevs: [0.12, 0.32, 0.55],
  /** Yaw steps round the rat. */
  yawSteps: 12,
  /** The camera's free sphere (m), the follow rig's 4 cm. */
  radius: 0.04,
  /** Neither point closer to the camera than this (m): no face filling the lens. */
  minDist: 0.3,
  /** The rat distance the score likes best (m). */
  bestRat: 0.85,
  /** A spot with this much free room round it (m) scores `roomyBonus` more; the best of the first `compare` valid spots wins. */
  roomy: 0.22,
  roomyBonus: 0.45,
  compare: 10,
} as const;

export interface CatchCamWorld {
  /** True when a sphere of `r` at `p` touches nothing solid. */
  free(p: V3, r: number): boolean;
  /** True when the swept sphere from `a` to `b` meets nothing (the camera can get there from the rat). */
  sweep(a: V3, b: V3, r: number): boolean;
  /** True when the line from the camera `a` to the point `b` is clear (`what` names which point, so the captor's own body can be skipped for its own key point). */
  sees(a: V3, b: V3, what: 'rat' | 'captor'): boolean;
}

export interface CatchCamPose {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
  /** The candidate's score (debug) and where both points land on screen (NDC, x right, y up). */
  score: number;
  /** Which of the captor points it framed (0: the first choice). */
  point: number;
  ratNdc: [number, number];
  captorNdc: [number, number];
}

const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): [number, number, number] => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Where `p` lands in a camera at `cam` looking along the unit `fwd` (world up), as NDC for the given lens and aspect; null behind the camera. */
export function projectNdc(cam: V3, fwd: V3, p: V3, fovDeg: number, aspect: number): [number, number] | null {
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const v = sub(p, cam);
  const z = dot(v, fwd);
  if (z <= 1e-4) return null;
  const ty = Math.tan((fovDeg * Math.PI) / 360);
  const tx = ty * aspect;
  return [dot(v, right) / z / tx, dot(v, up) / z / ty];
}

/**
 * The look direction that puts `a` and `b` symmetric about the frame centre from `cam`: the bisector of the two directions.
 * Null when the bisector is near vertical (the frame's up would flip).
 */
export function bisector(cam: V3, a: V3, b: V3): [number, number, number] | null {
  const da = norm(sub(a, cam));
  const db = norm(sub(b, cam));
  const f = norm([da[0] + db[0], da[1] + db[1], da[2] + db[2]]);
  return Math.abs(f[1]) > 0.94 ? null : f;
}

/**
 * The catch cam's pose for `rat` (the body's centre) and the captor's key `points` in order of preference (a face first,
 * then the chest): the best candidate for the first point that has one. Null when nothing fits (the caller keeps the
 * follow camera; the toast still names the captor).
 */
/** Why candidates were dropped (debug: `region('catchCam')`), per captor point. */
export interface CatchCamStats {
  framed: number;
  blocked: number;
  swept: number;
  ratHidden: number;
  captorHidden: number;
  valid: number;
}

export function solveCatchCam(rat: V3, points: readonly V3[], aspect: number, world: CatchCamWorld, stats?: CatchCamStats[]): CatchCamPose | null {
  for (let i = 0; i < points.length; i++) {
    const captor = points[i];
    if (!captor) continue;
    const st: CatchCamStats = { framed: 0, blocked: 0, swept: 0, ratHidden: 0, captorHidden: 0, valid: 0 };
    stats?.push(st);
    const pose = solveFor(rat, captor, aspect, world, st);
    if (pose) return { ...pose, point: i };
  }
  return null;
}

function solveFor(rat: V3, captor: V3, aspect: number, world: CatchCamWorld, st: CatchCamStats): Omit<CatchCamPose, 'point'> | null {
  const C = CATCH_CAM;
  const away = Math.atan2(rat[0] - captor[0], rat[2] - captor[2]);
  let best: Omit<CatchCamPose, 'point'> | null = null;
  // Cheap checks first (framing), then the world queries, best scores first.
  const cands: Array<{ pos: [number, number, number]; fwd: [number, number, number]; score: number; ratNdc: [number, number]; capNdc: [number, number] }> = [];
  for (let i = 0; i < C.yawSteps; i++) {
    const yaw = away + (i * 2 * Math.PI) / C.yawSteps;
    // 0 is straight behind the rat as seen from the captor; 1 is the captor's side.
    const facing = (1 - Math.cos((i * 2 * Math.PI) / C.yawSteps)) / 2;
    for (const e of C.elevs) {
      for (const d of C.dists) {
        const pos: [number, number, number] = [rat[0] + Math.sin(yaw) * Math.cos(e) * d, rat[1] + Math.sin(e) * d, rat[2] + Math.cos(yaw) * Math.cos(e) * d];
        const dc = len(sub(captor, pos));
        if (dc < C.minDist) continue;
        const fwd = bisector(pos, rat, captor);
        if (!fwd) continue;
        const rn = projectNdc(pos, fwd, rat, C.fov, aspect);
        const cn = projectNdc(pos, fwd, captor, C.fov, aspect);
        if (!rn || !cn) continue;
        // The rat's own size round its centre (NDC half height of ratR at its distance).
        const rr = C.ratR / d / Math.tan((C.fov * Math.PI) / 360);
        if (Math.abs(rn[0]) + rr / aspect > C.safe || Math.abs(rn[1]) + rr > C.safe) continue;
        if (Math.abs(cn[0]) > C.safe || Math.abs(cn[1]) > C.safe) continue;
        // Score: the rat near its best size, a low camera, the rat's side of the captor, and the two points spread on screen.
        const spread = Math.hypot(rn[0] - cn[0], rn[1] - cn[1]);
        const score = -Math.abs(d - C.bestRat) * 1.2 - e * 0.8 - facing * 0.9 + Math.min(spread, 0.9) * 0.4;
        cands.push({ pos, fwd, score, ratNdc: rn, capNdc: cn });
      }
    }
  }
  cands.sort((a, b) => b.score - a.score);
  st.framed = cands.length;
  for (const c of cands) {
    if (!world.free(c.pos, C.radius)) {
      st.blocked++;
      continue;
    }
    if (!world.sweep(rat, c.pos, C.radius)) {
      st.swept++;
      continue;
    }
    if (!world.sees(c.pos, rat, 'rat')) {
      st.ratHidden++;
      continue;
    }
    if (!world.sees(c.pos, captor, 'captor')) {
      st.captorHidden++;
      continue;
    }
    // Room round the lens: a spot hemmed in by a wall or a door jamb (a big dark plane across the frame) loses to an open
    // one nearly as good. The first few spots that pass are compared.
    const score = c.score + (world.free(c.pos, C.roomy) ? C.roomyBonus : 0);
    st.valid++;
    if (!best || score > best.score) {
      const dist = len(sub(rat, c.pos));
      best = {
        pos: c.pos,
        target: [c.pos[0] + c.fwd[0] * dist, c.pos[1] + c.fwd[1] * dist, c.pos[2] + c.fwd[2] * dist],
        fov: C.fov,
        score,
        ratNdc: c.ratNdc,
        captorNdc: c.capNdc,
      };
    }
    if (st.valid >= C.compare) break;
  }
  return best;
}
