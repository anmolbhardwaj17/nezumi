/**
 * P7-333: how much environment specular a surface returns at a view angle (pure, for the floor census and its test).
 * The same split sum approximation three uses for env specular (`DFGApprox` in lights_physical_pars_fragment):
 * F0 * A + F90 * B, with F0 0.04 for a dielectric (lerped toward 0.5, a mid metal, by metalness) and F90 1.
 */
export function envSpecWeight(cosV: number, roughness: number, metalness = 0): number {
  const nv = Math.min(1, Math.max(0, cosV));
  const r = Math.min(1, Math.max(0, roughness));
  const rx = -1 * r + 1;
  const ry = -0.0275 * r + 0.0425;
  const rz = -0.572 * r + 1.04;
  const rw = 0.022 * r - 0.04;
  const a004 = Math.min(rx * rx, Math.pow(2, -9.28 * nv)) * rx + ry;
  const fa = -1.04 * a004 + rz;
  const fb = 1.04 * a004 + rw;
  const f0 = 0.04 + (0.5 - 0.04) * Math.min(1, Math.max(0, metalness));
  return f0 * fa + fb;
}
