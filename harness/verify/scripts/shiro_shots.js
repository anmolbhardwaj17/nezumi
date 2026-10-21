// P4-008 Shiro review stills, in shiro_lab (night or day). SHOT script: staging with region('catPlace' | 'catStage' |
// 'catSpawn') and debug.setCamera. Config window.__shiroShots = { prefix: 'shiro_night', day: false, kitten: true }.
//   <prefix>_rat       Shiro standing in the open yard, from rat height (0.12 m), three quarter from the front
//   <prefix>_walk_rat  walking toward the rat's eye point, rat height
//   <prefix>_collar    the head, the red collar and the brass bell (0.3 m)
//   <prefix>_bell      tight on the bell (0.12 m): the brass, the slot, the twist of paper stuffed in it
//   <prefix>_ear       his left side at head height: the notched left ear, the calm half lidded eye
//   <prefix>_kitten    (kitten: true) young Shiro beside him: a tiny white kitten with a bell on a red string
// Measures the white clip of the cat in the rat height still (region('catClip'): the frame drawn with and without him):
// FAILS when more than 5% of his pixels are clipped white (every channel 250 or more) or his fur has no spread (flat
// white). Also the model budget: at most 40k triangles and 3 draw calls per cat (Shiro and the kitten).
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = window.__shiroShots || {};
const pre = cfg.prefix || 'shiro_night';
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const at = (c, yaw, dist, h) => [c[0] + Math.sin(yaw) * dist, h, c[2] + Math.cos(yaw) * dist];
try {
  D.hud(false);
  // In the open yard south of the pillars, facing south east toward the camera side.
  const P = [-0.4, 0, -1.7];
  const YAW = 2.6;
  const info = D.region('catPlace', { id: 'shiro', at: P, yaw: YAW });
  if (!info) return fail('no moving cat shiro');
  D.region('catHold', { id: 'shiro', on: true });
  const cam = { pos: at(P, YAW - 0.5, 0.95, 0.12), target: [P[0], 0.2, P[2]] };
  D.setCamera(cam);
  await S.frames(4);
  await S.shot(`${pre}_rat`);
  // The white clip of this frame.
  D.region('catClip', { id: 'shiro', op: 'start' });
  const clip = await S.until('the clip measure', () => {
    const r = D.region('catClip', { id: 'shiro', op: 'read' });
    return r && !r.pending ? r : null;
  }, 5);
  log.push(`white clip (${pre}_rat): ${clip.pixels} cat pixels, clipped ${(clip.share * 100).toFixed(2)}% (${clip.clipped}), near white ${(clip.nearShare * 100).toFixed(1)}%, mean luminance ${clip.meanLum.toFixed(3)}, spread ${clip.lumStd.toFixed(3)}, p99 ${clip.p99.toFixed(3)}`);
  if (clip.pixels < 2000) return fail(`the cat covers only ${clip.pixels} pixels in the clip still`);
  if (clip.share > 0.05) return fail(`${(clip.share * 100).toFixed(1)}% of the cat is clipped white (limit 5%)`);
  if (clip.lumStd < 0.03) return fail(`the white fur is flat (luminance spread ${clip.lumStd.toFixed(3)})`);
  const probe = D.region('catProbe', { id: 'shiro' });
  log.push(`budget shiro: ${JSON.stringify(probe.stats)}`);
  if (probe.stats.triangles > 40000) return fail(`Shiro has ${probe.stats.triangles} triangles (limit 40k)`);
  if (probe.stats.drawCalls > 3) return fail(`Shiro draws ${probe.stats.drawCalls} calls (limit 3)`);
  // Walking toward the rat's eye point.
  D.region('catStage', { id: 'shiro', at: [1.3, 0, -0.95], yaw: Math.PI, to: [1.3, 0, -3.0], gait: 'walk', t: 1.2 });
  const w = D.region('catWalker', { id: 'shiro' })[0];
  log.push(`walk still at ${JSON.stringify(w.pos)} ${w.mode}`);
  D.setCamera({ pos: [w.pos[0] - 0.3, 0.12, w.pos[2] - 0.9], target: [w.pos[0], 0.2, w.pos[2]] });
  await S.frames(4);
  await S.shot(`${pre}_walk_rat`);
  // The collar and the bell, close.
  D.region('catPlace', { id: 'shiro', at: P, yaw: YAW });
  D.region('catHold', { id: 'shiro', on: true });
  await S.frames(2);
  const pb = D.region('catProbe', { id: 'shiro' });
  if (!pb.bell) return fail('Shiro has no bell');
  const b = pb.bell;
  log.push(`bell at ${JSON.stringify(b)}`);
  D.setCamera({ pos: [b[0] + Math.sin(YAW - 0.45) * 0.3, b[1] + 0.05, b[2] + Math.cos(YAW - 0.45) * 0.3], target: [b[0], b[1] + 0.03, b[2]] });
  await S.frames(4);
  await S.shot(`${pre}_collar`);
  // Tight on the bell from a little below the chin: the brass, its slot and the twist of paper stuffed in it.
  D.setCamera({ pos: [b[0] + Math.sin(YAW - 0.25) * 0.12, b[1] - 0.012, b[2] + Math.cos(YAW - 0.25) * 0.12], target: [b[0], b[1] + 0.008, b[2]] });
  await S.frames(4);
  await S.shot(`${pre}_bell`);
  // His left side, head height: the notched left ear, the cold half lidded eye.
  {
    const fwd = [Math.sin(YAW), Math.cos(YAW)];
    const left = [Math.cos(YAW), -Math.sin(YAW)];
    const head = [P[0] + fwd[0] * 0.2, 0.31, P[2] + fwd[1] * 0.2];
    D.setCamera({ pos: [head[0] + left[0] * 0.26 + fwd[0] * 0.14, head[1] + 0.04, head[2] + left[1] * 0.26 + fwd[1] * 0.14], target: [head[0], head[1] + 0.02, head[2]] });
    await S.frames(4);
    await S.shot(`${pre}_ear`);
  }
  if (cfg.kitten) {
    const K = [P[0] + 0.32, 0, P[2] - 0.1];
    const k = D.region('catSpawn', { id: 'kit', look: 'kit_shiro', at: K, yaw: YAW - 0.3 });
    if (!k) return fail('could not spawn the kitten');
    D.region('catHold', { id: 'kit', on: true });
    const pk = D.region('catProbe', { id: 'kit' });
    log.push(`budget kit_shiro: ${JSON.stringify(pk.stats)}`);
    if (pk.stats.triangles > 40000 || pk.stats.drawCalls > 3) return fail(`the kitten is over budget ${JSON.stringify(pk.stats)}`);
    D.setCamera({ pos: at([P[0] + 0.15, 0, P[2] - 0.05], YAW - 0.35, 0.85, 0.1), target: [P[0] + 0.15, 0.13, P[2] - 0.05] });
    await S.frames(4);
    await S.shot(`${pre}_kitten`);
    D.region('catRemove', { id: 'kit' });
  }
  D.region('catHold', { id: 'shiro', on: false });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.hud(true);
}
