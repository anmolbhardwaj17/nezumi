// P7-190 the Chapter 1 and 2 outros (src/data/cutscenes/<Mxx>_outro.json, each mission's last objective), page side.
// P7-180: the Chapter 3 to 5 outros too, by the page query `outroset=ch35` (scenario outro_ch35): M22, M23, M26, M27, M31,
// M33, M35, M43. Karasu (M22) is a crow, not a cast rat: she is read from the region's crows (`region('crows')`) as a
// column of five points over her feet and judged like a rat (`extra`).
// For each of M01, M02, M04, M05, M11, M17 and M18 (set ch12, the default): the mission starts at a late checkpoint, the steps before the outro are forced
// done (debug.mission('complete'): the route is each mission's bot run's job; M02 travels down the floor drain to the den), and
// the outro plays as the mission's own last objective, to its end and the results (the fade to results, no other screen).
// Every 0.25 s of the outro's own clock (0.6 s in to 1 s before the end, each shot from 0.1 s in, so the fades are left out),
// with subtitles on, every rat in the scene is read from its drawn body (head, back, hips, the tail's middle and tip: Haru
// `ratPoints`, each cast rat the cast's `body`):
//   - nobody is cut by the frame: each rat is whole (every point inside the sides and the letterbox bars) or wholly out;
//   - the lens stands 0.25 m or more from every drawn point of a rat in the frame, and the subtitle box covers none of them;
//   - the speaker of the line on screen, when on stage (Haru or a cast rat: handler lines are off screen by design), is whole;
//   - `WANT` names who must be whole in each shot (the two shot, the close, the closing shot that shows the result).
//   - P7-435: `inset` lines (an off screen speaker shown in an inset card, M22's Ginko): while one is on screen the card is
//     shown, whole inside the picture between the bars, clear of the subtitle box, and over no point of a rat on stage; a
//     case whose inset line plays gets an extra still `outro_<mxx>_inset` 0.8 s into the line.
// Stills: each shot 1.2 s in, and the closing shot again 1.2 s before its end (sheet_outro_ch12, four a mission; M22 five).
// FAILS on any bad sample, a shot with no samples, an outro that does not play on the last objective, or no results after it.
// Negative control NEZUMI_QUERY=outroneg=1: the set's first case only (ch12: M01; ch35: the NEG case), s1 with a camera
// swung off the pair (`NEG`, a debug override): a rat is cut by the frame's edge. The run must fail on that crop and name it.
// P7-191: `outroneg=<Mxx>` (M11, M27, M50) runs that case alone with its own swung s1 camera (`neg` on the case).
// P7-191: M50's Karasu talk (`cut` M50_karasu on the talk m50_nest, `talk`: Haru stands at the anchor and presses interact) is
// judged here too (`midway`: the mission goes on to the story cut, so no results are awaited).
const D = window.__nezumi.debug;
const S = window.__sim;
const NEGQ = (location.search.match(/[?&]outroneg=(\w+)/) || [])[1] || null;
const NEG = !!NEGQ;
const SET = (location.search.match(/[?&]outroset=(\w+)/) || [])[1] || 'ch12';
// P7-435: a phone page (scenario outro_m22_phone, 844 x 390) names its stills outro_phone_<mxx>_*.
const PHONE = innerWidth < 900 ? '_phone' : '';
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const cut = () => D.ui('state').cutscene;
const ctx = () => `${M().id} ${M().status} ${M().objective?.id} | ${D.state().region} | cut ${cut().playing ? `${cut().shot} ${cut().shotT}` : 'none'} | ${D.ui('state').screen}`;
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const LENS = 0.25;
const OUTRO_MAX = 20;
// The outros held to OUTRO_MAX (P7-210, P7-211): all 15.
const CAPPED = ['M01', 'M02', 'M04', 'M05', 'M11', 'M17', 'M18', 'M22', 'M23', 'M26', 'M27', 'M31', 'M33', 'M35', 'M43'];
const NAMES = ['head', 'back', 'hips', 'tail middle', 'tail tip'];
const pointsOf = (b) => [b.head, b.back, b.hips, b.tail[b.tail.length >> 1], b.tail[b.tail.length - 1]];
const WHOLE = (b, W, H) => b.on && b.x > W * 0.01 && b.x < W * 0.99 && b.y > H * 0.1 && b.y < H * 0.9;
const SEEN = (b, W, H) => b.front && b.x > -W * 0.01 && b.x < W * 1.01 && b.y > H * 0.09 && b.y < H * 0.91;
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;

// checkpoint: 1 based; via: a link to travel once the steps are done (the outro's region); WANT: who is whole in each shot;
// end: the outro's objective id (default <mxx>_end); extra: actors that are not rats, as named columns of five points.
const KARASU = () => {
  const c = ((D.region('crows') || {}).crows || []).find((k) => k && k.id === 'karasu');
  const p = c && (c.pos || c.position);
  if (!p) return [];
  return [{ who: 'karasu', pts: [0.03, 0.1, 0.17, 0.24, 0.3].map((h) => [p[0], p[1] + h, p[2]]) }];
};
const CH35 = [
  { m: 'M22', checkpoint: 3, extra: KARASU, want: { s1: ['haru', 'karasu'], s2: ['haru'], s3: ['karasu'], s4: ['haru'] }, inset: ['M22_310'] },
  { m: 'M23', checkpoint: 4, via: 'roof_eaves', want: { s1: ['haru'], s2: ['haru'], s3: ['haru'] } },
  { m: 'M26', checkpoint: 2, want: { s1: ['haru'], s2: ['haru'], s3: ['haru'] } },
  // P7-191: s1 over Denki's shoulder at Haru, s2 Haru close (Denki out of frame), s3 the pair from the lane's north end.
  { m: 'M27', checkpoint: 4, want: { s1: ['haru', 'denki'], s2: ['haru'], s3: ['haru', 'denki'] }, neg: { who: ['haru', 'denki'], camera: { from: { at: [36.45, 0.14, 13.2], look: { at: [36.05, 0.08, 12.6] }, fov: 42 }, to: { at: [36.44, 0.135, 13.14], look: { at: [36.05, 0.08, 12.6] }, fov: 40 }, ease: 'inOut' } } },
  { m: 'M31', checkpoint: 2, want: { s1: ['haru'], s2: ['haru'], s3: ['haru'] } },
  { m: 'M33', checkpoint: 3, want: { s1: ['haru'], s2: ['haru'], s3: ['haru'] } },
  { m: 'M35', checkpoint: 3, want: { s1: ['haru'], s2: ['haru'], s3: ['haru'] } },
  { m: 'M43', checkpoint: 2, end: 'm43_talk', want: { s1: ['haru', 'tetsu'], s2: ['haru', 'tetsu'], s3: ['haru', 'tetsu'] } },
  // P7-191: the M50 Karasu talk staged as a cutscene (the M22 spot): the two-shot, Haru close, Karasu close, the closing shot.
  { m: 'M50', checkpoint: 3, cut: 'M50_karasu', end: 'm50_nest', talk: 'karasu_nest', midway: true, extra: KARASU, want: { s1: ['haru', 'karasu'], s2: ['haru'], s3: ['karasu'], s4: ['haru'] }, neg: { who: ['haru', 'karasu'], camera: { from: { at: [13.15, 1.0, 12.2], look: { at: [13.75, 1.28, 11.0] }, fov: 60 }, to: { at: [13.24, 1.0, 12.15], look: { at: [13.75, 1.28, 11.0] }, fov: 58 }, ease: 'inOut' } } },
];
// The ch35 negative control: M43 s1's lens swung toward the room (off the cage): Tetsu and Haru are cut or out.
const NEG_CH35 = { from: { at: [23.374, 0.85, 4.816], look: { at: [24.26, 0.68, 5.25] }, fov: 50 }, to: { at: [23.255, 0.85, 4.837], look: { at: [24.26, 0.68, 5.25] }, fov: 49 }, ease: 'inOut' };
const CH12 = [
  { m: 'M01', checkpoint: 3, want: { s1: ['haru', 'ginko'], s2: ['haru', 'ginko'], s3: ['haru', 'ginko'] } },
  { m: 'M02', checkpoint: 3, via: 'floor_drain', want: { s1: ['haru', 'miso'], s2: ['miso'], s3: ['haru', 'miso'] } },
  { m: 'M04', checkpoint: 3, want: { s1: ['haru', 'ginko'], s2: ['haru', 'tetsu'], s3: ['haru', 'ginko', 'tetsu'] } },
  { m: 'M05', checkpoint: 2, want: { s1: ['haru', 'denki'], s2: ['denki'], s3: ['haru'] } },
  // P7-191: s1 Haru from the front with the corridor behind him, s2 close in profile, s3 he walks off to the back exit.
  { m: 'M11', checkpoint: 3, want: { s1: ['haru'], s2: ['haru'], s3: ['haru'] }, neg: { who: ['haru'], camera: { from: { at: [14.86, 0.13, 11.62], look: { at: [15.45, 0.08, 11.1] }, fov: 50 }, to: { at: [14.87, 0.12, 11.52], look: { at: [15.45, 0.08, 11.1] }, fov: 46 }, ease: 'inOut' } } },
  { m: 'M17', checkpoint: 2, want: { s1: ['haru'], s2: ['haru'], s3: ['haru'] } },
  { m: 'M18', checkpoint: 4, want: { s1: ['haru', 'denki'], s2: ['denki'], s3: ['haru'] } },
];
const SETS = {
  ch12: { cases: CH12, sheet: 'sheet_outro_ch12', title: 'Chapter 1 and 2 outros', neg: { m: 'M01', who: ['ginko', 'haru'], camera: { from: { at: [3.2, 0.22, -1.6], look: { at: [3.2, 0.08, -0.75] }, fov: 50 }, to: { at: [3.19, 0.22, -1.7], look: { at: [3.2, 0.08, -0.75] }, fov: 49 }, ease: 'inOut' } } },
  ch35: { cases: CH35, sheet: 'sheet_outro_ch35', title: 'Chapter 3 to 5 outros', neg: { m: 'M43', who: ['tetsu', 'haru'], camera: NEG_CH35 } },
};
const PICK0 = SETS[SET] || SETS.ch12;
// P7-191: a case's own negative control (`outroneg=M27`): that case alone, in whichever set it is.
const NEGCASE = NEGQ && NEGQ !== '1' ? [...CH12, ...CH35].find((c) => c.m === NEGQ && c.neg) : null;
const PICK = NEGCASE ? { ...PICK0, neg: { m: NEGCASE.m, ...NEGCASE.neg } } : PICK0;
const cutOf = (c) => c.cut || `${c.m}_outro`;
const CASES = NEG ? (NEGCASE ? [NEGCASE] : PICK.cases.filter((c) => c.m === PICK.neg.m)) : PICK.cases;
const NEG_SHOT = `${NEGCASE ? cutOf(NEGCASE) : `${PICK.neg.m}_outro`}_s1`;
if (NEG) D.ui('cutsceneCamera', { shot: NEG_SHOT, camera: PICK.neg.camera });
// Tuning aids (not used by the scenario): `outroonly=M05,M11` in the page query runs only those cases; `window.__outroCams` ({shot id: camera})
// plays those shots with those cameras (the debug override), so framing can be tried without a rebuild.
const ONLY = ((location.search.match(/[?&]outroonly=([M\d,]+)/) || [])[1] || '').split(',').filter(Boolean);
for (const [shot, camera] of Object.entries(window.__outroCams || {})) D.ui('cutsceneCamera', { shot, camera });

const problems = [];
const crops = {};
const per = {};
const stills = {};
D.ui('setting', { path: 'access.subtitles', value: true });

async function stage(c) {
  await D.startMission(c.m, { checkpoint: c.checkpoint });
  await until(`${c.m} running`, () => M().id === c.m && M().status === 'running' && D.state().player, 30, { wallMs: 90000 });
  await S.waitSim(0.5);
  const outro = cutOf(c);
  for (let k = 0; k < 20; k++) {
    const o = M().objective;
    if (!o || M().status !== 'running') break;
    if (o.type === 'cutscene') break;
    if (c.talk && o.id === c.end) {
      // P7-191: a talk staged as a cutscene: Haru at the talk's spot, then interact (as the bot does).
      const a = D.region('anchorPos', { name: c.talk });
      D.region('cameraPlace', { feet: [a[0], a[1], a[2]], yaw: 0 });
      await S.frames(30);
      await S.waitSim(0.5);
      await S.press('interact');
      break;
    }
    if (c.via && o.region && o.region !== D.state().region) {
      // A forced deliver leaves the scrap in the rat's teeth (a real run drops it in the drain): put it down first.
      if (D.state().player?.carrying) {
        await S.press('interact');
        await S.waitSim(0.5);
      }
      note(`${c.m}: travel ${c.via} to ${o.region}`);
      await D.region('travel', { via: c.via });
      await until(`${c.m} in ${o.region}`, () => D.state().region === o.region && D.ui('transition')?.phase !== 'loading', 30, { wallMs: 90000 });
      await S.waitSim(0.5);
      continue;
    }
    D.mission('complete', { id: o.id });
    await until(`${c.m} past ${o.id}`, () => M().objective?.id !== o.id || M().status !== 'running', 30, { wallMs: 90000 });
  }
  await until(`${outro} to play`, () => cut().playing && cut().id === outro, 40, { wallMs: 120000 });
  const endId = c.end || `${c.m.toLowerCase()}_end`;
  if (M().objective?.id !== endId) problems.push(`${c.m}: the outro plays on ${M().objective?.id}, not ${endId}`);
}

async function watch(c) {
  const outro = cutOf(c);
  const row = (per[c.m] = { samples: 0, shots: {}, cast: [] });
  const shotNames = (stills[c.m] = []);
  const t0 = S.clock().t;
  let nextAt = 0;
  const took = new Set();
  let speaker = null;
  let lineId = null;
  let lineT = 0;
  let insetSeen = 0;
  let lastLineT = -1;
  while (cut().playing && cut().id === outro) {
    await S.frames(1);
    const cs = cut();
    if (!cs.playing) break;
    for (const e of D.events()) {
      if (e.type !== 'dialogue:line' || e.t < t0 || e.t <= lastLineT) continue;
      lastLineT = e.t;
      speaker = e.data.offscreen || e.data.away ? null : e.data.speaker;
      lineId = e.data.line || null;
      lineT = e.t;
    }
    const insetOn = !!(c.inset && lineId && c.inset.includes(lineId));
    if (insetOn && !took.has('inset') && S.clock().t - lineT >= 0.8) {
      took.add('inset');
      const name = `outro${PHONE}_${c.m.toLowerCase()}_inset`;
      await S.shot(name);
      shotNames.push(name);
    }
    row.log = cs.shots;
    const tc = cs.t ?? 0;
    const tl = cs.timeline || [];
    const end = tl.length ? tl[tl.length - 1].end : null;
    const shot = cs.shot ?? '';
    const key = shot.slice(-2);
    const sh = tl.find((s) => s.id === shot);
    const st = cs.shotT ?? 0;
    // Stills: 1.2 s into each shot, and 1.2 s before the closing shot's end.
    if (!took.has(shot) && st >= 1.2) {
      took.add(shot);
      const name = `outro${PHONE}_${c.m.toLowerCase()}_${key}`;
      await S.shot(name);
      shotNames.push(name);
    }
    // P7-181: the closing shot is the last of the timeline (M22 has four).
    const lastKey = tl.length ? String(tl[tl.length - 1].id).slice(-2) : 's3';
    if (key === lastKey && sh && !took.has('end') && tc >= sh.end - 1.2) {
      took.add('end');
      const name = `outro${PHONE}_${c.m.toLowerCase()}_${lastKey}_end`;
      await S.shot(name);
      shotNames.push(name);
    }
    if (tc < nextAt) continue;
    nextAt = Math.floor(tc / 0.25 + 1e-6) * 0.25 + 0.25;
    if (tc < 0.6 || (end !== null && tc > end - 1) || st < 0.1) continue;
    const body = D.region('ratPoints');
    const rats = [{ who: 'haru', pts: pointsOf(body) }, ...(cs.cast?.rats ?? []).map((r) => ({ who: r.who, pts: pointsOf(r.body) })), ...(c.extra ? c.extra() : [])];
    for (const r of rats) if (!row.cast.includes(r.who)) row.cast.push(r.who);
    const sc = D.region('screenOf', { points: rats.flatMap((r) => r.pts) });
    if (!sc || !sc.pts) continue;
    const W = sc.w;
    const H = sc.h;
    const q = subRect();
    row.samples++;
    if (!row.shots[key]) {
      const ci = D.region('cameraInfo') || {};
      note(`${c.m} ${key} starts: haru ${JSON.stringify(body.feet)}, cast ${JSON.stringify((cs.cast?.rats ?? []).map((r) => [r.who, r.pos, r.worn]))}, carrying ${D.state().player?.carrying ?? 'none'}, camera ${JSON.stringify(ci.pos ?? ci.position ?? null)}`);
    }
    const sr = (row.shots[key] = row.shots[key] || { samples: 0, whole: {} });
    sr.samples++;
    const tag = `${c.m} ${key} t ${tc.toFixed(2)}`;
    const state = {};
    rats.forEach((r, i) => {
      const ps = sc.pts.slice(i * 5, i * 5 + 5);
      const whole = ps.every((b) => WHOLE(b, W, H));
      const seen = ps.some((b) => SEEN(b, W, H));
      state[r.who] = whole ? 'whole' : seen ? 'cut' : 'out';
      if (whole) sr.whole[r.who] = (sr.whole[r.who] || 0) + 1;
      if (state[r.who] === 'cut') {
        const bad = ps.map((b, k) => (WHOLE(b, W, H) ? null : `${NAMES[k]} (${(b.x / W).toFixed(2)}, ${(b.y / H).toFixed(2)})`)).filter(Boolean);
        crops[`${c.m} ${key} ${r.who}`] = (crops[`${c.m} ${key} ${r.who}`] || 0) + 1;
        problems.push(`${tag}: ${r.who} is cut by the frame: ${bad.join(', ')}`);
      }
      if (state[r.who] !== 'out') {
        ps.forEach((b, k) => {
          if (b.front && b.dist < LENS) problems.push(`${tag}: the lens is ${b.dist} m from ${r.who}'s ${NAMES[k]}`);
          if (q && b.on && inRect(q, b.x, b.y)) problems.push(`${tag}: the subtitle box is over ${r.who}'s ${NAMES[k]}`);
        });
      }
    });
    for (const who of c.want[key] ?? []) {
      if (!(who in state)) problems.push(`${tag}: ${who} is not on stage`);
      else if (state[who] !== 'whole') problems.push(`${tag}: ${who} is not whole in the frame (${state[who]})`);
    }
    if (q && speaker && speaker in state && state[speaker] !== 'whole') problems.push(`${tag}: the speaker ${speaker} is ${state[speaker]} while the line is on screen`);
    // P7-435: the inset card of the off screen speaker (from 0.4 s into her line: its fade in).
    if (insetOn && q && S.clock().t - lineT >= 0.4) {
      const ins = cs.view && cs.view.inset;
      const rc = ins && ins.rect;
      if (!ins || !ins.shown || !rc) problems.push(`${tag}: no inset card while ${lineId} is on screen (${JSON.stringify(ins)})`);
      else {
        insetSeen++;
        if (rc[0] < 0 || rc[2] > W || rc[1] < H * 0.1 - 1 || rc[3] > H * 0.9 + 1) problems.push(`${tag}: the inset card is not whole inside the picture: ${JSON.stringify(rc)}`);
        if (q && rc[0] < q.right && rc[2] > q.left && rc[1] < q.bottom && rc[3] > q.top) problems.push(`${tag}: the inset card overlaps the subtitle box`);
        if (rc[3] - rc[1] < 110) problems.push(`${tag}: the inset card is ${rc[3] - rc[1]} px tall (under 110)`);
        rats.forEach((r, i) => {
          if (state[r.who] === 'out') return;
          sc.pts.slice(i * 5, i * 5 + 5).forEach((b, k) => {
            if (b.on && b.x > rc[0] && b.x < rc[2] && b.y > rc[1] && b.y < rc[3]) problems.push(`${tag}: the inset card is over ${r.who}'s ${NAMES[k]}`);
          });
        });
      }
    }
  }
  if (c.inset && D.events().some((e) => e.type === 'dialogue:line' && e.t >= t0 && c.inset.includes(e.data.line))) {
    note(`${c.m} inset card on ${insetSeen} samples`);
    if (insetSeen < 4) problems.push(`${c.m}: the inset card was judged on ${insetSeen} samples only`);
  }
  note(`${c.m} shot log ${JSON.stringify(row.log)}`);
  for (const s of row.log || []) if (s.fallback && s.fallback !== 'none') problems.push(`${c.m}: ${s.id} camera fell back (${s.fallback})`);
  for (const k of new Set(['s1', 's2', 's3', ...Object.keys(c.want)])) if (!row.shots[k]?.samples) problems.push(`${c.m}: no samples in ${k}`);
  const ends = D.events().filter((e) => e.type === 'cutscene:end' && e.t >= t0 && e.data.id === outro);
  // P7-210: the outro's length, from its cutscene:start to its cutscene:end (sim seconds): every capped outro must be at most OUTRO_MAX, the 8 to 20 s target.
  const starts = D.events().filter((e) => e.type === 'cutscene:start' && e.t <= t0 + 0.5 && e.data.id === outro);
  if (starts.length && ends.length) {
    row.len = +(ends[0].t - starts[starts.length - 1].t).toFixed(1);
    note(`${c.m} outro length ${row.len} s`);
    if (row.len > OUTRO_MAX && CAPPED.includes(c.m) && !ends[0].data.skipped) problems.push(`${c.m}: the outro runs ${row.len} s, over ${OUTRO_MAX} s`);
  } else problems.push(`${c.m}: no outro start or end event to measure its length`);
  if (!ends.length || ends[0].data.skipped) problems.push(`${c.m}: the outro did not play to its end (${JSON.stringify(ends.map((e) => e.data))})`);
  if (c.midway) {
    // P7-191: a talk's cutscene ends the talk: the mission moves on (no results here).
    await until(`${c.m} past ${c.end}`, () => M().objective?.id !== c.end, 10);
    note(`${c.m}: ${row.samples} samples, cast ${row.cast.join(' ')}, shots ${JSON.stringify(row.shots)}, then ${M().objective?.id}`);
    return;
  }
  await until(`${c.m} complete`, () => M().status === 'complete', 10);
  const screens = [];
  await until(`${c.m} results`, () => {
    const tx = D.ui('transition');
    const ph = typeof tx === 'string' ? tx : tx?.phase;
    if (ph && screens[screens.length - 1] !== ph) screens.push(ph);
    return D.ui('state').screen === 'results';
  }, 15, { paused: true, wallMs: 20000 });
  row.after = screens;
  if (screens.some((p) => p === 'loading' || p === 'card')) problems.push(`${c.m}: a screen between the outro and the results: ${screens.join(' > ')}`);
  note(`${c.m}: ${row.samples} samples, cast ${row.cast.join(' ')}, shots ${JSON.stringify(row.shots)}, then ${screens.join(' > ')}`);
}

try {
  for (const c of CASES.filter((x) => NEG || !ONLY.length || ONLY.includes(x.m))) {
    S.progress?.(`${c.m} outro`);
    await stage(c);
    await watch(c);
  }
} catch (e) {
  problems.push(`stopped: ${String(e && e.message ? e.message : e)}`);
}
const summary = { neg: NEG, per, crops, problems: problems.length };
summary.set = SET;
summary.sheets = [{ name: PICK.sheet, title: `${PICK.title}: each shot 1.2 s in, the closing shot again before its end`, subtitle: `${problems.length} bad samples`, rows: Object.entries(stills).map(([m, shots]) => ({ label: m, shots })) }];
note(`crops ${JSON.stringify(crops)}`);
const kinds = {};
for (const p of problems) {
  const k = p.replace(/ t [\d.]+:/, ':').replace(/\(.*$/, '').replace(/[\d.]+ m/, 'N m');
  kinds[k] = (kinds[k] || 0) + 1;
}
note(`problem kinds ${JSON.stringify(kinds)}`);
for (const p of problems.slice(0, 20)) note(p);
if (NEG) {
  D.ui('cutsceneCamera', { shot: NEG_SHOT, camera: null });
  const negRe = new RegExp(`^${PICK.neg.m} s1 (${PICK.neg.who.join('|')})`);
  const caught = Object.keys(crops).filter((k) => negRe.test(k));
  const wantMiss = problems.filter((p) => p.startsWith(`${PICK.neg.m} s1`) && /is not whole in the frame/.test(p)).length;
  if (!caught.length && !wantMiss) return { ok: false, reason: `negative control NOT CAUGHT: the swung ${PICK.neg.m} s1 camera should cut ${PICK.neg.who.join(' or ')}, crops ${JSON.stringify(crops)}`, log, summary };
  if (!caught.length) return { ok: false, reason: `framing (negative control caught): ${PICK.neg.m} s1 wanted rats out of the frame in ${wantMiss} samples. ${problems[0]}`, log, summary };
  return { ok: false, reason: `framing (negative control caught): ${caught.map((k) => `${k} cut in ${crops[k]} samples`).join(', ')}. ${problems[0]}`, log, summary };
}
if (problems.length) return { ok: false, reason: `outro framing: ${problems.length} problems: ${problems.slice(0, 4).join('; ')}`, log, summary };
return { ok: true, log, summary };
