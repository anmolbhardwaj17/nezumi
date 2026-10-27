// P4-054 cat art match stills, in shiro_lab. SHOT script: each 3D cat staged the way its delivered art shows it, for the
// side by side sheets (harness/bin/catmatch.mjs puts the art beside them). Config window.__catMatch = { looks: ['shiro',
// 'kit_shiro', 'market'], prefix: 'cat_match' }. Per look:
//   <prefix>_<look>_front34   standing, three quarter from his right front, a little under head height
//   <prefix>_<look>_side      standing, from his left side (Shiro's notched ear side)
//   <prefix>_<look>_face      the face close, three quarter from his right front (the portraits' angle)
//   <prefix>_<look>_sit       seated (the M23 key art pose), from low in front
// Also checks the model budget (at most 40k triangles and 3 draw calls a cat).
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = window.__catMatch || {};
const pre = cfg.prefix || 'cat_match';
const looks = cfg.looks || ['shiro', 'kit_shiro', 'market'];
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
try {
  D.hud(false);
  // The lab's own Shiro steps out of the frame.
  D.region('catRemove', { id: 'shiro' });
  const P = [-0.4, 0, -1.7];
  const YAW = 2.6;
  const fwd = [Math.sin(YAW), Math.cos(YAW)];
  const left = [Math.cos(YAW), -Math.sin(YAW)];
  // Camera direction from the cat: a share of front and of his right (-left).
  const dirOf = (a) => [fwd[0] * Math.cos(a) - left[0] * Math.sin(a), fwd[1] * Math.cos(a) - left[1] * Math.sin(a)];
  for (const look of looks) {
    const id = `cm_${look}`;
    const w = D.region('catSpawn', { id, look, at: P, yaw: YAW });
    if (!w) return fail(`could not spawn a ${look} cat`);
    D.region('catPlace', { id, at: P, yaw: YAW });
    D.region('catHold', { id, on: true });
    await S.frames(2);
    const pb = D.region('catProbe', { id });
    log.push(`${look}: ${JSON.stringify(pb.stats)} head ${JSON.stringify(pb.head)} eyes ${JSON.stringify(pb.eyes)}`);
    if (pb.stats.triangles > 40000 || pb.stats.drawCalls > 3) return fail(`${look} is over budget ${JSON.stringify(pb.stats)}`);
    const k = pb.head[1] / 0.3; // the cat's size against Shiro's head height
    const eyes = pb.eyes;
    const body = [P[0] + fwd[0] * 0.03 * k, 0.17 * k, P[2] + fwd[1] * 0.03 * k];
    {
      const d = dirOf(0.62);
      D.setCamera({ pos: [body[0] + d[0] * 0.95 * k, 0.24 * k, body[2] + d[1] * 0.95 * k], target: body });
      await S.frames(4);
      await S.shot(`${pre}_${look}_front34`);
    }
    {
      D.setCamera({ pos: [body[0] + left[0] * 0.95 * k, 0.2 * k, body[2] + left[1] * 0.95 * k], target: body });
      await S.frames(4);
      await S.shot(`${pre}_${look}_side`);
    }
    {
      const d = dirOf(0.5);
      const tgt = [eyes[0], eyes[1] - 0.012 * k, eyes[2]];
      D.setCamera({ pos: [tgt[0] + d[0] * 0.3 * k, tgt[1] + 0.004 * k, tgt[2] + d[1] * 0.3 * k], target: tgt });
      await S.frames(4);
      await S.shot(`${pre}_${look}_face`);
    }
    {
      const h = D.region('catHeld', { id, at: P, yaw: YAW, hold: 'sit', t: 1.2 });
      if (!h) return fail(`${look} would not sit`);
      await S.frames(2);
      const ps = D.region('catProbe', { id });
      const c = [P[0] + fwd[0] * 0.02 * k, ps.head[1] * 0.6, P[2] + fwd[1] * 0.02 * k];
      const d = dirOf(0.45);
      D.setCamera({ pos: [c[0] + d[0] * 1.0 * k, 0.1 * k, c[2] + d[1] * 1.0 * k], target: c });
      await S.frames(4);
      await S.shot(`${pre}_${look}_sit`);
    }
    D.region('catRemove', { id });
  }
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.hud(true);
}
