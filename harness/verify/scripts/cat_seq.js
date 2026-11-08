// P4-008 moving cat frame sequences (Shiro on the standing rig). Page side: the body of an async function, run in
// shiro_lab. Config window.__catSeq = { moves: [{ name, from: 'anchor' | [x, y, z] | {path: {from, to}, take: 'jump'}, yaw,
// to, gait, t0, every, frames, follow, dist, height, tq, tgt }], views: ['side', 'three_quarter'], pres } (`tq`: the three
// quarter camera's angle off the nose for a fixed camera, default -0.7; P4-011 `tgt`: the follow camera's aim over the feet,
// default 0.17; `pres`: region commands run first, [{cmd, args}], e.g. the kitten in place of Shiro). Each still is rebuilt from
// the same start by region('catStage') (the mover, the gait clock and the pose run `t` seconds of fixed steps and hold),
// so a sequence is exact and repeatable. Shots `cat_seq_<name>_<view>_<n>.png`. Each still is probed on the posed,
// CPU skinned mesh (region('catProbe')): it FAILS when a planted paw is more than 6 mm over or 3 mm under the surface
// it stands on, or any vertex is more than 4 mm under the floor while the cat is on the ground. `follow` keeps the camera
// on the cat (walk, run); otherwise the camera frames the whole move from one place (a jump, a landing).
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = window.__catSeq || {};
const log = [];
const problems = [];
const anchor = (n) => D.region('anchorPos', { name: n });
const pt = (v) => (typeof v === 'string' ? anchor(v) : v);
try {
  D.hud(false);
  for (const p of cfg.pres || []) {
    const r = D.region(p.cmd, p.args);
    log.push(`pre ${p.cmd}: ${JSON.stringify(r)?.slice(0, 120)}`);
  }
  const moves = cfg.moves || [];
  if (!moves.length) return { ok: false, reason: 'no moves in window.__catSeq', log };
  const views = cfg.views || ['side', 'three_quarter'];
  for (const mv of moves) {
    let from = pt(mv.from);
    let to = pt(mv.to);
    let yaw = mv.yaw;
    // A move that starts at the take off of a link: ask the nav for the path and start on its take off point.
    if (mv.from && mv.from.path) {
      const p = D.region('catPath', { from: pt(mv.from.path.from), to: pt(mv.from.path.to) });
      if (!p || !p.found) return { ok: false, reason: `${mv.name}: no path for the staging (${p && p.reason})`, log };
      const k = p.moves.findIndex((m) => m.via === mv.from.take);
      if (k < 0) return { ok: false, reason: `${mv.name}: the path has no ${mv.from.take} (${JSON.stringify(p.moves)})`, log };
      from = p.moves[k].from;
      to = pt(mv.from.path.to);
      yaw = Math.atan2(p.moves[k].to[0] - from[0], p.moves[k].to[2] - from[2]);
      log.push(`${mv.name}: ${mv.from.take} from ${JSON.stringify(from)} to ${JSON.stringify(p.moves[k].to)} gap ${p.moves[k].gap} rise ${p.moves[k].rise}`);
    }
    const frames = mv.frames || 8;
    for (const view of views) {
      let fixedCam = null;
      for (let n = 0; n < frames; n++) {
        const t = mv.t0 + n * mv.every;
        const info = D.region('catStage', { at: from, yaw: yaw ?? 0, to, gait: mv.gait || 'walk', t });
        if (!info) return { ok: false, reason: 'no moving cat in the region', log };
        const c = info.pos;
        const fy = info.yaw;
        // Side: from the cat's right, square on; three quarter: front right, 40 degrees off the nose (the lab's moves run
        // with the open yard on their right).
        const ang = view === 'side' ? fy - Math.PI / 2 : fy - 0.7;
        const dist = mv.dist || (view === 'side' ? 1.05 : 1.15);
        const h = mv.height ?? 0.2;
        let cam;
        if (mv.follow) cam = { pos: [c[0] + Math.sin(ang) * dist, c[1] + h, c[2] + Math.cos(ang) * dist], target: [c[0], c[1] + (mv.tgt ?? 0.17), c[2]] };
        else {
          if (!fixedCam) {
            // Frame the whole move: its middle, the cat's heading at the start.
            const m = [(from[0] + (to[0] ?? from[0])) / 2, Math.max(from[1], to[1]) * 0.5 + 0.15, (from[2] + to[2]) / 2];
            // `tq` turns the three quarter view (a jump onto a box is framed from behind the cat, so the box never hides it).
            const a0 = view === 'side' ? fy - Math.PI / 2 : fy + (mv.tq ?? -0.7);
            fixedCam = { pos: [m[0] + Math.sin(a0) * dist, m[1] + h, m[2] + Math.cos(a0) * dist], target: m };
          }
          cam = fixedCam;
        }
        D.setCamera(cam);
        await S.frames(3);
        const p = D.region('catProbe');
        const paws = Object.entries(p.paws).map(([k, v]) => `${k}${v.stance ? '*' : ''} ${(v.low * 1000).toFixed(1)}`).join(' ');
        log.push(`${mv.name} ${view} ${n} t ${t.toFixed(3)}: ${info.mode} ${info.progress} speed ${info.speed} at ${JSON.stringify(info.pos)} lowest ${(p.lowest * 1000).toFixed(1)} mm paws ${paws}`);
        const grounded = info.mode === 'move' || info.mode === 'stand' || info.mode === 'turn' || info.mode === 'prep' || info.mode === 'land';
        if (grounded) {
          for (const [k, v] of Object.entries(p.paws)) {
            if (!v.stance) continue;
            if (v.low > 0.006) problems.push(`${mv.name} ${view} ${n}: planted ${k} ${(v.low * 1000).toFixed(1)} mm over the surface`);
            if (v.low < -0.003) problems.push(`${mv.name} ${view} ${n}: planted ${k} ${(-v.low * 1000).toFixed(1)} mm into the surface`);
          }
          if (p.lowest < -0.004) problems.push(`${mv.name} ${view} ${n}: a vertex ${(-p.lowest * 1000).toFixed(1)} mm under the floor`);
        }
        if (typeof window.__shot === 'function') await window.__shot(`cat_seq_${mv.name}_${view}_${n}`);
      }
    }
  }
  D.region('catHold', { on: false });
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.hud(true);
}
