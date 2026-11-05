// P6-017 M43 "Kujo Facility" framing (page side: the body of an async function). The real bot (M43.solution.ts, input only) plays
// the whole run; this script only reads. Every 0.25 s of sim time from the first frame of the run to the results:
//   - Haru on screen (never two samples running out of it) and clear of the subtitle box; the lens 0.25 m or more from him;
//   - in Karasu's brief: Haru and Karasu both in the lens (once the two-shot has cut, 1 s in); in Tetsu's talk: Haru and Tetsu;
//   - every kujo_staff, sampled at four heights whether or not he was in the frame before (one that walks into the lens counts
//     from that sample on): a man inside the lens stands 1.0 m or more from it in a talk, 0.45 m in play; the man who walks off in Tetsu's talk is sampled too;
//   - the speaker of the line up (Karasu, Tetsu) inside the lens while a talk's line is on screen.
// FAILS on any bad sample, under 200 samples, or a run that does not complete. Negative control NEZUMI_QUERY=m43framingneg=1 puts
// the lens beside the man who walks off as Tetsu's talk starts (staging: setCamera, moving with him): the check must FAIL on him and Tetsu.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]m43framingneg=1/.test(location.search);
const log = [];
const summary = { neg: NEG };
const M = () => D.mission('state');
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const MAN_H = [0.15, 0.5, 1.0, 1.5];
const KARASU = [1.86, 3.3, 4.34];
const TETSU = [24.34, 0.606, 4.5];
const inLens = (q, H) => q && q.on && q.y > H * 0.04 && q.y < H * 0.98;
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
D.ui('setting', { path: 'access.subtitles', value: true });
let done = false;
let res = null;
D.autopilot('M43', { timeScale: 4, timeoutMs: 500000 }).then((r) => {
  done = true;
  res = r;
});
const problems = [];
const men = { seen: 0, ids: new Set(), nearest: Infinity };
const per = {};
let samples = 0;
let nextAt = 0;
let talkFrom = null;
let negDone = false;
let offRun = 0;
const t0 = S.clock().t;
for (let i = 0; i < 400000 && !done; i++) {
  await S.frames(1);
  const st = D.state();
  const m = M();
  if (m.status !== 'running' || !st.player) continue;
  const t = S.clock().t - t0;
  if (t < nextAt) continue;
  nextAt = Math.floor(t / 0.25 + 1e-6) * 0.25 + 0.25;
  const obj = m.objective?.id ?? 'none';
  const isTalk = obj === 'm43_brief' || obj === 'm43_talk';
  if (!isTalk) talkFrom = null;
  else if (talkFrom === null) talkFrom = t;
  if (NEG && obj === 'm43_talk') {
    // A lens staged beside the man who walks off (he is sampled like any other): he fills the frame, Tetsu is out of it.
    const man = (D.region('aiState') || []).find((g) => g && g.id === 'kujo_aisle');
    if (man) D.setCamera({ pos: [man.pos[0] + 0.1, 1.1, man.pos[2] + 0.55], target: [man.pos[0], 1.0, man.pos[2]] });
    if (!negDone) note('NEG: a staged lens 0.55 m from kujo_aisle, moving with him');
    negDone = true;
  }
  samples++;
  const ps = (per[obj] = per[obj] || { samples: 0, men: 0 });
  ps.samples++;
  const p = st.player.pos;
  const guards = (D.region('aiState') || []).filter((g) => g && g.pos);
  const pts = [[p[0], p[1] + 0.06, p[2]], [KARASU[0], KARASU[1] + 0.2, KARASU[2]], [TETSU[0], TETSU[1] + 0.08, TETSU[2]], ...guards.flatMap((g) => MAN_H.map((h) => [g.pos[0], g.pos[1] + h, g.pos[2]]))];
  const sc = D.region('screenOf', { points: pts });
  if (!sc || !sc.pts) continue;
  const H = sc.h;
  const haru = sc.pts[0];
  // One sample off is a camera catching up at the end of a slide down the hose (his middle a few px under the frame's edge, his
  // back still in it): two in a row, 0.25 s or more, is a rat the player has lost.
  if (!inLens(haru, H)) {
    offRun++;
    summary.offSamples = (summary.offSamples || 0) + 1;
    if (offRun >= 2) problems.push(`${t.toFixed(2)} ${obj}: Haru is not in the lens at ${p.map((n) => n.toFixed(2))} ${st.player.mode} (${JSON.stringify(haru)}, h ${H})`);
  } else offRun = 0;
  if (haru.front && haru.dist < 0.25) problems.push(`${t.toFixed(2)} ${obj}: the lens is ${haru.dist} m from Haru at ${p.map((n) => n.toFixed(2))} ${st.player.mode}`);
  const q = subRect();
  if (q && haru.on && inRect(q, haru.x, haru.y)) problems.push(`${t.toFixed(2)} ${obj}: the subtitle box is over Haru`);
  if (isTalk && t - talkFrom >= 1) {
    const who = obj === 'm43_brief' ? ['Karasu', sc.pts[1]] : ['Tetsu', sc.pts[2]];
    if (!inLens(who[1], H)) problems.push(`${t.toFixed(2)} ${obj}: ${who[0]} is not in the lens`);
    if (q && who[1].on && inRect(q, who[1].x, who[1].y)) problems.push(`${t.toFixed(2)} ${obj}: the subtitle box is over ${who[0]}`);
  }
  guards.forEach((g, gi) => {
    const seen = MAN_H.map((_, k) => sc.pts[3 + gi * MAN_H.length + k]).filter((x) => inLens(x, H));
    if (!seen.length) return;
    const dist = Math.min(...seen.map((s) => s.dist));
    men.seen++;
    ps.men++;
    men.ids.add(g.id);
    men.nearest = Math.min(men.nearest, dist);
    // In a talk the shot is chosen: 1 m. In play the follow camera goes where Haru goes and a man may walk up to him (a man who
    // heard the table): only a body against the lens hides anything.
    if (dist < (isTalk ? 1.0 : 0.45)) problems.push(`${t.toFixed(2)} ${obj}: ${g.id} is ${dist} m from the lens`);
  });
}
summary.samples = samples;
summary.perStep = per;
summary.men = { seen: men.seen, ids: [...men.ids], nearest: Number.isFinite(men.nearest) ? +men.nearest.toFixed(2) : null };
summary.problems = problems.length;
const sv = D.mission('save');
summary.save = { cheese: sv?.cheese, M43: sv?.missions?.M43 ?? null };
const res0 = D.ui('state').results ?? null;
summary.results = res0 ? { grade: res0.grade, optional: res0.optional, cheese: res0.cheese } : null;
summary.bot = res ? { ok: res.ok, reason: res.reason, detections: res.detections } : null;
note(`save ${JSON.stringify(summary.save)} results ${JSON.stringify(summary.results)}`);
note(`framing: ${samples} samples every 0.25 s; per step ${JSON.stringify(per)}; staff in the lens ${men.seen} samples (${[...men.ids].join(', ')}, nearest ${summary.men.nearest} m); ${problems.length} bad`);
for (const p of problems.slice(0, 12)) note(p);
if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
if (NEG) return { ok: false, reason: 'negative control: the man posted by the lens was not caught', log, summary };
if (samples < 200) return { ok: false, reason: `framing: only ${samples} samples`, log, summary };
if (!res || !res.ok) return { ok: false, reason: `the bot did not finish: ${res && res.reason}`, log, summary };
return { ok: true, log, summary };
