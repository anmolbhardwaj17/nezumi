// P6-022 M44 "Cages" framing (page side: the body of an async function). The real bot (M44.solution.ts, input only) plays the whole run;
// this script only reads. Every 0.25 s of sim time from the first frame of the run to the results:
//   - Haru whole in the lens on every sample (his feet point, head, back and hips, `ratPoints`) and clear of the subtitle box; the lens
//     0.25 m or more from each of those. P6-054: no exemption: any such sample fails and is listed in `summary.hugs` (empty on a pass).
//     On a climb (the monitor stand's post under its shelf) every frame is a sample, not every 0.25 s;
//   - every one of the eight prisoners, sampled by position whether or not it was in the frame before (one that walks or hops into the
//     lens counts from that sample on): a rat drawn inside the lens stands RAT_LENS m or more from it (no body against the camera). P6-054:
//     a rat against the lens is not drawn (`LENS_HIDE`, 0.16 m, proven by prisoner_lens_hide), so a hidden one is left out of that rule;
//     every such sample is counted and quoted in `summary.rats.hidden`, so the rule cannot hide a rat at a distance unseen (nothing past
//     HIDE_MAX is allowed to be hidden);
//   - every kujo_staff, the two men at the dock and the men who walk out through the frame too, at four heights: a man inside the lens
//     stands 0.45 m or more from it in play;
//   - a lost or hidden rat is counted out, never skipped by id;
//   - in the empty cage's scene (M44_empty, the cutscene's own clock), every sample from 0.6 s in to 1 s before the end: who each shot
//     names (P7-181 `SCENE_WANT`: s1 the cage, s2 Haru, s3 Haru, every prisoner left and the cage) inside the frame between the
//     letterbox bars, no rat in the frame under the subtitle box, the lens 0.4 m or more from each one in front of it.
// FAILS on any bad sample, under 200 samples, no cutscene samples, or a run that does not complete.
// Negative control NEZUMI_QUERY=m44framingneg=1 moves the line away from Haru as the scene starts (staging: a respawn 6 m off): the check
// must FAIL on the rats. A still each second of the scene, one at each step's start (sheet_m44_framing).
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]m44framingneg=1/.test(location.search);
const log = [];
const summary = { neg: NEG };
const M = () => D.mission('state');
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const MAN_H = [0.15, 0.5, 1.0, 1.5];
/** A rat in the line walks under the follow camera: never nearer than this. In a pipe the lens rides at a rat's height. */
const RAT_LENS = 0.1;
/** P6-054: a rat hidden for the lens is this near it at most (the rule's 0.19 m show band, a step's movement on top). */
const HIDE_MAX = 0.26;
const HUG = 0.25;
/** Tetsu's empty cage on the trolley (harbor layout `TROLLEY`: x 13.7, z 9.5, top 0.44): the cage's middle and its two ends. */
const CAGE = [
  [13.7, 0.6, 9.5],
  [13.45, 0.55, 9.5],
  [13.95, 0.55, 9.5],
];
const inLens = (q, H) => q && q.on && q.y > H * 0.04 && q.y < H * 0.98;
const inBars = (q, H) => q && q.on && q.y > H * 0.1 && q.y < H * 0.9;
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
D.ui('setting', { path: 'access.subtitles', value: true });
let done = false;
let res = null;
D.autopilot('M44', { timeScale: 4, timeoutMs: 560000 }).then((r) => {
  done = true;
  res = r;
});
const problems = [];
const men = { seen: 0, ids: new Set(), nearest: Infinity };
const rats = { seen: {}, nearest: Infinity, nearestId: null };
const hidden = { samples: 0, nearest: Infinity, farthest: 0, rows: [] };
const per = {};
const scene = { samples: 0, rats: 0, cage: 0, stills: 0, shots: {} };
/** P7-181: who must be inside the bars in each shot of M44_empty: the cage alone (s1), Haru close (s2), everyone (s3). */
const SCENE_WANT = { s1: ['cage'], s2: ['haru'], s3: ['haru', 'rats', 'cage'] };
let samples = 0;
let nextAt = 0;
let negDone = false;
let lastObj = null;
let stillAt = -1;
const hugs = [];
const stills = { steps: [], scene: [] };
let climbSamples = 0;
const t0 = S.clock().t;
let lastT = null;
let subSince = null;
for (let i = 0; i < 400000 && !done; i++) {
  await S.frames(1);
  const st = D.state();
  const m = M();
  if (m.status !== 'running' || !st.player) continue;
  const ui = D.ui('state');
  const cut = ui.cutscene;
  const playing = !!(cut && cut.playing);
  const t = S.clock().t - t0;
  // P6-072: what a bad sample's frame was (sim per frame, how long the subtitle box has been up), quoted in its row.
  const frameDt = lastT === null ? 0 : t - lastT;
  lastT = t;
  if (subRect()) {
    if (subSince === null) subSince = t;
  } else subSince = null;
  const climb = st.player.mode === 'climb';
  if (t < nextAt && !climb) continue;
  if (climb) climbSamples++;
  if (t >= nextAt) nextAt = Math.floor(t / 0.25 + 1e-6) * 0.25 + 0.25;
  const obj = m.objective?.id ?? 'none';
  const ps = (per[obj] = per[obj] || { samples: 0, men: 0, rats: 0 });
  if (NEG && playing && !negDone) {
    negDone = true;
    note('NEG: the line respawned 6 m off, away from the scene');
    D.region('prisoners', { op: 'spawn', rats: Array.from({ length: 8 }, (_, k) => ({ id: `prisoner_${k + 1}`, at: [20 + k * 0.3, 0, 13.5], yaw: 0 })) });
  }
  samples++;
  ps.samples++;
  const p = st.player.pos;
  const line = (D.region('prisoners')?.pups ?? []).filter((q) => q.state !== 'lost');
  const guards = (D.region('aiState') || []).filter((g) => g && g.pos);
  const body = D.region('ratPoints');
  const pts = [[p[0], p[1] + 0.06, p[2]], ...line.map((q) => [q.pos[0], q.pos[1] + 0.05, q.pos[2]]), ...CAGE, ...guards.flatMap((g) => MAN_H.map((h) => [g.pos[0], g.pos[1] + h, g.pos[2]])), body.head, body.back, body.hips];
  const sc = D.region('screenOf', { points: pts });
  if (!sc || !sc.pts) continue;
  const H = sc.h;
  const haru = sc.pts[0];
  const whole = [haru, ...sc.pts.slice(-3)];
  const near = Math.min(...whole.map((b) => b.dist));
  const q = subRect();
  const tag = `${t.toFixed(2)} ${obj}`;
  // P7-181: a scene shot that does not want Haru (the cage alone, `SCENE_WANT`) may leave him out; the lens rule still holds.
  const haruOff = playing && !(SCENE_WANT[String(cut.shot || '').slice(-2)] ?? ['haru']).includes('haru');
  const missed = !haruOff && !whole.every((b) => inLens(b, H)) && !(playing && (cut.shotT ?? 1) < 0.1);
  // A lens against the rat, or a part of him out of it (P6-054: every such sample fails, a lone one too).
  if (missed || near < HUG) {
    const ci = D.region('cameraInfo') || {};
    const why = `[frame ${frameDt.toFixed(3)} s, subtitle ${subSince === null ? 'off' : `up ${(t - subSince).toFixed(2)} s`}, cam pitch ${Number(ci.pitch ?? 0).toFixed(2)} yaw ${Number(ci.yaw ?? 0).toFixed(2)} arm ${Number(ci.length ?? 0).toFixed(2)}]`;
    const row = `${tag} ${near} m ${st.player.mode} at ${p.map((n) => n.toFixed(2))}${missed ? ` out of the lens (${whole.map((b) => (b.on ? (b.y / H).toFixed(2) : 'off')).join(' ')})` : ''} ${why}`;
    hugs.push(row);
    problems.push(`${row}`);
  }
  if (q && haru.on && inRect(q, haru.x, haru.y)) problems.push(`${tag}: the subtitle box is over Haru`);
  line.forEach((r, k) => {
    const s = sc.pts[1 + k];
    if (r.lensHidden) {
      hidden.samples++;
      hidden.nearest = Math.min(hidden.nearest, s.dist);
      hidden.farthest = Math.max(hidden.farthest, s.dist);
      if (hidden.rows.length < 12) hidden.rows.push(`${tag} ${r.id} ${s.dist} m (${r.verb})`);
      if (s.dist > HIDE_MAX) problems.push(`${tag}: ${r.id} is hidden ${s.dist} m from the lens`);
      return;
    }
    if (!inLens(s, H)) return;
    rats.seen[r.id] = (rats.seen[r.id] || 0) + 1;
    ps.rats++;
    if (s.dist < rats.nearest) {
      rats.nearest = s.dist;
      rats.nearestId = `${r.id} at ${tag}`;
    }
    if (s.dist < RAT_LENS) problems.push(`${tag}: ${r.id} is ${s.dist} m from the lens (${r.verb}, ${r.state}) at ${r.pos.map((n) => n.toFixed(2))}`);
  });
  guards.forEach((g, gi) => {
    const base = 1 + line.length + CAGE.length + gi * MAN_H.length;
    const seen = MAN_H.map((_, k) => sc.pts[base + k]).filter((x) => inLens(x, H));
    if (!seen.length) return;
    const dist = Math.min(...seen.map((s) => s.dist));
    men.seen++;
    ps.men++;
    men.ids.add(g.id);
    men.nearest = Math.min(men.nearest, dist);
    if (dist < 0.45) problems.push(`${tag}: ${g.id} is ${dist} m from the lens`);
  });
  if (playing) {
    const tc = cut.t ?? 0;
    const tl = cut.timeline || [];
    const end = tl.length ? tl[tl.length - 1].end : null;
    if (tc >= 0.6 && (end === null || tc <= end - 1)) {
      scene.samples++;
      // P7-181: each shot names who must be inside the bars (`SCENE_WANT`); anyone else may be out of the frame, but one in the
      // lens keeps the lens rule (0.4 m) and the subtitle rule. A shot with no samples fails below.
      const key = String(cut.shot || '').slice(-2);
      const want = SCENE_WANT[key] ?? ['haru', 'rats', 'cage'];
      scene.shots[key] = (scene.shots[key] || 0) + 1;
      if (want.includes('haru') && !inBars(haru, H)) problems.push(`${tag} ${cut.shot}: Haru is outside the bars`);
      if (haru.front && haru.dist < 0.4) problems.push(`${tag} ${cut.shot}: the lens is ${haru.dist} m from Haru`);
      line.forEach((r, k) => {
        const s = sc.pts[1 + k];
        if (!inBars(s, H)) {
          if (want.includes('rats')) problems.push(`${tag} ${cut.shot}: ${r.id} is outside the bars`);
          else if (s.front && s.dist < 0.4) problems.push(`${tag} ${cut.shot}: ${r.id} is ${s.dist} m from the lens`);
        } else {
          scene.rats++;
          if (s.dist < 0.4) problems.push(`${tag} ${cut.shot}: ${r.id} is ${s.dist} m from the lens`);
          if (q && inRect(q, s.x, s.y)) problems.push(`${tag} ${cut.shot}: the subtitle box is over ${r.id}`);
        }
      });
      const cage = sc.pts.slice(1 + line.length, 1 + line.length + CAGE.length);
      if (!cage.every((c) => inBars(c, H))) {
        if (want.includes('cage')) problems.push(`${tag} ${cut.shot}: the empty cage is outside the bars`);
      } else scene.cage++;
      if (scene.stills < 30 && tc - stillAt >= 1) {
        stillAt = tc;
        scene.stills++;
        const name = `m44_framing_scene_${String(scene.stills).padStart(2, '0')}`;
        await S.shot(name);
        stills.scene.push(name);
      }
    }
  } else if (obj !== lastObj && obj !== 'm44_empty') {
    lastObj = obj;
    await S.shot(`m44_framing_${obj}`);
    stills.steps.push(`m44_framing_${obj}`);
  }
}
summary.samples = samples;
summary.perStep = per;
summary.men = { seen: men.seen, ids: [...men.ids], nearest: Number.isFinite(men.nearest) ? +men.nearest.toFixed(2) : null };
summary.rats = { seen: rats.seen, every: Object.keys(rats.seen).length, nearest: Number.isFinite(rats.nearest) ? +rats.nearest.toFixed(2) : null, at: rats.nearestId, hidden: { samples: hidden.samples, nearest: Number.isFinite(hidden.nearest) ? +hidden.nearest.toFixed(3) : null, farthest: +hidden.farthest.toFixed(3), rows: hidden.rows } };
summary.scene = scene;
summary.hugs = hugs;
summary.climbSamples = climbSamples;
const rows = (label, list) => Array.from({ length: Math.ceil(list.length / 6) }, (_, k) => ({ label: k ? '' : label, shots: list.slice(k * 6, k * 6 + 6) }));
summary.sheets = [{ name: 'sheet_m44_framing', title: 'M44 framing: a still at each step and each second of the scene', subtitle: `${samples} samples every 0.25 s, ${problems.length} bad`, rows: [...rows('steps', stills.steps), ...rows('the scene', stills.scene.filter((_, k) => k % 2 === 0))] }];
summary.problems = problems.length;
const sv = D.mission('save');
summary.save = { cheese: sv?.cheese, M44: sv?.missions?.M44 ?? null };
const r0 = D.ui('state').results ?? null;
summary.results = r0 ? { grade: r0.grade, optional: r0.optional, cheese: r0.cheese } : null;
summary.bot = res ? { ok: res.ok, reason: res.reason, detections: res.detections } : null;
note(`framing: ${samples} samples every 0.25 s; per step ${JSON.stringify(per)}`);
note(`rats in the lens by id ${JSON.stringify(rats.seen)}, nearest drawn ${summary.rats.nearest} m (${rats.nearestId}), hidden at the lens ${hidden.samples} samples ${hidden.rows.slice(0, 4).join(', ')}; staff in the lens ${men.seen} samples (${[...men.ids].join(', ')}, nearest ${summary.men.nearest} m); the scene ${JSON.stringify(scene)}; ${problems.length} bad`);
for (const p of problems.slice(0, 14)) note(p);
if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
if (NEG) return { ok: false, reason: 'negative control: the line moved off the scene was not caught', log, summary };
if (hugs.length) return { ok: false, reason: `framing: ${hugs.length} hugs`, log, summary };
if (climbSamples < 12) return { ok: false, reason: `framing: only ${climbSamples} samples on the post`, log, summary };
if (samples < 200) return { ok: false, reason: `framing: only ${samples} samples`, log, summary };
if (scene.samples < 12) return { ok: false, reason: `framing: only ${scene.samples} samples of the scene`, log, summary };
for (const k of Object.keys(SCENE_WANT)) if (!scene.shots[k]) return { ok: false, reason: `framing: no samples in the scene's ${k}`, log, summary };
if (summary.rats.every < 8) return { ok: false, reason: `framing: only ${summary.rats.every} of 8 rats in the lens`, log, summary };
if (!res || !res.ok) return { ok: false, reason: `the bot did not finish: ${res && res.reason}`, log, summary };
return { ok: true, log, summary };
