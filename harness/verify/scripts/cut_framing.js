// P7-191 cutscene framing (page side: the body of an async function; lockstep). Plays each cutscene of `CASES` by id from the
// den (`ui('cutscene', {id})`: its shots load their own regions) to its end, and every 0.25 s of its clock (each shot from
// 0.1 s in, 0.6 s from the start to 1 s before the end, painted stills skipped) reads every rat from its drawn body (head,
// back, hips, the tail's middle and tip: Haru `ratPoints`, each cast rat the cast's `body`):
//   - `want` names who must be whole in the frame in each shot (every point inside the sides and the letterbox bars);
//   - the lens stands 0.25 m or more from every drawn point of a wanted rat, and the subtitle box covers none of them;
//   - no shot's camera fell back (`shots[].fallback` none).
// Rats not wanted in a shot are reported (whole, cut or out), not judged: the clan in the den's wide shots.
// Stills: each shot 1.2 s in (sheet_cut_framing). FAILS on any bad sample, a wanted shot with no samples or a cutscene that
// does not play to its end.
// Negative control NEZUMI_QUERY=cutneg=<CH1_intro|CH1_end>: that case alone, its `neg` shot played with a camera swung off the
// wanted rats (a debug override): the run must fail on that shot and name it.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEGQ = (location.search.match(/[?&]cutneg=(\w+)/) || [])[1] || null;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const cut = () => D.ui('state').cutscene;
const LENS = 0.25;
const NAMES = ['head', 'back', 'hips', 'tail middle', 'tail tip'];
const pointsOf = (b) => [b.head, b.back, b.hips, b.tail[b.tail.length >> 1], b.tail[b.tail.length - 1]];
const WHOLE = (b, W, H) => b.on && b.x > W * 0.01 && b.x < W * 0.99 && b.y > H * 0.1 && b.y < H * 0.9;
const SEEN = (b, W, H) => b.front && b.x > -W * 0.01 && b.x < W * 1.01 && b.y > H * 0.09 && b.y < H * 0.91;
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;

// want: who is whole in each shot (by shot key, `s2b` for CH1_intro_s2b); s3 of the intro from 2.4 s in (Haru runs in from far off: `from`);
// P7-255: s1's glide ends on Haru on roof D's south coping (whole from 5.2 s in, once the descent has settled: before that he rises into the frame from below with his tail hanging off the coping).
const CASES = [
  {
    id: 'CH1_intro',
    // P7-222: twelve short shots: the rule shots (s2, s3, s6, s7), the close ups (s2b, s8a) and the clan's name shots (s5, s5b, s5c).
    want: { s1: ['haru'], s2: ['haru'], s2b: ['haru'], s3: ['haru'], s6: ['haru'], s5: ['miso'], s5b: ['ginko', 'denki'], s5c: ['miso', 'denki'], s7: ['kobu'], s8a: ['haru'] },
    from: { s1: 5.2, s3: 2.4 },
    neg: { shot: 'CH1_intro_s6', camera: { from: { at: [-0.85, 1.03, -1.24], look: { at: [0.1, 1.0, -0.75] }, fov: 50 }, to: { at: [-0.38, 1.03, -1.3], look: { at: [0.1, 1.0, -0.75] }, fov: 48 }, ease: 'inOut' } },
  },
  {
    id: 'CH1_end',
    want: { s2: ['tetsu'], s3: ['haru'], s4: ['haru', 'tetsu'] },
    neg: { shot: 'CH1_end_s3', camera: { from: { at: [3.92, 0.29, 1.46], look: { at: [4.3, 0.1, 1.05] }, fov: 44 }, to: { at: [3.9, 0.285, 1.43], look: { at: [4.3, 0.1, 1.05] }, fov: 42 }, ease: 'inOut' } },
  },
];
// P7-222: `cutonly=<id>` in the page query runs one case (tuning), judged as usual.
const ONLY = (location.search.match(/[?&]cutonly=(\w+)/) || [])[1] || null;
const RUN = NEGQ ? CASES.filter((c) => c.id === NEGQ) : ONLY ? CASES.filter((c) => c.id === ONLY) : CASES;
const problems = [];
const crops = {};
const per = {};
const stills = {};
D.ui('setting', { path: 'access.subtitles', value: true });

async function play(c) {
  if (NEGQ) D.ui('cutsceneCamera', { shot: c.neg.shot, camera: c.neg.camera });
  const t0 = S.clock().t;
  D.ui('cutscene', { id: c.id });
  await S.until(`${c.id} plays`, () => cut().playing && cut().id === c.id, 30, { wallMs: 90000 });
  const row = (per[c.id] = { samples: 0, shots: {}, other: {} });
  const names = (stills[c.id] = []);
  const took = new Set();
  let nextAt = 0;
  while (cut().playing && cut().id === c.id) {
    await S.frames(1);
    const cs = cut();
    if (!cs.playing) break;
    const shot = cs.shot ?? '';
    const key = shot.replace(/^.*_(s\d+[a-z]?)$/, '$1');
    const tl = cs.timeline || [];
    const end = tl.length ? tl[tl.length - 1].end : null;
    const st = cs.shotT ?? 0;
    const rec = (cs.shots || []).find((x) => x.id === shot);
    if (!took.has(shot) && st >= 1.2 && !cs.waiting) {
      took.add(shot);
      const name = `cut_framing_${c.id.toLowerCase()}_${key}`;
      await S.shot(name);
      names.push(name);
    }
    const tc = cs.t ?? 0;
    if (tc < nextAt) continue;
    nextAt = Math.floor(tc / 0.25 + 1e-6) * 0.25 + 0.25;
    if (tc < 0.6 || (end !== null && tc > end - 1) || st < 0.1 || cs.waiting || (rec && rec.still) || (cs.view?.fade ?? 0) > 0.05) continue;
    if (st < (c.from?.[key] ?? 0)) continue;
    const body = D.region('ratPoints');
    const rats = [{ who: 'haru', pts: body && body.head ? pointsOf(body) : null }, ...(cs.cast?.rats ?? []).map((r) => ({ who: r.who, pts: r.body ? pointsOf(r.body) : null }))].filter((r) => r.pts);
    const sc = D.region('screenOf', { points: rats.flatMap((r) => r.pts) });
    if (!sc || !sc.pts) continue;
    const W = sc.w;
    const H = sc.h;
    const q = subRect();
    row.samples++;
    const sr = (row.shots[key] = row.shots[key] || { samples: 0, whole: {} });
    sr.samples++;
    const tag = `${c.id} ${key} t ${tc.toFixed(2)}`;
    const want = c.want[key] ?? [];
    const state = {};
    rats.forEach((r, i) => {
      const ps = sc.pts.slice(i * 5, i * 5 + 5);
      const whole = ps.every((b) => WHOLE(b, W, H));
      const seen = ps.some((b) => SEEN(b, W, H));
      state[r.who] = whole ? 'whole' : seen ? 'cut' : 'out';
      if (whole) sr.whole[r.who] = (sr.whole[r.who] || 0) + 1;
      if (!want.includes(r.who)) {
        const k = `${key} ${r.who} ${state[r.who]}`;
        row.other[k] = (row.other[k] || 0) + 1;
        return;
      }
      if (state[r.who] === 'cut') {
        const bad = ps.map((b, k) => (WHOLE(b, W, H) ? null : `${NAMES[k]} (${(b.x / W).toFixed(2)}, ${(b.y / H).toFixed(2)})`)).filter(Boolean);
        crops[`${c.id} ${key} ${r.who}`] = (crops[`${c.id} ${key} ${r.who}`] || 0) + 1;
        problems.push(`${tag}: ${r.who} is cut by the frame: ${bad.join(', ')}`);
      }
      if (state[r.who] !== 'out') {
        ps.forEach((b, k) => {
          if (b.front && b.dist < LENS) problems.push(`${tag}: the lens is ${b.dist} m from ${r.who}'s ${NAMES[k]}`);
          if (q && b.on && inRect(q, b.x, b.y)) problems.push(`${tag}: the subtitle box is over ${r.who}'s ${NAMES[k]}`);
        });
      }
    });
    for (const who of want) {
      if (!(who in state)) problems.push(`${tag}: ${who} is not on stage`);
      else if (state[who] !== 'whole') problems.push(`${tag}: ${who} is not whole in the frame (${state[who]})`);
    }
  }
  row.log = cut().shots ?? row.log;
  for (const k of Object.keys(c.want)) if (!row.shots[k]?.samples) problems.push(`${c.id}: no samples in ${k}`);
  const ends = D.events().filter((e) => e.type === 'cutscene:end' && e.t >= t0 && e.data.id === c.id);
  if (!ends.length || ends[0].data.skipped) problems.push(`${c.id}: did not play to its end (${JSON.stringify(ends.map((e) => e.data))})`);
  const shotsLog = D.ui('state').cutscene.shots || [];
  for (const s of shotsLog) if (s.fallback && s.fallback !== 'none') problems.push(`${c.id}: ${s.id} camera fell back (${s.fallback})`);
  note(`${c.id}: ${row.samples} samples, shots ${JSON.stringify(row.shots)}, not wanted ${JSON.stringify(row.other)}`);
  if (NEGQ) D.ui('cutsceneCamera', { shot: c.neg.shot, camera: null });
  // The den back between cases (the cutscene's last region may be another).
  await S.waitSim(1.0);
}

try {
  for (const c of RUN) {
    S.progress?.(`${c.id}`);
    await play(c);
  }
} catch (e) {
  problems.push(`stopped: ${String(e && e.message ? e.message : e)}`);
}
const summary = { neg: NEGQ, per, crops, problems: problems.length };
summary.sheets = [{ name: 'sheet_cut_framing', title: 'P7-191 cutscene framing: each shot 1.2 s in', subtitle: `${problems.length} bad samples`, rows: Object.entries(stills).flatMap(([id, shots]) => Array.from({ length: Math.ceil(shots.length / 5) }, (_, k) => ({ label: k ? '' : id, shots: shots.slice(k * 5, k * 5 + 5) }))) }];
note(`crops ${JSON.stringify(crops)}`);
for (const p of problems.slice(0, 16)) note(p);
if (NEGQ) {
  const c = CASES.find((x) => x.id === NEGQ);
  const key = c ? c.neg.shot.replace(/^.*_(s\d+[a-z]?)$/, '$1') : '?';
  const caught = problems.filter((p) => p.startsWith(`${NEGQ} ${key} `));
  if (!c) return { ok: false, reason: `negative control: no case ${NEGQ}`, log, summary };
  if (!caught.length) return { ok: false, reason: `negative control NOT CAUGHT: the swung ${c.neg.shot} camera should lose a wanted rat (${problems.length} problems: ${problems.slice(0, 2).join('; ')})`, log, summary };
  return { ok: false, reason: `framing (negative control caught): ${caught.length} bad samples in ${c.neg.shot}: ${caught[0]}`, log, summary };
}
if (problems.length) return { ok: false, reason: `cutscene framing: ${problems.length} problems: ${problems.slice(0, 4).join('; ')}`, log, summary };
return { ok: true, log, summary };
