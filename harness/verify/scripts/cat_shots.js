// The sleeping alley cat, review stills (P2-023). Page-side: the body of an async function. SHOT SCRIPT: it holds the cat in a
// pose (region('catLab'), staging for stills only), moves it for the close stills and places the camera with debug.setCamera;
// stealth_lab_cat is the input only proof of its behaviour. Region stealth_lab_cat.
//   cat_asleep          curled up asleep on the floor in lamp B's pool (eyes shut, tail round), camera at rat height (0.12 m)
//   cat_stirred         the head lifted, eyes half open, ears turned, rat height
//   cat_pounce_windup   the hunting crouch and wiggle before the leap, rat height, eyes glowing faintly yellow green
//   cat_pounce_air      mid leap, 20 cm up, from its side
//   cat_above           curled asleep on its crate (the lab spot) seen from 1 m above
//   cat_on_crate        asleep on its crate, seen from the rat's lane on the floor
//   cat_awake_face      awake on its crate, looking down at the rat's eye point
// Also reads the model budget: at most 3 draw calls and under 30k triangles.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const C = D.region('anchorPos', { name: 'cat_spot' });
const SPOT_YAW = -1.9;
const at = (c, yaw, dist, h) => [c[0] + Math.sin(yaw) * dist, h, c[2] + Math.cos(yaw) * dist];
// On the floor at the edge of lamp B's pool, facing west; the rat height camera in front of it on the lamp side (the lamp stays
// out of frame), and three quarter from its right for the crouch.
const F = [1.25, 0, -1.3];
const F_YAW = -1.75;
// Curled, the face and the tail are on the open side of the C: turned so that side faces the camera and the lamp.
const CURL_YAW = F_YAW + Math.PI;
const FLOOR_VIEW = { pos: at(F, -2.3, 0.62, 0.11), target: [F[0], 0.1, F[2]] };
const FLOOR_SIDE = { pos: at(F, -0.55, 0.75, 0.11), target: [F[0], 0.1, F[2]] };
// On the crate: from the lane (in front of it, west) at rat height, and from 1 m above.
const CRATE_VIEW = { pos: at(C, -1.6, 0.85, 0.15), target: [C[0], 0.4, C[2]] };
const CRATE_CLOSE = { pos: at(C, -2.05, 0.8, 0.15), target: [C[0], 0.42, C[2]] };
const ABOVE = { pos: [C[0] + 0.25, C[1] + 1.0, C[2] - 0.2], target: [C[0], C[1] + 0.05, C[2]] };

const still = async (name, pose, cam, extra = {}) => {
  const r = D.region('catLab', { id: 'cat', pose, ...extra });
  if (!r) throw new Error(`catLab ${pose} failed`);
  D.setCamera(cam);
  await S.frames(4);
  await S.shot(name);
  return r;
};

try {
  D.hud(false);
  const c = D.region('catState', { id: 'cat' })[0];
  if (!c) return fail('no cat in the region');
  const r = await still('cat_asleep', 'asleep', FLOOR_VIEW, { at: F, yaw: CURL_YAW });
  note(`stats ${JSON.stringify(r.stats)}`);
  if (r.stats.drawCalls > 3) return fail(`the cat draws ${r.stats.drawCalls} calls (limit 3)`);
  if (r.stats.triangles >= 30000) return fail(`the cat has ${r.stats.triangles} triangles (limit 30k)`);
  await still('cat_stirred', 'stirred', FLOOR_VIEW, { look: { yaw: 0.45, pitch: 0.05 } });
  await still('cat_pounce_windup', 'crouch', FLOOR_SIDE, { windup: 0.31, at: F, yaw: F_YAW });
  // In the air, mid leap (20 cm up), from its side.
  await still('cat_pounce_air', 'pounce', { pos: at(F, F_YAW + 1.57, 1.0, 0.18), target: [F[0], 0.28, F[2]] }, { at: [F[0], 0.2, F[2]], yaw: F_YAW });
  await still('cat_above', 'asleep', ABOVE, { at: C, yaw: SPOT_YAW });
  await still('cat_on_crate', 'asleep', CRATE_VIEW);
  await still('cat_awake_face', 'awake', CRATE_CLOSE, { look: { yaw: 0.25, pitch: 0.35 } });
  D.region('catLab', { id: 'cat', pose: null });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.hud(true);
}
