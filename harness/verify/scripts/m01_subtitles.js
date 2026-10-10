// The subtitle box must never cover the rat (and P2-114: the opening framing probe below). Starts M01 (Haru wakes and talks at the spawn), waits for the box, lets the
// camera ease, and takes a shot named by window.__subShot. The shot step itself fails the scenario when the rat's screen
// box and the subtitle box overlap (harness/bin/browser.mjs, debug.region('ratScreen')).
// Timing (P2-122): waits are a game condition or sim time (window.__sim); the shot holds the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
// P2-114 opening probe: the rat's screen box height as a share of the frame, no drawn mesh between the camera and the
// rat's head or back, and the highest drawn point of Haru's nest (rings from the bed to the edge) under the rat's back.
function openingProbe(D) {
  const r = D.region('ratScreen');
  const pts = D.region('ratPoints');
  const head = D.region('cameraSees', { point: pts.head });
  const back = D.region('cameraSees', { point: pts.back });
  const nest = (D.region('denInfo') || {}).haruNest;
  let rim = { top: -Infinity };
  for (let k = 0; nest && k <= 10; k++) {
    const t = D.region('drawnTop', { x: nest.x, z: nest.z, r: 0.04 + (nest.radius - 0.02) * (k / 10), n: 48 });
    if (t.top > rim.top) rim = t;
  }
  const frac = r ? (r.y1 - r.y0) / r.h : 0;
  const problems = [];
  if (!r || !r.visible || r.x0 < 0 || r.y0 < 0 || r.x1 > r.w || r.y1 > r.h) problems.push(`the rat is not fully on screen (${JSON.stringify(r)})`);
  if (head.blocked) problems.push(`a mesh (${head.by}) sits between the camera and the rat's head`);
  if (back.blocked) problems.push(`a mesh (${back.by}) sits between the camera and the rat's back`);
  if (!nest) problems.push('no haruNest in denInfo');
  else if (!(rim.top < pts.back[1] - 0.01)) problems.push(`the nest top ${rim.top} m (${rim.by} at ${rim.at}) is not 1 cm under the rat's back ${pts.back[1]} m`);
  const line = `opening: rat ${(frac * 100).toFixed(1)}% of the frame height, head ${head.blocked ? 'blocked' : 'clear'}, back ${back.blocked ? 'blocked' : 'clear'}, nest top ${rim.top} m vs back ${pts.back[1]} m`;
  return { frac, problems, line };
}
const log = [];
try {
  await D.startMission('M01');
  const box = () => document.querySelector('.subtitle-box');
  await S.until('a subtitle line at the M01 start', () => box() && !box().hidden, 15).catch(() => null);
  if (!box() || box().hidden) return { ok: false, reason: 'no subtitle line played at the M01 start', log };
  await S.waitSim(1.4);
  const r = D.region('ratScreen');
  const q = box().getBoundingClientRect();
  log.push(`viewport ${window.innerWidth}x${window.innerHeight} rat ${JSON.stringify(r)} box ${Math.round(q.top)}..${Math.round(q.bottom)} text "${box().textContent.slice(0, 40)}"`);
  if (!r || !r.visible) return { ok: false, reason: 'the rat is not on screen at the M01 start', log };
  // The opening shot (P2-114): the whole rat in view and clear of the nest, 15 to 25% of the frame height on a landscape
  // screen (a phone in portrait frames it bigger), and the subtitle box below the rat.
  const o = openingProbe(D);
  log.push(o.line);
  if (window.innerWidth > window.innerHeight && (o.frac < 0.15 || o.frac > 0.25)) o.problems.push(`the rat is ${(o.frac * 100).toFixed(1)}% of the frame height (want 15 to 25%)`);
  if (r.y1 > q.top) o.problems.push(`the rat's box bottom ${Math.round(r.y1)} is not above the subtitle box top ${Math.round(q.top)}`);
  if (o.problems.length > 0) return { ok: false, reason: `M01 opening: ${o.problems.join('; ')}`, log };
  await S.shot(window.__subShot || 'm01_subtitles');
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
