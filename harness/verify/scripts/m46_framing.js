// P6-026 M46 "Typhoon Warning" framing (page side). The real bot (M46.solution.ts, input only) plays the whole run; this only reads. Every 0.25 s
// of sim time from the first frame to the results, and every frame on a climb or a line:
//   - Haru whole in the lens (feet, head, back, hips) at 0.25 m or more, clear of the subtitle box. No exemption (`summary.hugs` empty);
//   - every man (dock worker, the three Kujo staff), at four heights, moving or still, sampled by position whether or not he was in frame
//     before: a man inside the lens stands 0.45 m or more from it;
//   - every debris piece in the air, by id, from `debris:event` launch to crash: a piece inside the lens stands 0.3 m or more from it (a
//     piece may pass, it may not fill the lens);
//   - Tetsu and the two freed rats, by id: inside the lens 0.1 m or more from it; hidden at the lens only under the rule of `LENS_HIDE`;
//   - the boat (her stern and her mast, by her pull) as a body in the frame of the scene;
//   - in the scene (the cutscene's clock, 0.6 s in to 1 s before the end, each shot from 0.1 s in): both rats are read from their drawn bodies
//     (head, back, rump, the tail's middle and tip: Haru `ratPoints`, Tetsu the cast's `body`, never a mark). `WHOLE`: every point inside the
//     frame's sides and the letterbox bars, none under the subtitle box, the lens 0.3 m or more from each. s1, s2 and s3: both whole. s4: Tetsu
//     whole as he walks off (2 m or more, or the check fails: his `walk` was once dropped), Haru wholly off the frame, so nobody is cut by its
//     edge and the subtitle tilt, which lets go as he leaves a frame, cannot jump the camera (any shot: a fixed quay point may not jump
//     between samples). s5: Haru whole, Tetsu gone. The boat's stern or mast in frame in s1 and s2, her mast in s5.
// FAILS on any bad sample, under 200 samples, no scene samples, or a run that does not complete.
// Negative control NEZUMI_QUERY=m46framingneg=1 plays s2 and s3 with their old cameras (`OLD_S2`, `OLD_S3`, a debug override): Tetsu's rump and tail
// run off the right edge in s2, Haru's off the left in s3. The run must fail on exactly those crops, and says which points.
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
const QUAY_MARK = [44.9, 0, 27];
const POP = 0.06;
// The rope coil by the lip (docks.ts): x, z, its radius plus half a rat. `screenOf` has no occlusion, so the walk's way past it is held by position.
const COIL = [43.0, 26.2, 0.32];
const OLD_S2 = { from: { at: [44.72, 0.15, 25.84], look: { at: [44.98, 0.14, 26.5] }, fov: 46 }, to: { at: [44.75, 0.15, 25.92], look: { at: [44.98, 0.14, 26.5] }, fov: 46 }, ease: 'inOut' };
const OLD_S3 = { from: { at: [45.46, 0.17, 26.12], look: { at: [44.72, 0.12, 26.45] }, fov: 42 }, to: { at: [45.42, 0.17, 26.14], look: { at: [44.72, 0.12, 26.45] }, fov: 42 }, ease: 'inOut' };
if (NEG) {
  D.ui('cutsceneCamera', { shot: 'M46_tetsu_s2', camera: OLD_S2 });
  D.ui('cutsceneCamera', { shot: 'M46_tetsu_s3', camera: OLD_S3 });
}
const inLens = (q, H) => q && q.on && q.y > H * 0.04 && q.y < H * 0.98;
const inBars = (q, H) => q && q.on && q.y > H * 0.1 && q.y < H * 0.9;
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
const WHOLE = (b, W, H) => b.on && b.x > W * 0.01 && b.x < W * 0.99 && b.y > H * 0.1 && b.y < H * 0.9;
const NAMES = ['head', 'back', 'rump', 'tail middle', 'tail tip'];
const bodyPoints = (b) => [b.head, b.back, b.hips, b.tail[b.tail.length >> 1], b.tail[b.tail.length - 1]];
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
const scene = { samples: 0, tetsu: 0, haru: 0, boat: 0, stills: 0, perShot: {} };
const crops = {};
const tetsuAt = {};
let lastMark = null;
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
  const pts = [[p[0], p[1] + 0.06, p[2]], ...line.map((q) => [q.pos[0], q.pos[1] + 0.05, q.pos[2]]), stern, mast, ...pieces.map((c) => c.pos), ...guards.flatMap((g) => MAN_H.map((h) => [g.pos[0], g.pos[1] + h, g.pos[2]])), body.head, body.back, body.hips];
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
    const ci = D.region('cameraInfo') || {};
    const why = `[frame ${frameDt.toFixed(3)} s, subtitle ${subSince === null ? 'off' : `up ${(t - subSince).toFixed(2)} s`}, cam pitch ${Number(ci.pitch ?? 0).toFixed(2)} yaw ${Number(ci.yaw ?? 0).toFixed(2)} arm ${Number(ci.length ?? 0).toFixed(2)}]`;
    const row = `${tag} ${near} m ${st.player.mode} at ${p.map((n) => n.toFixed(2))}${missed ? ` out of the lens (${whole.map((b) => (b.on ? (b.y / H).toFixed(2) : 'off')).join(' ')})` : ''} ${why}`;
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
  const pBase = 3 + line.length;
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
    if (tc >= 0.6 && (end === null || tc <= end - 1) && (cut.shotT ?? 0) >= 0.1) {
      scene.samples++;
      const shot = cut.shot ?? '';
      const W = sc.w;
      const tag2 = `${tag} ${shot}`;
      const cast = (cut.cast?.rats ?? []).find((r) => r.who === 'tetsu');
      const hb = bodyPoints(body);
      const tb = cast ? bodyPoints(cast.body) : [];
      const bs = D.region('screenOf', { points: [...hb, ...tb, QUAY_MARK] });
      const hs = bs.pts.slice(0, hb.length);
      const ts = bs.pts.slice(hb.length, hb.length + tb.length);
      const mark = bs.pts[bs.pts.length - 1];
      if (lastMark && lastMark.shot === shot && Math.abs(mark.y - lastMark.y) > H * POP) problems.push(`${tag2}: the camera jumped ${((mark.y - lastMark.y) / H).toFixed(2)} of the frame between samples`);
      lastMark = { shot, y: mark.y };
      const key = shot.slice(-2);
      const row = (scene.perShot[key] = scene.perShot[key] || { samples: 0, haru: 0, tetsu: 0, haruOff: 0 });
      row.samples++;
      const whole = (name, list) => {
        let good = true;
        list.forEach((b, k) => {
          if (!WHOLE(b, W, H)) {
            good = false;
            const what = `${name} ${NAMES[k]}`;
            crops[`${key} ${what}`] = (crops[`${key} ${what}`] || 0) + 1;
            problems.push(`${tag2}: ${what} is cut by the frame (${(b.x / W).toFixed(2)}, ${(b.y / H).toFixed(2)})`);
          }
          if (b.front && b.dist < SCENE_LENS) problems.push(`${tag2}: the lens is ${b.dist} m from ${name} ${NAMES[k]}`);
          if (q && inRect(q, b.x, b.y)) problems.push(`${tag2}: the subtitle box is over ${name} ${NAMES[k]}`);
        });
        return good;
      };
      if (/s4/.test(shot)) {
        if (hs.some((b) => b.front && b.x > -W * 0.02 && b.x < W * 1.02 && b.y > 0 && b.y < H)) problems.push(`${tag2}: Haru is partly in the frame (he is off it in s4)`);
        else row.haruOff++;
      } else if (whole('Haru', hs)) {
        scene.haru++;
        row.haru++;
      }
      if (/s5/.test(shot)) {
        if (cast) problems.push(`${tag2}: Tetsu is still on stage`);
      } else if (!cast) problems.push(`${tag2}: Tetsu is not on stage`);
      else {
        if (whole('Tetsu', ts)) {
          scene.tetsu++;
          row.tetsu++;
        }
        if (/s4/.test(shot)) {
          tetsuAt.first = tetsuAt.first ?? cast.pos;
          tetsuAt.last = cast.pos;
          const off = Math.hypot(cast.pos[0] - COIL[0], cast.pos[2] - COIL[1]);
          if (off < COIL[2]) problems.push(`${tag2}: Tetsu walks through the rope coil (${off.toFixed(2)} m from its middle)`);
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
      if (scene.stills < 60 && tc - stillAt >= 1) {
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
summary.crops = crops;
summary.tetsuWalk = tetsuAt.first && tetsuAt.last ? +Math.hypot(tetsuAt.last[0] - tetsuAt.first[0], tetsuAt.last[2] - tetsuAt.first[2]).toFixed(2) : null;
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
note(`rats ${JSON.stringify(summary.rats)}; men ${JSON.stringify(summary.men)}; debris ${JSON.stringify(summary.debris)}; scene ${JSON.stringify(scene)}; crops ${JSON.stringify(crops)}; Tetsu walked ${summary.tetsuWalk} m`);
for (const p of problems.slice(0, 14)) note(p);
if (NEG) {
  const caught = Object.keys(crops);
  const tetsu = caught.filter((k) => /^s2 Tetsu (rump|tail)/.test(k));
  const haru = caught.filter((k) => /^s3 Haru (rump|tail|back)/.test(k));
  const other = caught.filter((k) => !tetsu.includes(k) && !haru.includes(k));
  if (!tetsu.length || !haru.length) return { ok: false, reason: `negative control NOT CAUGHT: the old s2 and s3 framing should crop Tetsu and Haru, crops ${JSON.stringify(crops)}`, log, summary };
  return { ok: false, reason: `framing (negative control caught): the old cameras crop ${tetsu.map((k) => `${k} ${crops[k]} samples`).join(', ')}; ${haru.map((k) => `${k} ${crops[k]} samples`).join(', ')}${other.length ? `; also ${other.join(', ')}` : ''}. ${problems[0]}`, log, summary };
}
if (problems.length) return { ok: false, reason: `framing: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
if (!res || !res.ok) return { ok: false, reason: `the bot did not finish: ${res && res.reason}; ${JSON.stringify(falls.slice(-5))}`, log, summary };
if (samples < 200) return { ok: false, reason: `framing: only ${samples} samples`, log, summary };
if (scene.samples < 12 || scene.tetsu < 8 || scene.haru < 8 || scene.boat < 8) return { ok: false, reason: `framing: scene ${JSON.stringify(scene)}`, log, summary };
for (const k of ['s1', 's2', 's3', 's4', 's5']) if (!scene.perShot[k]?.samples) return { ok: false, reason: `framing: no scene samples in ${k}`, log, summary };
if (!(summary.tetsuWalk >= 2)) return { ok: false, reason: `framing: Tetsu walked only ${summary.tetsuWalk} m in s4`, log, summary };
if (Object.keys(rats.seen).length < 3) return { ok: false, reason: `framing: only ${Object.keys(rats.seen).length} of 3 rats in the lens`, log, summary };
if (!res || !res.ok) return { ok: false, reason: `the bot did not finish: ${res && res.reason}; ${JSON.stringify(summary.falls.slice(-5))}`, log, summary };
return { ok: true, log, summary };
