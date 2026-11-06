// P6-026 M46 "Typhoon Warning" framing (page side). The real bot (M46.solution.ts, input only) plays the whole run; this only reads. Every 0.25 s
// of sim time from the first frame to the results, and every frame on a climb or a line:
//   - Haru whole in the lens (feet, head, back, hips) at 0.25 m or more, clear of the subtitle box. No exemption (`summary.hugs` empty);
//   - every man (dock worker, the three Kujo staff), at four heights, moving or still, sampled by position whether or not he was in frame
//     before: a man inside the lens stands 0.45 m or more from it;
//   - every debris piece in the air, by id, from `debris:event` launch to crash: a piece inside the lens stands 0.3 m or more from it (a
//     piece may pass, it may not fill the lens);
//   - Tetsu and the two freed rats, by id: inside the lens 0.1 m or more from it; hidden at the lens only under the rule of `LENS_HIDE`;
//   - the boat (her stern and her mast, by her pull) as a body in the frame of the scene;
//   - in the scene (the cutscene's clock, 0.6 s in to 1 s before the end): Haru inside the bars, Tetsu inside the bars while on stage (he
//     leaves in s4), the boat's stern point inside the bars in shots s1 to s3 and her mast in s5, nobody under the subtitle box, the lens 0.3 m
//     or more from each rat.
// FAILS on any bad sample, under 200 samples, no scene samples, or a run that does not complete.
// Tetsu in the scene is read at his cutscene mark (`TETSU`, data.ts TETSU_END), not from the cast's body: s4 and s5 do not test him (he walks off).
// Negative control NEZUMI_QUERY=m46framingneg=1 reads that mark 6 m along the quay (out of every shot): the Tetsu samples must fail.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]m46framingneg=1/.test(location.search);
const log = [];
const summary = { neg: NEG };
const M = () => D.mission('state');
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const MAN_H = [0.15, 0.5, 1.0, 1.5];
const RAT_LENS = 0.1;
const HIDE_MAX = 0.26;
const HUG = 0.25;
const DEBRIS_LENS = 0.3;
const SCENE_LENS = 0.3;
const TETSU = NEG ? [50.72, 0.08, 26.42] : [44.72, 0.08, 26.42];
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
D.autopilot('M46', { timeScale: 4, timeoutMs: 560000 }).then((r) => {
  done = true;
  res = r;
});
const problems = [];
const men = { seen: 0, ids: new Set(), nearest: Infinity };
const rats = { seen: {}, nearest: Infinity, at: null };
const hidden = { samples: 0, farthest: 0 };
const debris = { seen: new Set(), nearest: Infinity, samples: 0 };
const air = new Map();
const keep = new Set();
const per = {};
const scene = { samples: 0, tetsu: 0, boat: 0, stills: 0 };
const hugs = [];
const stills = { steps: [], scene: [] };
let samples = 0;
let nextAt = 0;
let lastObj = null;
let stillAt = -1;
let lineSamples = 0;
const falls = [];
const fallKeys = new Set();
const harvest = () => {
  for (const e of D.events()) {
    if (e.type === 'player:blown_off' || e.type === 'player:hurt' || e.type === 'player:gust' || (e.type === 'player:mode' && e.data.from === 'balance')) {
      const k = `${e.type}:${e.t}`;
      if (!fallKeys.has(k)) {
        fallKeys.add(k);
        falls.push({ t: +e.t.toFixed(2), type: e.type, ...e.data });
      }
    }
    if (e.type !== 'debris:event') continue;
    const k = `${e.data.id}:${e.data.what}:${e.t}`;
    if (keep.has(k)) continue;
    keep.add(k);
    if (e.data.what === 'launch') air.set(e.data.id, { at: e.t, pos: e.data.pos, dir: e.data.dir });
    else if (e.data.what !== 'telegraph') air.delete(e.data.id);
  }
};
const t0 = S.clock().t;
for (let i = 0; i < 400000 && !done; i++) {
  await S.frames(1);
  const st = D.state();
  const m = M();
  if (m.status !== 'running' || !st.player) continue;
  const ui = D.ui('state');
  const cut = ui.cutscene;
  const playing = !!(cut && cut.playing);
  const t = S.clock().t - t0;
  const close = st.player.mode === 'climb' || st.player.mode === 'balance';
  if (t < nextAt && !close) continue;
  if (close) lineSamples++;
  if (t >= nextAt) nextAt = Math.floor(t / 0.25 + 1e-6) * 0.25 + 0.25;
  harvest();
  const obj = m.objective?.id ?? 'none';
  const ps = (per[obj] = per[obj] || { samples: 0, men: 0, rats: 0, debris: 0 });
  samples++;
  ps.samples++;
  const p = st.player.pos;
  const line = (D.region('prisoners')?.pups ?? []).filter((q) => q.state !== 'lost');
  const guards = (D.region('aiState') || []).filter((g) => g && g.pos);
  const body = D.region('ratPoints');
  const pieces = [...air.entries()].map(([id, a]) => ({ id, pos: [a.pos[0] + a.dir[0] * 6 * (S.clock().t - a.at), a.pos[1], a.pos[2] + a.dir[1] * 6 * (S.clock().t - a.at)] }));
  const boat = D.region('boat');
  const pull = boat?.pull ?? 0;
  const stern = [44.1, 0.9, 28.2 + pull];
  const mast = [44, 6.0, 34 + pull];
  const pts = [[p[0], p[1] + 0.06, p[2]], ...line.map((q) => [q.pos[0], q.pos[1] + 0.05, q.pos[2]]), stern, mast, TETSU, ...pieces.map((c) => c.pos), ...guards.flatMap((g) => MAN_H.map((h) => [g.pos[0], g.pos[1] + h, g.pos[2]])), body.head, body.back, body.hips];
  const sc = D.region('screenOf', { points: pts });
  if (!sc || !sc.pts) continue;
  const H = sc.h;
  const haru = sc.pts[0];
  const whole = [haru, ...sc.pts.slice(-3)];
  const near = Math.min(...whole.map((b) => b.dist));
  const q = subRect();
  const tag = `${t.toFixed(2)} ${obj}`;
  const missed = !whole.every((b) => inLens(b, H)) && !(playing && (cut.shotT ?? 1) < 0.1);
  if (!playing && (missed || near < HUG)) {
    const row = `${tag} ${near} m ${st.player.mode} at ${p.map((n) => n.toFixed(2))}${missed ? ` out of the lens (${whole.map((b) => (b.on ? (b.y / H).toFixed(2) : 'off')).join(' ')})` : ''}`;
    hugs.push(row);
    problems.push(row);
  }
  if (q && haru.on && inRect(q, haru.x, haru.y)) problems.push(`${tag}: the subtitle box is over Haru`);
  line.forEach((r, k) => {
    const s = sc.pts[1 + k];
    if (r.lensHidden) {
      hidden.samples++;
      hidden.farthest = Math.max(hidden.farthest, s.dist);
      if (s.dist > HIDE_MAX) problems.push(`${tag}: ${r.id} is hidden ${s.dist} m from the lens`);
      return;
    }
    if (!inLens(s, H)) return;
    rats.seen[r.id] = (rats.seen[r.id] || 0) + 1;
    ps.rats++;
    if (s.dist < rats.nearest) {
      rats.nearest = s.dist;
      rats.at = `${r.id} at ${tag}`;
    }
    if (s.dist < RAT_LENS) problems.push(`${tag}: ${r.id} is ${s.dist} m from the lens (${r.verb}, ${r.state})`);
  });
  const bStern = sc.pts[1 + line.length];
  const bMast = sc.pts[2 + line.length];
  const bTetsu = sc.pts[3 + line.length];
  const pBase = 4 + line.length;
  pieces.forEach((c, k) => {
    const s = sc.pts[pBase + k];
    if (!inLens(s, H)) return;
    debris.seen.add(c.id);
    debris.samples++;
    ps.debris++;
    debris.nearest = Math.min(debris.nearest, s.dist);
    if (s.dist < DEBRIS_LENS) problems.push(`${tag}: debris ${c.id} is ${s.dist} m from the lens`);
  });
  const gBase = pBase + pieces.length;
  guards.forEach((g, gi) => {
    const base = gBase + gi * MAN_H.length;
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
      const shot = cut.shot ?? '';
      if (!inBars(haru, H) && !/s4/.test(shot) && !/s3/.test(shot)) problems.push(`${tag} ${shot}: Haru is outside the bars`);
      if (haru.on && haru.dist < SCENE_LENS) problems.push(`${tag} ${shot}: the lens is ${haru.dist} m from Haru`);
      if (/s1|s2|s3/.test(shot)) {
        if (!inBars(bTetsu, H)) problems.push(`${tag} ${shot}: Tetsu is outside the bars`);
        else {
          scene.tetsu++;
          if (bTetsu.dist < SCENE_LENS) problems.push(`${tag} ${shot}: the lens is ${bTetsu.dist} m from Tetsu`);
          if (q && inRect(q, bTetsu.x, bTetsu.y)) problems.push(`${tag} ${shot}: the subtitle box is over Tetsu`);
        }
      }
      if (/s1|s2/.test(shot)) {
        if (bStern.on || bMast.on) scene.boat++;
        else problems.push(`${tag} ${shot}: the boat is out of the frame`);
      }
      if (/s5/.test(shot)) {
        if (bMast.on) scene.boat++;
        else problems.push(`${tag} ${shot}: the boat is out of the frame`);
      }
      if (scene.stills < 30 && tc - stillAt >= 1) {
        stillAt = tc;
        scene.stills++;
        const name = `m46_framing_scene_${String(scene.stills).padStart(2, '0')}`;
        await S.shot(name);
        stills.scene.push(name);
      }
    }
  } else if (obj !== lastObj && obj !== 'm46_cut') {
    lastObj = obj;
    await S.shot(`m46_framing_${obj}`);
    stills.steps.push(`m46_framing_${obj}`);
  }
}
summary.samples = samples;
summary.perStep = per;
summary.men = { seen: men.seen, ids: [...men.ids], nearest: Number.isFinite(men.nearest) ? +men.nearest.toFixed(2) : null };
summary.rats = { seen: rats.seen, nearest: Number.isFinite(rats.nearest) ? +rats.nearest.toFixed(2) : null, at: rats.at, hidden };
summary.debris = { pieces: debris.seen.size, samples: debris.samples, nearest: Number.isFinite(debris.nearest) ? +debris.nearest.toFixed(2) : null };
summary.scene = scene;
summary.hugs = hugs;
summary.falls = falls.slice(-14);
summary.lineSamples = lineSamples;
const rows = (label, list) => Array.from({ length: Math.ceil(list.length / 6) }, (_, k) => ({ label: k ? '' : label, shots: list.slice(k * 6, k * 6 + 6) }));
summary.sheets = [{ name: 'sheet_m46_framing', title: 'M46 framing: a still at each step and each second of the scene', subtitle: `${samples} samples every 0.25 s, ${problems.length} bad`, rows: [...rows('steps', stills.steps), ...rows('scene', stills.scene)] }];
summary.problems = problems.length;
const sv = D.mission('save');
summary.save = { cheese: sv?.cheese, M46: sv?.missions?.M46 ?? null };
summary.bot = res ? { ok: res.ok, reason: res.reason, detections: res.detections } : null;
note(`framing: ${samples} samples; per step ${JSON.stringify(per)}`);
note(`rats ${JSON.stringify(summary.rats)}; men ${JSON.stringify(summary.men)}; debris ${JSON.stringify(summary.debris)}; scene ${JSON.stringify(scene)}`);
for (const p of problems.slice(0, 14)) note(p);
if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
if (NEG) return { ok: false, reason: 'negative control: Tetsu off his mark was not caught', log, summary };
if (!res || !res.ok) return { ok: false, reason: `the bot did not finish: ${res && res.reason}; ${JSON.stringify(falls.slice(-5))}`, log, summary };
if (samples < 200) return { ok: false, reason: `framing: only ${samples} samples`, log, summary };
if (scene.samples < 12 || scene.tetsu < 8 || scene.boat < 8) return { ok: false, reason: `framing: scene ${JSON.stringify(scene)}`, log, summary };
if (Object.keys(rats.seen).length < 3) return { ok: false, reason: `framing: only ${Object.keys(rats.seen).length} of 3 rats in the lens`, log, summary };
if (!res || !res.ok) return { ok: false, reason: `the bot did not finish: ${res && res.reason}; ${JSON.stringify(summary.falls.slice(-5))}`, log, summary };
return { ok: true, log, summary };
