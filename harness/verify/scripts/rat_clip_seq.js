// Pose clip frame sequences (P2-053). Page-side: the body of an async function, run in rat_lab. Config
// window.__clipSeq = { name, views?: ['side', 'three_quarter'], frames?: 6, hold?: {frames, every}, minEye? }. For each view, six stills of the clip pinned
// at evenly spaced times (start to end) at full weight, each rebuilt from the same start so the sequence is repeatable.
// Shots `rat_seq_<clip>_<view>_<n>.png`. FAILS when a frame pushes a limb into the torso (3 mm) or, on a grounded
// frame, a paw under the floor (2 mm). P2-084: with a cord or ledge prop it also FAILS when the prop comes within 5 mm of
// the head (snout, skull, jaw; `PROP.head`) or passes into the trunk (`PROP.body`), and logs the closest distances.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = window.__clipSeq || {};
const log = [];
const problems = [];
/** Prop clearance limits (m; the props do not scale with the rat): the head stays 5 mm off a cord or ledge, the trunk may touch it but sinks in 1 mm at most. */
const PROP = { head: 0.005, body: -0.001 };
const minProp = {};
try {
  if (!cfg.name) return { ok: false, reason: 'no clip name in window.__clipSeq', log };
  const views = cfg.views || ['side', 'three_quarter'];
  const frames = cfg.frames || 6;
  const first = D.region('clip', { name: cfg.name, t: 0, view: views[0], steps: 1, hold: true });
  if (!first || first.error) return { ok: false, reason: `clip ${cfg.name}: ${first && first.error}`, log };
  const dur = first.duration;
  for (const view of views) {
    for (let n = 0; n < frames; n++) {
      const t = (dur * n) / (frames - 1);
      D.region('clip', { name: cfg.name, t, view, steps: 60, hold: true });
      await S.frames(3);
      const info = D.region('clipInfo');
      const grounded = first.grounded === true || (Array.isArray(first.grounded) && t >= first.grounded[0] - 1e-6 && t <= first.grounded[1] + 1e-6);
      log.push(`${view} ${n} t ${t.toFixed(3)}: eye ${info.eyeY} ground ${info.groundMin} torso ${info.torsoDepth}`);
      if (info.torsoDepth > 0.003) problems.push(`${view} ${n}: a limb ${(info.torsoDepth * 1000).toFixed(1)} mm into the torso`);
      if (grounded && info.groundMin < -0.002) problems.push(`${view} ${n}: a paw ${(-info.groundMin * 1000).toFixed(1)} mm under the floor`);
      for (const c of info.props || []) {
        const m = (minProp[c.prop] = minProp[c.prop] || { head: Infinity, body: Infinity });
        m.head = Math.min(m.head, c.head);
        m.body = Math.min(m.body, c.body);
        log.push(`  ${c.prop}: head ${(c.head * 1000).toFixed(1)} mm, body ${(c.body * 1000).toFixed(1)} mm`);
        if (c.head < PROP.head) problems.push(`${view} ${n}: the ${c.prop} is ${(c.head * 1000).toFixed(1)} mm from the head (rest ${c.headRest.join(',')}), under ${PROP.head * 1000} mm`);
        if (c.body < PROP.body) problems.push(`${view} ${n}: the ${c.prop} is ${(-c.body * 1000).toFixed(1)} mm into the body (rest ${c.bodyRest.join(',')})`);
        // P5-096: a wheel's rim: at least one paw on it every frame (closest hand vertex 3.5 mm in to 2.5 mm off), no hand in the spokes.
        if (c.prop === 'wheel') {
          const on = (d) => d >= -0.0035 && d <= 0.0025;
          log.push(`  rim: paw L ${(c.pawL * 1000).toFixed(1)} mm, R ${(c.pawR * 1000).toFixed(1)} mm, through ${(c.through * 1000).toFixed(1)} mm`);
          if (!on(c.pawL) && !on(c.pawR)) problems.push(`${view} ${n}: no paw on the rim (${(c.pawL * 1000).toFixed(1)}, ${(c.pawR * 1000).toFixed(1)} mm)`);
          if (Math.min(c.pawL, c.pawR) < -0.0035) problems.push(`${view} ${n}: a paw ${(-Math.min(c.pawL, c.pawR) * 1000).toFixed(1)} mm into the rim`);
          if (c.through < -0.001) problems.push(`${view} ${n}: a hand ${(-c.through * 1000).toFixed(1)} mm into the spokes or hub`);
        }
      }
      if (typeof window.__shot === 'function') await window.__shot(`rat_seq_${cfg.name}_${view}_${n}`);
    }
  }
  // A held clip (P2-056 rear up): `hold: {frames, every}` more stills at the clip's end, `every` fixed steps apart, so
  // what moves over the hold shows (the nose twitch); `minEye` FAILS a held frame whose eyes are lower (m).
  if (cfg.hold) {
    for (const view of views) {
      for (let n = 0; n < (cfg.hold.frames || 6); n++) {
        D.region('clip', { name: cfg.name, t: dur, view, steps: 60 + n * (cfg.hold.every || 2), hold: true });
        await S.frames(3);
        const info = D.region('clipInfo');
        log.push(`hold ${view} ${n}: eye ${info.eyeY} twitch ${info.twitch} ground ${info.groundMin} torso ${info.torsoDepth}`);
        if (info.torsoDepth > 0.003) problems.push(`hold ${view} ${n}: a limb ${(info.torsoDepth * 1000).toFixed(1)} mm into the torso`);
        if (cfg.minEye && info.eyeY < cfg.minEye) problems.push(`hold ${view} ${n}: eyes at ${info.eyeY} m, under ${cfg.minEye}`);
        if (typeof window.__shot === 'function') await window.__shot(`rat_seq_${cfg.name}_hold_${view}_${n}`);
      }
    }
  }
  for (const [k, v] of Object.entries(minProp)) log.push(`min ${k} clearance: head ${(v.head * 1000).toFixed(1)} mm, body ${(v.body * 1000).toFixed(1)} mm`);
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
