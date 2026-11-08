// P6-012 M41 "Sirens" caught scene framing (page side: the body of an async function; lockstep). The scenario starts M41 at
// cp_walkway; staging only: the exit step is completed by debug (`mission('complete')`, the bot's walk there is the mission
// run's job), so M41_caught plays on m41_caught with no step between, as after the real exit. The M41 script holds the raid's
// men still (turned to the van) while it plays. Every 0.25 s of cutscene time from its first frame to its last:
//   - each shot's stage inside the lens (on screen, clear of the letterbox bars) in every sample of the shot: s1 to s3 Haru and
//     Tetsu, s4 Tetsu and the cage, s5 Tetsu, the cage and the van, s6 Haru, Kobu and the van;
//   - the speaker of the line up inside the lens (Ginko is the handler: offscreen); the subtitle box never over Haru's,
//     Tetsu's or Kobu's face;
//   - the lens 0.4 m or more from Haru, Tetsu and Kobu, no camera fallback;
//   - every man in the arcade (the raid's officers and Mori, who may move, and the scene's Kujo staff) sampled each time at four
//     heights: a raid man inside the lens must be 1.2 m or more from it, a staff member 0.6 m (never a body against the
//     camera), counted per shot.
// A still every second of cutscene time (sheet_m41_cut_framing). Negative control NEZUMI_QUERY=m41cutneg=1 posts one more raid
// exterminator at Haru's spot in s2 (staging: region('aiSpawn')), against the lens: the check must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]m41cutneg=1/.test(location.search);
const log = [];
const summary = { neg: NEG };
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const ctx = () => `${M().status} ${M().objective?.id} | ${D.state().region} | cut ${cut().playing ? `${cut().shot} ${cut().shotT}` : 'none'}`;
const fail = (reason) => ({ ok: false, reason: `${reason} (${ctx()})`, log, summary });
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });

const STAGE = {
  M41_caught_s1: ['haru', 'tetsu'],
  M41_caught_s2: ['haru', 'tetsu'],
  M41_caught_s3: ['haru', 'tetsu'],
  M41_caught_s4: ['tetsu', 'cage'],
  M41_caught_s5: ['tetsu', 'cage', 'van'],
  M41_caught_s6: ['haru', 'kobu', 'van'],
};
const OFFSCREEN = new Set(['ginko', 'denki']);
/** Heights (m over his feet) a raid man is sampled at. */
const MAN_H = [0.15, 0.5, 1.0, 1.5];
/** The van's rear doors' middle and its side's middle (raid.ts ARCADE.van: rear x 35.75, z 1.75, 4.4 m long, 1.95 m tall). */
const VAN = [
  [35.8, 0.9, 1.75],
  [37.9, 1.2, 1.75],
];

const m0 = M();
if (m0.id !== 'M41' || m0.checkpoint !== 'cp_walkway') return fail(`not M41 at cp_walkway: ${m0.id} ${m0.checkpoint}`);
D.ui('setting', { path: 'access.subtitles', value: true });
await until('the exit step', () => M().objective?.id === 'm41_exit', 10);
D.mission('skipDialogue');
D.mission('complete', { id: 'm41_exit' });
await until('the caught scene', () => cut().playing && cut().id === 'M41_caught', 12, { wallMs: 60000 });
if (M().objective?.id !== 'm41_caught') return fail(`the scene plays on objective ${M().objective?.id}, not m41_caught`);
const tl = cut().timeline || [];
note(`M41_caught timeline ${JSON.stringify(tl.map((s) => [s.id, s.start, s.end]))}`);

const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
const t0 = S.clock().t;
const lastLine = () => {
  const l = D.events().filter((e) => e.type === 'dialogue:line' && e.t >= t0).at(-1);
  return l ? l.data : null;
};
const problems = [];
const perShot = {};
const men = { seen: 0, ids: new Set(), nearest: Infinity };
let samples = 0;
let nextAt = 0;
let stills = 0;
let nextStill = 0.6;
const stillList = [];
let negDone = false;
while (cut().playing) {
  const cs = cut();
  const ct = cs.t;
  if (NEG && !negDone && cs.shot === 'M41_caught_s2' && cs.shotT > 0.8) {
    negDone = true;
    const ok = D.region('aiSpawn', { spec: { id: 'm41_neg_ext', archetype: 'exterminator', at: 'raid_cut_haru', route: [{ anchor: 'raid_cut_haru', wait: 300, yaw: 2.4 }] } });
    note(`NEG: one more raid exterminator posted at Haru's spot in s2 (${ok ? 'spawned' : 'not spawned'})`);
  }
  if (ct >= nextAt && cs.dip < 0.05) {
    nextAt = Math.floor(ct / 0.25 + 1e-6) * 0.25 + 0.25;
    samples++;
    const shot = cs.shot || '?';
    const ps = (perShot[shot] = perShot[shot] || { samples: 0, on: {}, men: 0 });
    ps.samples++;
    // P6-048: a painted still (M41_caught_still, keyart_m41_tetsu_caught) covers the screen: nothing in the 3D lens shows,
    // so its framing is the painting's (the still's own check reads that the image is up).
    const stillShot = (tl.find((x) => x.id === shot) || {}).still === true;
    if (stillShot) {
      const img = document.querySelector('.cut-still:not([hidden]) img');
      ps.still = (ps.still || 0) + (img && img.complete && img.naturalWidth > 0 ? 1 : 0);
    } else {
    const cast = cs.cast || { rats: [], props: [] };
    const ratAt = (who) => cast.rats.find((r) => r.who === who)?.pos ?? null;
    const p = D.state().player.pos;
    const tetsu = ratAt('tetsu');
    const kobu = ratAt('kobu');
    const cage = cast.props.find((x) => x.id === 'cage' && x.visible)?.pos ?? null;
    const guards = (D.region('aiState') || []).filter((g) => g && g.pos);
    const far = [0, -50, 0];
    const pts = [
      [p[0], p[1] + 0.06, p[2]],
      [p[0], p[1] + 0.1, p[2]],
      tetsu ? [tetsu[0], tetsu[1] + 0.06, tetsu[2]] : far,
      tetsu ? [tetsu[0], tetsu[1] + 0.1, tetsu[2]] : far,
      kobu ? [kobu[0], kobu[1] + 0.05, kobu[2]] : far,
      cage ? [cage[0], cage[1] + 0.1, cage[2]] : far,
      VAN[0],
      VAN[1],
      // Each man at four heights (shins to head): a low rat's camera sees a man's legs, not his chest.
      ...guards.flatMap((g) => MAN_H.map((h) => [g.pos[0], g.pos[1] + h, g.pos[2]])),
    ];
    const sc = D.region('screenOf', { points: pts });
    const H = sc.h;
    const lens = (i) => sc.pts[i];
    const inLens = (q) => q.on && q.y > H * 0.1 && q.y < H * 0.9;
    const on = {
      haru: inLens(lens(0)),
      tetsu: !!tetsu && (inLens(lens(2)) || inLens(lens(3))),
      kobu: !!kobu && inLens(lens(4)),
      cage: !!cage && inLens(lens(5)),
      van: inLens(lens(6)) || inLens(lens(7)),
    };
    for (const [k, v] of Object.entries(on)) if (v) ps.on[k] = (ps.on[k] || 0) + 1;
    for (const k of STAGE[shot] || []) if (!on[k]) problems.push(`${ct.toFixed(2)} s ${shot}: ${k} is not in the lens`);
    // The lens never too near a rat of the scene.
    const rats = [['haru', 0, true], ['tetsu', 2, !!tetsu], ['kobu', 4, !!kobu]];
    for (const [k, i, here] of rats) if (here && lens(i).front && lens(i).dist < 0.4) problems.push(`${ct.toFixed(2)} s ${shot}: the lens is ${lens(i).dist} m from ${k}`);
    // The speaker of the line on screen inside the lens; no subtitle over a face.
    const q = subRect();
    const ln = q ? lastLine() : null;
    if (ln && !OFFSCREEN.has(ln.speaker) && ['haru', 'tetsu', 'kobu'].includes(ln.speaker) && !on[ln.speaker]) problems.push(`${ct.toFixed(2)} s ${shot}: ${ln.speaker} speaks (${ln.line}) outside the lens`);
    if (q) {
      if (lens(1).on && inRect(q, lens(1).x, lens(1).y)) problems.push(`${ct.toFixed(2)} s ${shot}: the subtitle box is over Haru's face`);
      if (tetsu && lens(3).on && inRect(q, lens(3).x, lens(3).y)) problems.push(`${ct.toFixed(2)} s ${shot}: the subtitle box is over Tetsu's face`);
      if (kobu && lens(4).on && inRect(q, lens(4).x, lens(4).y)) problems.push(`${ct.toFixed(2)} s ${shot}: the subtitle box is over Kobu's face`);
    }
    // Every raid man (they may move): one inside the lens is counted and must stand 1.2 m or more from it.
    guards.forEach((g, i) => {
      const seen = MAN_H.map((_, k) => lens(8 + i * MAN_H.length + k)).filter(inLens);
      if (!seen.length) return;
      const dist = Math.min(...seen.map((s) => s.dist));
      men.seen++;
      ps.men++;
      men.ids.add(g.id);
      men.nearest = Math.min(men.nearest, dist);
      // The scene's own Kujo staff (cast humans `cut_*`, framed on purpose) may come to 0.6 m; any other man stays 1.2 m off.
      const min = g.id.startsWith('cut_') ? 0.6 : 1.2;
      if (dist < min) problems.push(`${ct.toFixed(2)} s ${shot}: ${g.id} is ${dist} m from the lens`);
    });
    const fb = (cs.shots || []).find((x) => x.id === shot);
    if (fb && fb.fallback && fb.fallback !== 'none') problems.push(`${ct.toFixed(2)} s ${shot}: camera fallback ${fb.fallback}`);
    }
  }
  if (ct >= nextStill && cs.dip < 0.05 && ct >= 0.6 && ct <= (cs.total ?? 99) - 0.8) {
    nextStill = Math.floor(ct - 0.6) + 1.6;
    stills++;
    const name = `m41_cut_framing_${String(stills).padStart(2, '0')}`;
    stillList.push({ name, t: ct, shot: cs.shot });
    await S.shot(name);
  }
  await S.frames(1);
}
const rows = [];
for (let i = 0; i < stillList.length; i += 6) {
  const part = stillList.slice(i, i + 6);
  rows.push({ label: `${part[0].t.toFixed(0)}-${part[part.length - 1].t.toFixed(0)} s`, sub: part.map((x) => `${x.t.toFixed(1)}: ${String(x.shot).replace('M41_caught_', '')}`).join('  '), shots: part.map((x) => x.name) });
}
summary.sheets = [{ name: 'sheet_m41_cut_framing', title: `M41_caught framing${NEG ? ' (negative control: a man posted at Haru in s2)' : ''}`, subtitle: 'a still every second of cutscene time (the check samples every 0.25 s)', times: Array.from({ length: 6 }, (_, j) => `+${j} s`), tile: [320, 180], rows }];
summary.samples = samples;
summary.perShot = perShot;
summary.men = { seen: men.seen, ids: [...men.ids], nearest: Number.isFinite(men.nearest) ? men.nearest : null };
summary.problems = problems.length;
note(`framing: ${samples} samples every 0.25 s; per shot ${JSON.stringify(perShot)}; raid men in the lens ${men.seen} samples (${[...men.ids].join(', ') || 'none'}, nearest ${summary.men.nearest} m); stills ${stills}; problems ${problems.length}${problems.length ? `: ${problems.slice(0, 6).join('; ')}` : ''}`);
if (samples < 80) return fail(`framing: only ${samples} samples`);
// P6-048: the painted still showed its delivered art on every sample of its shot.
const ps0 = perShot.M41_caught_still;
if (!ps0 || !ps0.samples || ps0.still !== ps0.samples) return fail(`the painted still keyart_m41_tetsu_caught was not up on every sample of M41_caught_still: ${JSON.stringify(ps0)}`);
if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
if (NEG) return { ok: false, reason: 'negative control: the man posted at the lens was not caught', log, summary };
await until('the mission complete', () => M().status === 'complete', 20, { wallMs: 60000 });
return { ok: true, log, summary };
