// Tail frame sequences (P2-051). Page-side: the body of an async function, run in rat_lab. Haru runs straight (a 4 m
// circle), runs a tight turn and climbs; for each, six frames 6 fixed steps apart (each frame is the exact state after that
// many steps, rebuilt from the same start, so the sequence is repeatable). Shots `rat_seq_tail_<move>_<view>_<n>.png`.
// FAILS unless the 13 verlet points keep their segment lengths, the tail lags the body while running and turning (the sim
// drives it, not a fixed pose), and its shape changes from frame to frame.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const moves = [
  { name: 'run', view: 'side', hero: { state: 'run', radius: 4 }, lagMin: 0.006 },
  { name: 'turn', view: 'top_wide', hero: { state: 'run', radius: 0.28 }, lagMin: 0.02 },
  { name: 'climb', view: 'side', hero: { state: 'climb' }, lagMin: 0 },
];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
try {
  for (const m of moves) {
    const lags = [];
    const shapes = [];
    for (let n = 0; n < 6; n++) {
      D.region('hero', { variant: 'haru', view: m.view, steps: 90 + n * 6, hold: true, ...m.hero });
      await S.frames(3);
      const info = D.region('info');
      const pts = info.tailPoints;
      if (!Array.isArray(pts) || pts.length < 13) problems.push(`${m.name}: ${pts && pts.length} tail points`);
      const seg = pts.slice(1).map((p, i) => dist(p, pts[i]));
      const spread = Math.max(...seg) - Math.min(...seg);
      if (spread > 1e-4) problems.push(`${m.name} frame ${n}: segment lengths drift by ${spread.toFixed(5)} m`);
      lags.push(info.tailLag);
      // The tail's shape relative to its own root (world positions minus the root), to see it move between frames.
      shapes.push(pts.map((p) => ({ x: p.x - pts[0].x, y: p.y - pts[0].y, z: p.z - pts[0].z })));
      if (typeof window.__shot === 'function') await window.__shot(`rat_seq_tail_${m.name}_${m.view}_${n}`);
    }
    let change = 0;
    for (let n = 1; n < shapes.length; n++) change = Math.max(change, dist(shapes[n].at(-1), shapes[n - 1].at(-1)));
    const lagMax = Math.max(...lags);
    log.push(`${m.name}: lag ${lags.map((l) => l.toFixed(3)).join(' ')}, tip moves up to ${(change * 1000).toFixed(1)} mm a frame`);
    if (lagMax < m.lagMin) problems.push(`${m.name}: the tail does not lag (max ${lagMax.toFixed(4)} m)`);
    if (change < 0.001) problems.push(`${m.name}: the tail shape does not change between frames (${(change * 1000).toFixed(2)} mm)`);
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
