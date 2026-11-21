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
// P7-305: s1 is a low dolly down the shotengai onto Haru on the drain grate: he is whole in the frame (small, then close) from its start.
const CASES = [
  {
    id: 'CH1_intro',
    // P7-222: short shots: the rule shots (s2, s2b, s4, s7), the close ups (s2b, s8a). P7-362: s3, s6 and the clan's name shots
    // (s5, s5b, s5c) are cut. P7-395: three shots left (s1 the city onto Haru, s4 the noren, s8 the hand over); the negative
    // control swings s1 (it ends on Haru on the grate) off him.
    want: { s1: ['haru'] },
    neg: { shot: 'CH1_intro_s1', camera: { from: { anchor: 'drain_grate_a', dist: 0.55, height: 0.11, angle: 25, look: { at: [11.6, 0.1, 1.6] } }, to: { anchor: 'drain_grate_a', dist: 0.4, height: 0.085, angle: 60, look: { at: [11.6, 0.1, 1.6] } }, ease: 'inOut' } },
  },
  {
    id: 'CH1_end',
    want: { s2: ['tetsu'], s3: ['haru'], s4: ['haru', 'tetsu'] },
    neg: { shot: 'CH1_end_s3', camera: { from: { at: [3.92, 0.29, 1.46], look: { at: [4.3, 0.1, 1.05] }, fov: 44 }, to: { at: [3.9, 0.285, 1.43], look: { at: [4.3, 0.1, 1.05] }, fov: 42 }, ease: 'inOut' } },
  },
];
// P7-358: `cutset=ch2intro` plays the staged Chapter 2 mission intros instead (scenarios intro_framing_ch2 and _phone);
// `cuttag=<tag>` names its stills and sheet apart (the phone run). `want` lists the rats each shot shows whole; the humans
// (the bagman, the exterminators) are judged by eye on the sheet.
const SETS = {
  // P7-359: the Chapter 1 intros (P7-354, M01 to M10). They run longer (up to about 29 s, written before Anmol's 10 to 15 s
  // ask; never lengthened), so the set allows 10 to 30 s. `until` stops judging a shot that many seconds in (M01 s3 holds on
  // Haru 3 s, then pans off him to the shrine).
  ch1intro: [
    // Close shots by design are not judged (M04 s1 the capsule at the pipe, M04 s3 Tetsu with the capsule, M10 s1 Tetsu's paw
    // at the shrine), nor a rat a medium shot cuts at the edge by design (Haru at the stove, Ginko at Tetsu's side in M09 s1
    // and M10 s2). Miso walks into M02 s2: judged from 1 s in.
    { id: 'M01_intro', want: { s2: ['tetsu', 'ginko'], s3: ['haru'] }, until: { s3: 3.0 }, minLen: 8 }, // P7-395: s4 (Ginko's close) is cut, about 9.6 s
    { id: 'M02_intro', want: { s1: ['tetsu', 'ginko'], s1b: ['haru'], s2: ['miso'] }, from: { s2: 1.0 } },
    { id: 'M04_intro', want: { s2: ['miso'], s5: ['miso'] } },
    { id: 'M05_intro', want: { s1: ['miso'], s2: ['ginko', 'haru'] } },
    { id: 'M07_intro', want: { s1: ['kobu'], s3: ['haru'], s4: ['miso', 'ginko'] } },
    { id: 'M09_intro', want: { s1: ['tetsu'], s2: ['haru', 'kobu'], s5: ['ginko'] } },
    { id: 'M10_intro', want: { s2: ['tetsu'], s4: ['miso'] } },
  ],
  ch2intro: [
    { id: 'M11_intro', want: { s2: ['haru', 'tetsu'], s4: ['haru', 'ginko'] }, neg: { shot: 'M11_intro_s4', camera: { from: { at: [3.9, 0.1, 0.5], look: { at: [3.3, 0.1, 0.9] }, fov: 40 }, to: { at: [3.9, 0.1, 0.5], look: { at: [3.3, 0.1, 0.9] }, fov: 40 }, ease: 'inOut' } } },
    { id: 'M16_intro', want: { s2: ['denki'], s3: ['tetsu'] } },
    { id: 'M17_intro', want: { s3: ['haru', 'miso'], s1: ['dobu_grunt', 'dobu_lieutenant'], s2: ['dobu_lieutenant'] } },
    { id: 'M18_intro', want: { s1: ['ginko', 'tetsu'], s2: ['haru', 'denki'], s2b: ['haru', 'denki'] } },
    // M20 s1: Ginko sits silent at the left with her tail run off behind the pillow roll, so only Tetsu (the speaker) is judged.
    { id: 'M20_intro', want: { s1: ['tetsu'], s4: ['haru'] } },
  ],
  // P7-358 Chapter 3 (scenarios intro_framing_ch3 and _phone). The crow, the priest, Mori and Shiro are judged by eye on the
  // sheet. M26 s2: Ginko sits at the left with her tail off the frame, so only Tetsu is judged there.
  ch3intro: [
    { id: 'M22_intro', want: { s1: ['haru', 'tetsu'], s2: ['ginko', 'haru'] } },
    { id: 'M23_intro', want: { s3: ['haru', 'ginko'] } },
    { id: 'M24_intro', want: { s1: ['haru'], s2: ['haru', 'tetsu'] }, neg: { shot: 'M24_intro_s1', camera: { from: { at: [3.9, 0.1, 0.5], look: { at: [3.3, 0.1, 0.9] }, fov: 40 }, to: { at: [3.9, 0.1, 0.5], look: { at: [3.3, 0.1, 0.9] }, fov: 40 }, ease: 'inOut' } } },
    { id: 'M26_intro', want: { s2: ['tetsu'], s3: ['ginko', 'haru'] } },
    { id: 'M27_intro', want: { s1: ['ginko'], s3: ['ginko', 'haru'] } },
    { id: 'M28_intro', want: { s2: ['haru', 'tetsu'], s4: ['tetsu'] } },
    { id: 'M30_intro', want: { s1: ['haru', 'kobu'], s2: ['ginko', 'haru'] } },
  ],
  // P7-358 Chapter 4 (scenarios intro_framing_ch4 and _phone). Gonzo risen in the drains' water (M40 s1, region staging), the
  // boiler room's cat and the evidence room are judged by eye on the sheet. M31 s2: Ginko sits at the mat's left with her
  // tail off the frame (the M26 s2 shot), so only Tetsu is judged there.
  ch4intro: [
    { id: 'M31_intro', want: { s1: ['haru', 'tetsu'], s2: ['tetsu'] }, neg: { shot: 'M31_intro_s1', camera: { from: { at: [3.9, 0.1, 0.5], look: { at: [3.3, 0.1, 0.9] }, fov: 40 }, to: { at: [3.9, 0.1, 0.5], look: { at: [3.3, 0.1, 0.9] }, fov: 40 }, ease: 'inOut' } } },
    { id: 'M33_intro', want: { s1: ['haru', 'tetsu'], s3: ['haru'], s2: ['gonzo'] } },
    { id: 'M35_intro', want: { s1: ['haru', 'tetsu'], s1b: ['tetsu'], s2: ['denki'] } },
    { id: 'M38_intro', want: { s1: ['dobu_envoy', 'ginko'], s3: ['tetsu'] } },
    { id: 'M40_intro', want: { s2: ['haru', 'kobu'] } },
  ],
  // P7-358 Chapter 5 (scenarios intro_framing_ch5 and _phone). Mori and the Kujo man (M41 s3), the Kujo crew on the boat
  // (M46 s2), Shiro on the neon sign's frame (M49 s3, a staged cat) and the sweeper (M50 s1) are judged by eye on the sheet;
  // M50 s3 is a close up on the bell (Haru's head and chest only), so nobody is judged there.
  ch5intro: [
    { id: 'M41_intro', want: { s1: ['haru', 'tetsu'], s1b: ['tetsu'] }, neg: { shot: 'M41_intro_s1', camera: { from: { at: [3.9, 0.1, 0.5], look: { at: [3.3, 0.1, 0.9] }, fov: 40 }, to: { at: [3.9, 0.1, 0.5], look: { at: [3.3, 0.1, 0.9] }, fov: 40 }, ease: 'inOut' } } },
    { id: 'M43_intro', want: { s1: ['haru', 'miso', 'kobu', 'ginko'], s1b: ['haru', 'kobu'], s3: ['tetsu'] } },
    { id: 'M44_intro', want: { s1: ['dobu_grunt'], s1b: ['haru'], s1c: ['dobu_grunt'], s3: ['tetsu', 'haru'] } },
    { id: 'M46_intro', want: { s3: ['haru', 'ginko', 'dobu_grunt'] } },
    { id: 'M49_intro', want: { s1: ['tetsu'], s4: ['ginko', 'haru'] } },
    { id: 'M50_intro', want: { s2: ['tetsu', 'haru', 'miso'], s4: ['haru', 'ginko'] } },
  ],
};
const SET = (location.search.match(/[?&]cutset=(\w+)/) || [])[1] || null;
const MAXLEN = { ch1intro: 30 };
const TAG = (location.search.match(/[?&]cuttag=(\w+)/) || [])[1] || null;
const ALL = SET && SETS[SET] ? SETS[SET] : CASES;
// P7-222: `cutonly=<id>` in the page query runs one case (tuning), judged as usual.
const ONLY = (location.search.match(/[?&]cutonly=(\w+)/) || [])[1] || null;
const RUN = NEGQ ? ALL.filter((c) => c.id === NEGQ) : ONLY ? ALL.filter((c) => c.id === ONLY) : ALL;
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
    if (end !== null) row.len = end;
    const rec = (cs.shots || []).find((x) => x.id === shot);
    if (!took.has(shot) && st >= 1.2 && !cs.waiting) {
      took.add(shot);
      const name = `cut_framing_${c.id.toLowerCase()}_${key}${TAG ? `_${TAG}` : ''}`;
      await S.shot(name);
      names.push(name);
    }
    const tc = cs.t ?? 0;
    if (tc < nextAt) continue;
    nextAt = Math.floor(tc / 0.25 + 1e-6) * 0.25 + 0.25;
    if (tc < 0.6 || (end !== null && tc > end - 1) || st < 0.1 || cs.waiting || (rec && rec.still) || (cs.view?.fade ?? 0) > 0.05) continue;
    if (st < (c.from?.[key] ?? 0)) continue;
    if (c.until?.[key] !== undefined && st > c.until[key]) continue;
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
  // P7-358: a mission intro plays 10 to 25 s (Anmol: about 10 to 15).
  // P7-395: a case may set its own `minLen` (M01_intro is part of the opening, cut to about 9.6 s).
  const maxLen = MAXLEN[SET] ?? 25;
  const minLen = c.minLen ?? 10;
  if (SET && !(row.len >= minLen && row.len <= maxLen)) problems.push(`${c.id}: plays ${row.len} s, not ${minLen} to ${maxLen} s`);
  for (const k of Object.keys(c.want)) if (!row.shots[k]?.samples) problems.push(`${c.id}: no samples in ${k}`);
  const ends = D.events().filter((e) => e.type === 'cutscene:end' && e.t >= t0 && e.data.id === c.id);
  if (!ends.length || ends[0].data.skipped) problems.push(`${c.id}: did not play to its end (${JSON.stringify(ends.map((e) => e.data))})`);
  const shotsLog = D.ui('state').cutscene.shots || [];
  for (const s of shotsLog) if (s.fallback && s.fallback !== 'none') problems.push(`${c.id}: ${s.id} camera fell back (${s.fallback})`);
  note(`${c.id}: ${row.len !== undefined ? `${row.len.toFixed(1)} s, ` : ''}${row.samples} samples, shots ${JSON.stringify(row.shots)}, not wanted ${JSON.stringify(row.other)}`);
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
summary.sheets = [{ name: `sheet_cut_framing${SET ? `_${SET}` : ''}${TAG ? `_${TAG}` : ''}`, title: SET ? `P7-358 ${SET} framing${TAG ? ` (${TAG})` : ''}: each shot 1.2 s in` : 'P7-191 cutscene framing: each shot 1.2 s in', subtitle: `${problems.length} bad samples`, rows: Object.entries(stills).flatMap(([id, shots]) => Array.from({ length: Math.ceil(shots.length / 5) }, (_, k) => ({ label: k ? '' : id, shots: shots.slice(k * 5, k * 5 + 5) }))) }];
note(`crops ${JSON.stringify(crops)}`);
for (const p of problems.slice(0, 16)) note(p);
if (NEGQ) {
  const c = ALL.find((x) => x.id === NEGQ);
  const key = c ? c.neg.shot.replace(/^.*_(s\d+[a-z]?)$/, '$1') : '?';
  const caught = problems.filter((p) => p.startsWith(`${NEGQ} ${key} `));
  if (!c) return { ok: false, reason: `negative control: no case ${NEGQ}`, log, summary };
  if (!caught.length) return { ok: false, reason: `negative control NOT CAUGHT: the swung ${c.neg.shot} camera should lose a wanted rat (${problems.length} problems: ${problems.slice(0, 2).join('; ')})`, log, summary };
  return { ok: false, reason: `framing (negative control caught): ${caught.length} bad samples in ${c.neg.shot}: ${caught[0]}`, log, summary };
}
if (problems.length) return { ok: false, reason: `cutscene framing: ${problems.length} problems: ${problems.slice(0, 4).join('; ')}`, log, summary };
return { ok: true, log, summary };
