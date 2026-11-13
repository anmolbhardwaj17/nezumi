// P6-040 the ending: M50's den ceremony CH5_end, the results, the Chapter 5 complete card, the credits roll, the closing card and the den in the
// post game. Page side: the body of an async function. window.__ending.mode picks the run:
//   framing  (m50_ceremony_framing; lockstep) M50 from cp_laundry, the steps before the mat forced done (debug), the story cut to the den, then
//            the mat forced done: CH5_end plays to its end. Every 0.25 s of cutscene time from its first frame to its last, every actor on stage
//            by its drawn body (Haru `ratPoints`; Tetsu, Ginko, Miso, Kobu, Denki the cast's `body`: head, back, rump, the tail's middle and tip),
//            sampled whether or not it was in frame before (Haru walks in in s1): `whole` = every point inside the frame's sides and the
//            letterbox bars, the lens 0.3 m or more away; `noTail` = head, back and rump so (a foreground actor seen from behind); `any` = anywhere, but inside the lens never nearer than
//            0.3 m and its face never under the subtitle box. The speaker of a line on screen has the head in frame; no camera fallback; Ginko
//            wears the haori from s5 on (the cast's `worn`) and Tetsu not. Stills m50_cut_<shot>_<a|b> and a sheet (sheet_m50_ceremony).
//            Negative control NEZUMI_QUERY=endingneg=1 replaces the camera of CH5_end_s3 (a close lens that crops Ginko): must FAIL on that.
//   skip     (ending_credits; lockstep) the same start, then as a player with Enter at each stage: the ceremony skipped, the end beat
//            skipped, the results (the rank card Wakagashira, the save read back: 100 cheese, rank wakagashira, oath_feast, ch5_ending),
//            Back to den: Chapter 5 complete (溝の誓い, glyph test) skipped, the credits (Enter in the title's first full view does nothing,
//            Enter in the roll skips), the closing card (鼠, glyph test) skipped, the den in the post game (Tetsu home without the haori,
//            Ginko in it, no raid). The order is quoted (`summary.order`). Then the title's Extras > Credits: a replay, skipped at once.
//   mission  (the tail of `verify --mission M50`, after its results shot) Back to den, every card and the whole credits watched to their
//            end (no skip): stills m50_end_card_ch5, m50_credits_start, _middle, _end, m50_end_closing, m50_end_den.
const D = window.__nezumi.debug;
const S = window.__sim;
const MODE = ['framing', 'skip', 'mission'].includes(window.__ending && window.__ending.mode) ? window.__ending.mode : 'framing';
const NEG = /[?&]endingneg=1/.test(location.search);
const log = [];
const summary = { mode: MODE, neg: NEG };
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const save = () => D.mission('save');
const ctx = () => `${M().status} ${M().objective?.id} | ${D.state().region} | cut ${cut().playing ? `${cut().id} ${cut().shot} ${cut().shotT}` : 'none'} | ${ui().screen} | ${JSON.stringify(D.ui('transition'))}`;
const fail = (reason) => ({ ok: false, reason: `${reason} (${ctx()})`, log, summary });
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const wallWait = (ms) => new Promise((r) => setTimeout(r, ms));
const reach = async (what, done, wallMs = 30000) => {
  const w0 = performance.now();
  for (;;) {
    if (done()) return Math.round(performance.now() - w0);
    if (performance.now() - w0 > wallMs) throw new Error(`no ${what} after ${Math.round(wallMs / 1000)} s`);
    await S.frames(1);
  }
};
const holdEnter = async (what, done, wallMs = 8000) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
  try {
    await reach(what, done, wallMs);
  } finally {
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  }
};
const CORE_BEFORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30', 'M31', 'M33', 'M35', 'M38', 'M40', 'M41', 'M43', 'M44', 'M46', 'M49'];
const CARDS_SEEN = ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start', 'ch4_complete', 'ch5_start'];
const CAST = ['haru', 'tetsu', 'ginko', 'miso', 'kobu', 'denki'];
// The den's one time scenes (denHubLogic DEN_STORY_EVENTS) a save that reached M50 has seen: a debug save without them plays
// Chapter 1's lines in the post game den.
const DEN_SEEN = ['ch1_intro', 'den_miso_runner', 'den_ch2_arcade', 'den_ch2_denki', 'den_ch2_pest', 'den_ch2_tetsu', 'ch3_intro', 'den_after_M22', 'den_after_M23', 'den_after_M24', 'den_after_M26', 'den_after_M27', 'den_after_M28', 'den_after_M30', 'ch3_outro', 'ch4_intro', 'den_ch4_denki', 'den_ch4_ginko_1', 'den_ch4_ginko_2', 'den_ch4_kobu', 'ch4_outro', 'ch5_intro', 'den_ginko_ch5_1', 'den_ginko_ch5_2', 'den_haru_ch5', 'ch5_between_facility', 'den_kobu_ch5', 'ch5_between_typhoon', 'den_denki_ch5'];

// ---- the ceremony ------------------------------------------------------------------------------------------------------------
/** M50 from cp_laundry: every step before the mat forced done, the story cut to the den, the mat forced done: CH5_end plays. */
async function toCeremony() {
  D.ui('setting', { path: 'access.subtitles', value: true });
  await reach('M50 running', () => M().status === 'running' && M().id === 'M50', 90000);
  for (let i = 0; i < 300 && M().objective?.id !== 'm50_mat'; i++) {
    const o = M().objective;
    if (o && o.id !== 'm50_home') D.mission('complete', { id: o.id });
    D.mission('skipDialogue');
    await S.frames(2);
  }
  await reach('the den after the story cut', () => D.state().region === 'den' && M().objective?.id === 'm50_mat' && ui().screen === 'play' && !ui().loading.visible, 120000);
  await S.waitSim(0.5);
  D.mission('skipDialogue');
  D.mission('complete', { id: 'm50_mat' });
  await reach('the ceremony', () => cut().playing && cut().id === 'CH5_end', 30000);
  if (M().objective?.id !== 'm50_ending') throw new Error(`the ceremony plays on ${M().objective?.id}, not m50_ending`);
  const tl = cut().timeline || [];
  if (tl.some((s) => s.card)) throw new Error(`the ceremony still holds chapter cards: ${JSON.stringify(tl.map((s) => s.id))}`);
  return tl;
}

/** Who each shot must show (CH5_end.json's framing); the rest are `any`. */
const WANT = {
  // s1 looks past Tetsu's back at the clan (his tail runs out under the frame); Haru walks in from the far side.
  CH5_end_s1: { tetsu: 'noTail', ginko: 'whole', miso: 'whole', kobu: 'whole', denki: 'whole' },
  CH5_end_s2: { miso: 'whole', kobu: 'whole', denki: 'whole', haru: 'whole' },
  // P7-221: s3 is a medium from her left (earring and bracelet side): head, back and rump in, the tail runs out of the frame.
  CH5_end_s3: { ginko: 'noTail' },
  CH5_end_s4: { tetsu: 'whole', ginko: 'whole' },
  // P7-169: the handover, close and side on: both heads, backs and rumps in (the tails run out of the sides).
  CH5_end_haori: { tetsu: 'noTail', ginko: 'noTail' },
  // s5 looks past Ginko (in the haori, her tail under the frame) at Haru and Tetsu.
  CH5_end_s5: { haru: 'whole', tetsu: 'whole', ginko: 'noTail' },
  CH5_end_s6: { tetsu: 'whole', ginko: 'whole', haru: 'whole', miso: 'whole', kobu: 'whole', denki: 'whole' },
};
const NAMES = ['head', 'back', 'rump', 'tail middle', 'tail tip'];
const FLOOR = 0.3;
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
const inFrame = (b, W, H) => b.on && b.front !== false && b.x > W * 0.01 && b.x < W * 0.99 && b.y > H * 0.1 && b.y < H * 0.9;
const lastLine = (t0) => D.events().filter((e) => e.type === 'dialogue:line' && e.t >= t0).at(-1)?.data ?? null;
const bodyOf = (who, cs) => {
  if (who === 'haru') {
    const b = D.region('ratPoints');
    return b ? { pts: [b.head, b.back, b.hips, b.tail[b.tail.length >> 1], b.tail[b.tail.length - 1]], drawn: true } : { pts: [], drawn: false };
  }
  const r = (cs.cast?.rats ?? []).find((x) => x.who === who);
  if (!r) return { pts: [], drawn: false, worn: null };
  const b = r.body;
  return { pts: [b.head, b.back, b.hips, b.tail[b.tail.length >> 1], b.tail[b.tail.length - 1]], drawn: true, worn: r.worn || {} };
};
// A close lens on Ginko's flank (the crop the negative control must catch).
const NEG_CAM = { from: { at: [4.3, 0.1, 0.82], look: { at: [4.05, 0.08, 1.2] }, fov: 34 }, to: { at: [4.3, 0.1, 0.82], look: { at: [4.05, 0.08, 1.2] }, fov: 34 }, ease: 'inOut' };

async function framing() {
  if (NEG) D.ui('cutsceneCamera', { shot: 'CH5_end_s3', camera: NEG_CAM });
  const tl = await toCeremony();
  const t0 = S.clock().t;
  summary.timeline = tl.map((s) => [s.id, s.start, s.end]);
  note(`CH5_end timeline ${JSON.stringify(summary.timeline)}`);
  const problems = [];
  const perShot = {};
  const crops = {};
  const stills = [];
  const haori = { ginkoFrom: null, tetsuOffFrom: null, before: 0, flightShot: null, flight: [] };
  let samples = 0;
  let nextAt = 0;
  let lastShot = null;
  let shotStills = { a: false, b: false };
  while (cut().playing && cut().id === 'CH5_end') {
    const cs = cut();
    const ct = cs.t;
    const shot = cs.shot || '?';
    if (shot !== lastShot) {
      lastShot = shot;
      shotStills = { a: false, b: false };
    }
    if (ct >= nextAt) {
      nextAt = Math.floor(ct / 0.25 + 1e-6) * 0.25 + 0.25;
      samples++;
      const ps = (perShot[shot] = perShot[shot] || { samples: 0, whole: {}, in: {}, minLens: {} });
      ps.samples++;
      const want = WANT[shot] || {};
      if (cs.shotT >= 0.1) {
        const bodies = {};
        const all = [];
        for (const who of CAST) {
          const b = bodyOf(who, cs);
          bodies[who] = { b, at: all.length, n: b.pts.length };
          all.push(...b.pts);
        }
        const sc = D.region('screenOf', { points: all });
        const q = subRect();
        const W = sc.w;
        const H = sc.h;
        const tag = `${ct.toFixed(2)} ${shot}`;
        for (const who of CAST) {
          const { b, at, n } = bodies[who];
          const mode = want[who] || 'any';
          if (!b.drawn) {
            if (mode !== 'any') problems.push(`${tag} ${who}: not drawn`);
            else if (who !== 'haru') problems.push(`${tag} ${who}: off the stage (no cast body)`);
            continue;
          }
          const pts = sc.pts.slice(at, at + n);
          const inside = pts.map((p) => inFrame(p, W, H));
          const anyIn = pts.some((p) => p.on && p.front !== false && p.x > 0 && p.x < W && p.y > H * 0.1 && p.y < H * 0.9);
          const lens = Math.min(...pts.map((p) => (p.front === false ? Infinity : p.dist)));
          if (Number.isFinite(lens)) ps.minLens[who] = Math.min(ps.minLens[who] ?? Infinity, lens);
          if (anyIn) ps.in[who] = (ps.in[who] || 0) + 1;
          // No face under the subtitle box, whoever it is (in frame or walking in).
          if (q && pts[0] && pts[0].on && inRect(q, pts[0].x, pts[0].y)) problems.push(`${tag} ${who}: the subtitle box is over the face`);
          if (anyIn && lens < FLOOR) problems.push(`${tag} ${who}: the lens is ${lens.toFixed(2)} m away`);
          if (mode === 'whole' || mode === 'noTail') {
            inside.forEach((good, k) => {
              if (good || (mode === 'noTail' && k >= 3)) return;
              const key = `${shot.replace('CH5_end_', '')} ${who} ${NAMES[k]}`;
              crops[key] = (crops[key] || 0) + 1;
              problems.push(`${tag} ${who}: the ${NAMES[k]} is cut by the frame (${(pts[k].x / W).toFixed(2)}, ${(pts[k].y / H).toFixed(2)})`);
            });
            if (inside.slice(0, mode === 'noTail' ? 3 : 5).every(Boolean)) ps.whole[who] = (ps.whole[who] || 0) + 1;
          }
        }
        // Tetsu's haori (P7-169): on Tetsu until the handover shot, in flight from his back to hers there (the cast's
        // `passing`; it lands on her as his piece, `haori`), on Ginko in her own cut from s5 on. Tetsu is the elder all through.
        const gw = bodies.ginko.b.worn || {};
        const tw = bodies.tetsu.b.worn || {};
        const idx = (id) => tl.findIndex((s) => s.id === id);
        const at = idx(shot);
        const fly = (cs.cast?.passing || []).find((f) => f.from === 'tetsu' && f.to === 'ginko' && f.slot === 'body');
        const tLook = (cs.cast?.rats || []).find((r) => r.who === 'tetsu')?.look;
        if (tLook !== 'tetsu_elder') problems.push(`${tag}: Tetsu is drawn as ${tLook}, not the elder`);
        if (fly) {
          haori.flight.push(Number(fly.u));
          haori.flightShot ??= shot;
        }
        if (at >= idx('CH5_end_s5')) {
          if (gw.body !== 'haoriGinko') problems.push(`${tag}: Ginko does not wear the haori (${JSON.stringify(gw)})`);
          else haori.ginkoFrom ??= shot;
          if (tw.body !== null) problems.push(`${tag}: Tetsu still wears his haori (${JSON.stringify(tw)})`);
          else haori.tetsuOffFrom ??= shot;
        } else if (at < idx('CH5_end_haori')) {
          if (gw.body) problems.push(`${tag}: Ginko wears the haori before the handover`);
          else if (tw.body === null) problems.push(`${tag}: Tetsu's haori is off before the handover`);
          else haori.before++;
        } else if (gw.body === 'haori' || gw.body === 'haoriGinko') haori.ginkoFrom ??= shot;
        const ln = q ? lastLine(t0) : null;
        if (ln && CAST.includes(ln.speaker)) {
          const { at, n } = bodies[ln.speaker];
          if (!n || !inFrame(sc.pts[at], W, H)) problems.push(`${tag}: ${ln.speaker} speaks (${ln.line}) with the head out of frame`);
        }
        const fb = (cs.shots || []).find((x) => x.id === shot);
        if (fb && fb.fallback && fb.fallback !== 'none') problems.push(`${tag}: camera fallback ${fb.fallback}`);
      }
    }
    const seg = tl.find((s) => s.id === shot);
    // P7-169: a still of the haori in the air between them (the flight's middle).
    const flying = (cs.cast?.passing || [])[0];
    if (flying && flying.u >= 0.45 && !stills.includes('m50_cut_haori_pass')) {
      stills.push('m50_cut_haori_pass');
      await S.shot('m50_cut_haori_pass');
    }
    if (seg && cs.dip < 0.05) {
      const end = seg.end - seg.start;
      if (!shotStills.a && cs.shotT >= Math.min(1.2, end * 0.3)) {
        shotStills.a = true;
        const name = `m50_cut_${shot.replace('CH5_end_', '')}_a`;
        stills.push(name);
        await S.shot(name);
      } else if (!shotStills.b && cs.shotT >= Math.max(end - 1.2, end * 0.6) && end - cs.shotT > 0.5) {
        shotStills.b = true;
        const name = `m50_cut_${shot.replace('CH5_end_', '')}_b`;
        stills.push(name);
        await S.shot(name);
      }
    }
    await S.frames(1);
  }
  summary.samples = samples;
  summary.perShot = Object.fromEntries(Object.entries(perShot).map(([k, v]) => [k, { n: v.samples, whole: v.whole, in: v.in, minLens: Object.fromEntries(Object.entries(v.minLens).map(([a, x]) => [a, Number(x.toFixed(2))])) }]));
  summary.crops = crops;
  summary.haori = haori;
  summary.problems = problems.length;
  summary.sheets = [{ name: 'sheet_m50_ceremony', title: `CH5_end, the den ceremony${NEG ? ' (negative control)' : ''}`, subtitle: `${samples} samples every 0.25 s, ${problems.length} bad`, rows: Array.from({ length: Math.ceil(stills.length / 4) }, (_, k) => ({ label: `${k + 1}`, shots: stills.slice(k * 4, k * 4 + 4) })) }];
  note(`ceremony: ${samples} samples; per shot ${JSON.stringify(summary.perShot)}; haori ${JSON.stringify(haori)}; problems ${problems.length}${problems.length ? `: ${problems.slice(0, 8).join('; ')}` : ''}`);
  if (NEG) {
    const named = Object.keys(crops).filter((k) => /^s3 ginko/.test(k));
    return named.length ? { ok: false, reason: `framing (negative control caught): the staged lens crops ${named.map((k) => `${k} ${crops[k]} samples`).join(', ')}; ${problems[0]}`, log, summary } : { ok: false, reason: `negative control NOT CAUGHT: crops ${JSON.stringify(crops)}`, log, summary };
  }
  if (samples < 150) return fail(`framing: only ${samples} samples`);
  if (problems.length) return { ok: false, reason: `framing: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
  if (!haori.ginkoFrom || !haori.tetsuOffFrom) return fail(`the haori never passed: ${JSON.stringify(haori)}`);
  // P7-169: the handover is seen: the haori flies from Tetsu to Ginko in CH5_end_haori over several samples.
  if (haori.flightShot !== 'CH5_end_haori' || haori.flight.length < 3) return fail(`the haori was not seen passing in CH5_end_haori: ${JSON.stringify({ shot: haori.flightShot, samples: haori.flight.length })}`);
  await reach('the mission complete', () => M().status === 'complete', 60000);
  return { ok: true, log, summary };
}

// ---- after the results: the cards, the credits, the closing card, the den ---------------------------------------------------
const cc = () => ui().chapterCard || {};
const cr = () => ui().credits || {};
async function pressRow(row) {
  const items = () => ui().results.items;
  for (let i = 0; i < 8 && ui().results.focus !== row; i++) await S.key(items().findIndex((it) => it.id === row) > items().findIndex((it) => it.id === ui().results.focus) ? 'ArrowDown' : 'ArrowUp');
  if (ui().results.focus !== row) throw new Error(`results focus ${ui().results.focus}, wanted ${row}`);
  await S.key('Enter');
}
const glyphs = (ja) => document.fonts.check('700 64px "Noto Sans JP"', ja);
/** A card on screen: its text and glyphs checked, a still (held), then skipped by Enter (`skip`) or watched to its end. */
async function card(i, want, shotName, skip) {
  const n0 = (cc().history || []).length;
  await reach(`card ${i} (${want.what})`, () => cc().visible && cc().phase === 'hold' && (want.chapter ? cc().chapter === want.chapter && cc().kind === want.kind : cc().card === want.card), 60000);
  const el = document.querySelector('#chapter-card');
  const text = el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  const g = glyphs(want.ja);
  note(`card ${i} ${want.what}: ${JSON.stringify({ chapter: cc().chapter, kind: cc().kind, card: cc().card, text: text.slice(0, 120), glyphs: g })}`);
  if (!text.includes(want.ja)) throw new Error(`card ${want.what} does not show ${want.ja}: ${text}`);
  if (!g) throw new Error(`card ${want.what}: the glyphs of ${want.ja} are not loaded (tofu risk)`);
  D.ui('chapterCardHold', { on: true });
  try {
    await S.shot(shotName);
    await wallWait(500);
  } finally {
    D.ui('chapterCardHold', { on: false });
  }
  if (skip) {
    const sk = await S.cardSkip(200);
    note(`Enter on card ${want.what}: ${sk.how || sk.reason}`);
    if (!sk.ok) throw new Error(`card ${want.what}: ${sk.reason}`);
  } else await reach(`card ${want.what} gone`, () => (cc().history || []).length > n0, 30000);
}

/** The roll: stills at its start, middle and end; `skip` presses Enter in the title's first view (nothing) and in the roll (skips). */
async function credits(prefix, skip) {
  await reach('the credits', () => cr().visible && cr().phase === 'title', 30000);
  const c0 = cr();
  note(`credits: ${JSON.stringify({ blocks: c0.blocks, replay: c0.replay, rollMs: c0.rollMs, totalMs: c0.totalMs, art: c0.art, backdrop: c0.backdrop, textPx: c0.textPx, skippable: c0.skippable })}`);
  if (!c0.blocks || c0.blocks[0] !== 'title' || !c0.blocks.includes('cast') || !c0.blocks.includes('thanks')) throw new Error(`the credits blocks ${JSON.stringify(c0.blocks)}`);
  // P7-169: 20 px or more at 1x (the 720p page was 17 px).
  if (c0.textPx !== null && c0.textPx < 20) throw new Error(`the credits text is ${c0.textPx} px (under 20 px at 1x)`);
  await wallWait(400);
  await S.shot(`${prefix}_start`);
  if (skip) {
    // The first roll of a save: Enter during the title's first full view does nothing.
    const before = cr().ranMs;
    await S.key('Enter');
    await S.frames(3);
    note(`Enter in the title's first view at ${before} ms: ${JSON.stringify({ visible: cr().visible, phase: cr().phase, skippable: cr().skippable })}`);
    if (!cr().visible || cr().phase === 'out' || cr().skippedAt !== null) throw new Error('Enter skipped the credits during their first full view');
  }
  await reach('the roll halfway', () => !cr().visible || cr().progress >= 0.5, 180000);
  await S.shot(`${prefix}_middle`);
  note(`middle: ${JSON.stringify({ middle: cr().middle, backdrop: cr().backdrop, progress: cr().progress, skippableAtMs: cr().skippableAtMs })}`);
  if (skip) {
    const w0 = performance.now();
    await S.key('Enter');
    await reach('the credits to leave on Enter', () => !cr().visible || cr().phase === 'out', 3000);
    note(`Enter in the roll: leaving after ${Math.round(performance.now() - w0)} ms`);
    await reach('the credits gone', () => !cr().visible, 10000);
    const h = cr().history.at(-1);
    if (!h || !h.skipped) throw new Error(`the credits did not end skipped: ${JSON.stringify(h)}`);
    return h;
  }
  await reach('the roll at its end', () => !cr().visible || cr().phase === 'end', 180000);
  await wallWait(800);
  await S.shot(`${prefix}_end`);
  note(`end: ${JSON.stringify({ middle: cr().middle, backdrop: cr().backdrop, progress: cr().progress })}`);
  await reach('the credits gone', () => !cr().visible, 30000);
  const h = cr().history.at(-1);
  if (!h || h.skipped) throw new Error(`the credits did not play to the end: ${JSON.stringify(h)}`);
  return h;
}

/** The den in the post game: Tetsu home without his haori, Ginko in it, no raid; a still of each (`<prefix>_tetsu`, `_ginko`). */
async function postGameDen(prefix) {
  await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 120000);
  await S.waitSim(1.5);
  const den = D.ui('den');
  const sv = save();
  const got = { look: den.look, aftermath: den.aftermath ? { on: den.aftermath.on ?? null } : null, clan: (den.clan || []).map((c) => c.id ?? c), eventsSeen: (sv.eventsSeen || []).filter((e) => /ending|credits/.test(e)) };
  note(`post game den: ${JSON.stringify(got)}`);
  summary.den = got;
  if (!den.look || den.look.raided !== false || den.look.tetsuHome !== true || den.look.ginkoHaori !== true) throw new Error(`the den look ${JSON.stringify(den.look)}`);
  if (den.look.tetsuBody !== null || !/haori_ginko/.test(String(den.look.ginkoBody))) throw new Error(`the haori: Tetsu ${den.look.tetsuBody}, Ginko ${den.look.ginkoBody}`);
  // Tetsu on his mat and Ginko at her spot, as the player sees them walking up (the follow view on Haru facing each).
  const at = (id) => (den.clan || []).find((c) => c.id === id);
  const t = at('tetsu');
  const g = at('ginko');
  if (!t || !g) throw new Error(`the clan in the post game den: ${JSON.stringify(den.clan)}`);
  // A still lens on each, a three quarter view of the face (P7-169: Tetsu the elder from the front, Ginko in the haori from her
  // earring side), the HUD off and Haru stood far off by Miso, so he is in neither and nobody turns to him.
  D.respawn('hub_at_miso');
  D.hud(false);
  try {
    // Tetsu faces -z on his mat: the lens in front of him and to his left, a little above his eyes (P7-216: from his right
    // the kettle filled the foreground).
    D.setCamera({ pos: [t.pos[0] + 0.17, t.pos[1] + 0.13, t.pos[2] - 0.29], target: [t.pos[0] + 0.03, t.pos[1] + 0.06, t.pos[2] - 0.03] });
    await S.frames(20);
    const ts = D.region('screenOf', { points: [[t.pos[0], t.pos[1] + 0.06, t.pos[2]]] });
    note(`den still tetsu: centre ${JSON.stringify(ts.pts?.[0] ? [Math.round(ts.pts[0].x), Math.round(ts.pts[0].y)] : null)} of ${ts.w}x${ts.h}`);
    await S.shot(`${prefix}_tetsu`);
    // Ginko faces -x by the hatch: the lens in front of her and to her left (+z: the earring ear), the haori on her back.
    D.setCamera({ pos: [g.pos[0] - 0.27, g.pos[1] + 0.12, g.pos[2] + 0.17], target: [g.pos[0] - 0.01, g.pos[1] + 0.055, g.pos[2]] });
    await S.frames(20);
    const gs = D.region('screenOf', { points: [[g.pos[0], g.pos[1] + 0.06, g.pos[2]]] });
    const hp = D.region('ratPoints');
    const hs = hp ? D.region('screenOf', { points: [hp.head, hp.back] }) : null;
    const haruIn = !!hs && hs.pts.some((p) => p.on && p.front !== false && p.x > 0 && p.x < hs.w && p.y > 0 && p.y < hs.h);
    note(`den still ginko: centre ${JSON.stringify(gs.pts?.[0] ? [Math.round(gs.pts[0].x), Math.round(gs.pts[0].y)] : null)}; Haru in frame ${haruIn}`);
    if (haruIn) throw new Error('Haru is in the post game still of Ginko');
    await S.shot(`${prefix}_ginko`);
  } finally {
    // A fixed lens holds the rig until the next respawn (knowledge: verify stills).
    D.respawn('hatch');
    D.hud(true);
  }
}

async function results(prefix) {
  await reach('the results card', () => ui().screen === 'results', 60000);
  await S.uiIdle('the results to draw in');
  const r = M().results || {};
  const sv = save();
  const got = { rankUp: r.rankUp ?? null, cards: (ui().results.cards || r.cards || null), unlocked: r.unlocked ?? [], cheese: sv.cheese, rank: sv.rank, dishes: sv.dishes, M50: sv.missions?.M50 ?? null, eventsSeen: (sv.eventsSeen || []).filter((e) => /ending|credits/.test(e)) };
  note(`results (save read back): ${JSON.stringify(got)}`);
  summary.results = got;
  if (!got.M50 || got.M50.completed !== true) throw new Error('the save has no M50 completion');
  if (got.rank !== 'wakagashira') throw new Error(`the rank is ${got.rank}, not wakagashira`);
  if (!(got.dishes || []).includes('oath_feast')) throw new Error(`no oath_feast in the save: ${JSON.stringify(got.dishes)}`);
  if (!got.eventsSeen.includes('ch5_ending')) throw new Error('the ceremony did not set ch5_ending');
  if (!/wakagashira/i.test(String(got.rankUp))) throw new Error(`the results' rank card does not show Wakagashira: ${JSON.stringify(got.rankUp)}`);
  await S.shot(`${prefix}_results`);
  const items = ui().results.items.map((it) => `${it.id}${it.disabled ? ' (off)' : ''}`);
  note(`results rows ${JSON.stringify(items)}`);
  if (items.some((x) => x.startsWith('next'))) throw new Error(`the results offer Next after the last job: ${JSON.stringify(items)}`);
  return got;
}

const sampler = () => {
  const order = [];
  let on = true;
  const tick = () => {
    if (!on) return;
    const t = D.ui('transition')?.phase ?? 'play';
    const c = ui().chapterCard || {};
    const name = t === 'card' ? (c.card ? `card:${c.card}` : `card:ch${c.chapter}_${c.kind}`) : t === 'cutscene' ? `cutscene:${cut().id}` : t;
    if (order[order.length - 1] !== name) order.push(name);
    requestAnimationFrame(tick);
  };
  tick();
  return { stop: () => ((on = false), order) };
};
const WANT_ORDER = ['cutscene:CH5_end', 'beat', 'results', 'card:ch5_complete', 'credits', 'card:ending_close', 'loading'];
const orderProblem = (order) => {
  let i = 0;
  for (const p of order) if (p === WANT_ORDER[i]) i++;
  return i === WANT_ORDER.length ? null : `the order ${order.join(' > ')} does not run ${WANT_ORDER.join(' > ')}`;
};

async function skipRun() {
  D.ui('den', { save: { completed: CORE_BEFORE, cardsSeen: CARDS_SEEN, rank: 'made_rat', eventsSeen: DEN_SEEN } });
  const s0 = save();
  const before = { cheese: s0.cheese ?? 0, m50: s0.missions?.M50?.completed === true, rank: s0.rank };
  note(`before: ${JSON.stringify(before)}`);
  if (before.m50) return fail('the save already holds M50');
  await toCeremony();
  const rec = sampler();
  await until('the first shot', () => cut().shot === 'CH5_end_s1', 10);
  await S.waitSim(1.5);
  await holdEnter('the ceremony skipped by Enter', () => !cut().playing, 10000);
  const end = D.events().filter((e) => e.type === 'cutscene:end').at(-1)?.data;
  note(`cutscene:end ${JSON.stringify(end)}`);
  if (!end || end.id !== 'CH5_end' || end.skipped !== true) return fail('the ceremony did not end skipped');
  await reach('the mission complete', () => M().status === 'complete', 30000);
  await reach('the end beat', () => ui().screen === 'missionEnd' || ui().screen === 'results', 15000);
  if (ui().screen === 'missionEnd') {
    await wallWait(650);
    await S.key('Enter');
    await reach('the results after Enter in the end beat', () => ui().screen === 'results', 4000);
  }
  const got = await results('ending_credits');
  got.cheesePaid = got.cheese - before.cheese;
  if (got.cheesePaid < 100) return fail(`the run paid ${got.cheesePaid} cheese, not 100`);
  await pressRow('den');
  await card(1, { what: 'Chapter 5 complete', chapter: 5, kind: 'complete', ja: '溝の誓い' }, 'ending_credits_card_ch5', true);
  const ch = await credits('ending_credits_credits', true);
  note(`credits history ${JSON.stringify(ch)}`);
  await card(2, { what: 'the closing card', card: 'ending_close', ja: '鼠' }, 'ending_credits_closing', true);
  await postGameDen('ending_credits_den');
  const order = rec.stop();
  summary.order = order;
  note(`order ${order.join(' > ')}`);
  const op = orderProblem(order);
  if (op) return fail(op);
  // The title's Extras > Credits: a replay, skippable at once, back to the title.
  await S.key('Escape');
  await reach('the pause menu', () => ui().screen === 'pause', 5000);
  for (let i = 0; i < 10 && ui().pause.focus !== 'quit'; i++) await S.key('ArrowDown');
  await S.key('Enter');
  await reach('the title', () => ui().screen === 'title' && ui().title, 15000);
  for (let i = 0; i < 10 && ui().title.focus !== 'extras'; i++) await S.key('ArrowDown');
  const rows = ui().title.items.map((it) => it.id);
  note(`title rows ${JSON.stringify(rows)}`);
  if (ui().title.focus !== 'extras') return fail(`no Extras on the title: ${JSON.stringify(rows)}`);
  await S.key('Enter');
  await reach('the Extras page', () => ui().title.page === 'title_extras', 5000);
  const extras = ui().title.items.map((it) => `${it.id}:${it.label}`);
  note(`extras ${JSON.stringify(extras)}`);
  if (!extras.some((x) => x.startsWith('credits:'))) return fail(`Extras does not list Credits: ${JSON.stringify(extras)}`);
  for (let i = 0; i < 4 && ui().title.focus !== 'credits'; i++) await S.key('ArrowDown');
  await S.key('Enter');
  await reach('the credits from the title', () => cr().visible, 10000);
  await wallWait(700);
  await S.shot('ending_credits_extras');
  const rp = cr();
  if (!rp.replay || !rp.skippable) return fail(`the title's credits are not a replay skippable at once: ${JSON.stringify({ replay: rp.replay, skippable: rp.skippable, phase: rp.phase })}`);
  await S.key('Enter');
  await reach('the title again', () => !cr().visible && ui().screen === 'title', 10000);
  note(`title credits: ${JSON.stringify(cr().history.at(-1))}`);
  return { ok: true, log, summary };
}

async function missionTail() {
  const rec = sampler();
  const got = await results('m50_end');
  // The mission run starts on a fresh save: the story's earlier core jobs are marked done (staging) so the Chapter 5 complete
  // card is due, as on a player's save that reached M50.
  D.ui('den', { save: { completed: CORE_BEFORE, eventsSeen: [...new Set([...(save().eventsSeen || []), ...DEN_SEEN])] } });
  await pressRow('den');
  await card(1, { what: 'Chapter 5 complete', chapter: 5, kind: 'complete', ja: '溝の誓い' }, 'm50_end_card_ch5', false);
  await credits('m50_credits', false);
  await card(2, { what: 'the closing card', card: 'ending_close', ja: '鼠' }, 'm50_end_closing', false);
  await postGameDen('m50_end_den');
  const order = rec.stop();
  summary.order = order;
  note(`order ${order.join(' > ')}`);
  const want = WANT_ORDER.slice(2);
  let i = 0;
  for (const p of order) if (p === want[i]) i++;
  if (i < want.length) return fail(`the order ${order.join(' > ')} does not run ${want.join(' > ')}`);
  void got;
  return { ok: true, log, summary };
}

try {
  if (MODE === 'framing') return await framing();
  if (MODE === 'skip') return await skipRun();
  return await missionTail();
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
