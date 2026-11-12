// P5-034 M40 "King of the Gutter" ending: the Chapter 4 finale CH4_end. Page side: the body of an async function; lockstep.
// The scenario starts M40 at cp_phase3 (Gonzo's flood phase). Staging only: the save holds Chapters 1 to 4 done but M40
// (so its results finish the chapter), the boss brain is stopped (`region('gonzo', {op: 'brain', on: false})`: the fight is
// the bot run's job, m40_skilled) and phase 3 is forced done (debug), so the finale CH4_end plays on m40_end with no step
// between, as after the real win. Two modes (window.__m40Finale):
//   framing (m40_finale_framing) the cutscene plays to its end; every 0.25 s of cutscene time from its first frame to its last:
//            each shot's stage (Haru, Gonzo, by shot; P7-191: s6 is Haru alone) inside the lens (on screen, clear of the letterbox bars) in every sample
//            of the shot (no pop in or out), the speaker of the line up on screen (Ginko is the handler: offscreen), the
//            subtitle box never over Haru's or Gonzo's face, the lens 0.6 m or more from Haru and never inside Gonzo, no
//            camera fallback, and every other actor in the arena (grunts, cats) counted on screen (none may walk in). A
//            still every second of cutscene time (sheet_m40_finale_framing). Negative control NEZUMI_QUERY=m40finaleneg=1
//            drags Gonzo 2.5 m off his spot for 1 s in s5: the check must FAIL.
//   skip    (m40_finale_skip) the cutscene is skipped by holding Enter like a player (after its first shot); the end beat is
//            skipped by Enter; the results: the save read back pays 80 cheese, M40 done, Gonzo's foil tooth owned and listed
//            as unlocked, the rank still made_rat; Back to den (keyboard): Chapter 4 complete (水没区) then the Chapter 5 card
//            (溝の誓い; Next to M41 is offered since P6-012), each skipped by Enter within 200 ms, both marked seen; phases results > card >
//            card > loading, the den playable. Shots m40_finale_skip_s1, _results, _card_ch4 (P6-012: the Chapter 5 card waits for M41's start).
const D = window.__nezumi.debug;
const S = window.__sim;
const MODE = String(window.__m40Finale || 'framing') === 'skip' ? 'skip' : 'framing';
const NEG = /[?&]m40finaleneg=1/.test(location.search);
const log = [];
const summary = { mode: MODE, neg: NEG };
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const save = () => D.mission('save');
const boss = () => D.region('boss');
const ctx = () => `${M().status} ${M().objective?.id} | ${D.state().region} | cut ${cut().playing ? `${cut().shot} ${cut().shotT}` : 'none'} | ${ui().screen} | gonzo ${JSON.stringify(boss()?.gonzo ? { pos: boss().gonzo.pos, act: boss().gonzo.act } : null)}`;
const fail = (reason) => ({ ok: false, reason: `${reason} (${ctx()})`, log, summary });
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const reach = async (what, done, wallMs = 30000) => {
  const w0 = performance.now();
  for (;;) {
    if (done()) return;
    if (performance.now() - w0 > wallMs) throw new Error(`no ${what} after ${Math.round(wallMs / 1000)} s: ${ctx()} | transition ${JSON.stringify(D.ui('transition'))}`);
    await S.frames(1);
  }
};
const wallWait = (ms) => new Promise((r) => setTimeout(r, ms));
// The core missions of Chapters 1 to 4 before M40 (docs/CORE_30.md and the Chapter 4 plan).
const DONE_BEFORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30', 'M31', 'M33', 'M35', 'M38'];
const CARDS_SEEN = ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'];

/** Who must be inside the lens in each shot (CH4_end.json's framing), and the speakers by line id. */
const STAGE = {
  CH4_end_s1: ['haru', 'gonzo'],
  CH4_end_s2: ['haru'],
  CH4_end_s3: ['gonzo'],
  CH4_end_s4: ['gonzo'],
  CH4_end_s5: ['haru', 'gonzo'],
  CH4_end_s6: ['haru'], // P7-191: Haru close at the rim as the storm fades (Gonzo below, out of frame)
  CH4_end_s7: ['haru', 'gonzo'],
};
const OFFSCREEN = new Set(['ginko']);

/** Starts the finale as after the won fight: the brain off, phase 3 done (debug); returns once CH4_end plays. */
async function startFinale() {
  D.ui('setting', { path: 'access.subtitles', value: true });
  const m0 = M();
  if (m0.id !== 'M40' || m0.checkpoint !== 'cp_phase3') throw new Error(`not M40 at cp_phase3: ${m0.id} ${m0.checkpoint}`);
  await until('phase 3 up', () => M().objective?.id === 'm40_phase3', 10);
  await until('the fight on', () => !!boss()?.brain, 10);
  D.region('gonzo', { op: 'brain', on: false });
  D.mission('skipDialogue');
  D.mission('complete', { id: 'm40_phase3' });
  await until('the finale', () => cut().playing && cut().id === 'CH4_end', 12, { wallMs: 60000 });
  if (M().objective?.id !== 'm40_end') throw new Error(`the finale plays on objective ${M().objective?.id}, not m40_end`);
  const tl = cut().timeline || [];
  if (tl.some((s) => s.card)) throw new Error(`the finale still holds chapter cards: ${JSON.stringify(tl.map((s) => s.id))}`);
  return tl;
}

// ---- framing ---------------------------------------------------------------------------------------------------------------
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
const lastLine = (t0) => {
  const l = D.events().filter((e) => e.type === 'dialogue:line' && e.t >= t0).at(-1);
  return l ? l.data : null;
};

async function framing() {
  const tl = await startFinale();
  const t0 = S.clock().t;
  note(`CH4_end timeline ${JSON.stringify(tl.map((s) => [s.id, s.start, s.end]))}`);
  const problems = [];
  const perShot = {};
  const others = { seen: 0, ids: new Set() };
  let samples = 0;
  let nextAt = 0;
  let stills = 0;
  let nextStill = 0.6;
  const stillList = [];
  let negDone = false;
  let negFrom = null;
  let home = null;
  while (cut().playing) {
    const cs = cut();
    const ct = cs.t;
    // Negative control: Gonzo dragged 2.5 m off his spot for 1 s of s5 (the stage check must catch it).
    if (NEG && !negDone && cs.shot === 'CH4_end_s5' && cs.shotT > 1.0) {
      const g = boss().gonzo;
      if (negFrom === null) {
        home = { at: g.pos, yaw: g.yaw };
        D.region('gonzo', { op: 'place', at: [g.pos[0] - 2.5, g.pos[1], g.pos[2] - 1.5], yaw: g.yaw });
        negFrom = ct;
        note('NEG: Gonzo dragged 2.5 m off his spot');
      } else if (ct - negFrom > 1.0) {
        D.region('gonzo', { op: 'place', at: home.at, yaw: home.yaw });
        negDone = true;
      }
    }
    if (ct >= nextAt && cs.dip < 0.05) {
      nextAt = Math.floor(ct / 0.25 + 1e-6) * 0.25 + 0.25;
      samples++;
      const shot = cs.shot || '?';
      const ps = (perShot[shot] = perShot[shot] || { samples: 0, on: { haru: 0, gonzo: 0 }, minHaruLens: Infinity });
      ps.samples++;
      const p = D.state().player.pos;
      const pr = D.region('gonzo', { op: 'probe' });
      const g = pr && pr.info ? pr.info.pos : null;
      const head = pr && pr.skull ? pr.skull : null;
      const rats = ((D.region('rivals') || {}).rats || []).filter((r) => r.alive !== false && r.mode !== 'gone');
      const pts = [
        [p[0], p[1] + 0.06, p[2]],
        [p[0], p[1] + 0.1, p[2]],
        g ? [g[0], g[1] + 0.08, g[2]] : [0, -50, 0],
        head ? [head[0], head[1] + 0.02, head[2]] : [0, -50, 0],
        ...rats.map((r) => [r.pos[0], r.pos[1] + 0.07, r.pos[2]]),
      ];
      const sc = D.region('screenOf', { points: pts });
      const H = sc.h;
      const lens = (i) => sc.pts[i];
      // Inside the lens: on screen and clear of the letterbox bars (10% each).
      const inLens = (q) => q.on && q.y > H * 0.1 && q.y < H * 0.9;
      const on = { haru: inLens(lens(0)), gonzo: !!g && (inLens(lens(2)) || inLens(lens(3))) };
      for (const k of ['haru', 'gonzo']) if (on[k]) ps.on[k]++;
      ps.minHaruLens = Math.min(ps.minHaruLens, lens(0).dist);
      const want = STAGE[shot] || [];
      for (const k of want) if (!on[k]) problems.push(`${ct.toFixed(2)} s ${shot}: ${k} is not in the lens (${JSON.stringify(k === 'haru' ? lens(0) : lens(3))})`);
      // The lens never too near: Haru 0.6 m or more, never inside Gonzo.
      if (lens(0).front && lens(0).dist < 0.6) problems.push(`${ct.toFixed(2)} s ${shot}: the lens is ${lens(0).dist} m from Haru (under 0.6)`);
      if (g && lens(2).dist < 0.25) problems.push(`${ct.toFixed(2)} s ${shot}: the lens is inside Gonzo (${lens(2).dist} m)`);
      // The speaker of the line on screen in the lens, and no subtitle over a face.
      const q = subRect();
      const ln = q ? lastLine(t0) : null;
      if (ln && !OFFSCREEN.has(ln.speaker)) {
        const who = ln.speaker === 'gonzo' ? 'gonzo' : ln.speaker === 'haru' ? 'haru' : null;
        if (who && !on[who]) problems.push(`${ct.toFixed(2)} s ${shot}: ${who} speaks (${ln.line}) outside the lens`);
      }
      if (q) {
        if (lens(1).on && inRect(q, lens(1).x, lens(1).y)) problems.push(`${ct.toFixed(2)} s ${shot}: the subtitle box is over Haru's face`);
        if (head && lens(3).on && inRect(q, lens(3).x, lens(3).y)) problems.push(`${ct.toFixed(2)} s ${shot}: the subtitle box is over Gonzo's face`);
      }
      // Any other actor in the arena (a grunt left over) inside the lens: none may walk in.
      rats.forEach((r, i) => {
        if (inLens(lens(4 + i))) {
          others.seen++;
          others.ids.add(r.id);
          problems.push(`${ct.toFixed(2)} s ${shot}: ${r.id} walked into the lens`);
        }
      });
      const fb = (cs.shots || []).find((x) => x.id === shot);
      if (fb && fb.fallback && fb.fallback !== 'none') problems.push(`${ct.toFixed(2)} s ${shot}: camera fallback ${fb.fallback}`);
    }
    if (ct >= nextStill && cs.dip < 0.05 && ct >= 0.6 && ct <= (cs.total ?? 99) - 1.0) {
      nextStill = Math.floor(ct - 0.6) + 1.6;
      stills++;
      const name = `m40_finale_framing_${String(stills).padStart(2, '0')}`;
      stillList.push({ name, t: ct, shot: cs.shot });
      await S.shot(name);
    }
    await S.frames(1);
  }
  const rows = [];
  for (let i = 0; i < stillList.length; i += 6) {
    const part = stillList.slice(i, i + 6);
    rows.push({ label: `${part[0].t.toFixed(0)}-${part[part.length - 1].t.toFixed(0)} s`, sub: part.map((x) => `${x.t.toFixed(1)}: ${String(x.shot).replace('CH4_end_', '')}`).join('  '), shots: part.map((x) => x.name) });
  }
  summary.sheets = [{ name: 'sheet_m40_finale_framing', title: `CH4_end framing${NEG ? ' (negative control: Gonzo dragged off in s5)' : ''}`, subtitle: 'a still every second of cutscene time (the check samples every 0.25 s)', times: Array.from({ length: 6 }, (_, j) => `+${j} s`), tile: [320, 180], rows }];
  summary.samples = samples;
  summary.perShot = perShot;
  summary.others = { seen: others.seen, ids: [...others.ids] };
  summary.problems = problems.length;
  note(`framing: ${samples} samples every 0.25 s; per shot ${JSON.stringify(Object.fromEntries(Object.entries(perShot).map(([k, v]) => [k, { samples: v.samples, on: v.on, minHaruLens: Number.isFinite(v.minHaruLens) ? v.minHaruLens : null }])))}; other actors in the lens ${others.seen}; stills ${stills}; problems ${problems.length}${problems.length ? `: ${problems.slice(0, 6).join('; ')}` : ''}`);
  if (samples < 150) return fail(`framing: only ${samples} samples (the cutscene runs over 40 s)`);
  if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
  if (NEG) return { ok: false, reason: 'negative control: Gonzo dragged off his spot was not caught', log, summary };
  await until('the mission complete', () => M().status === 'complete', 20, { wallMs: 60000 });
  return { ok: true, log, summary };
}

// ---- skip ------------------------------------------------------------------------------------------------------------------
async function skip() {
  D.ui('den', { save: { completed: DONE_BEFORE, cardsSeen: CARDS_SEEN, rank: 'made_rat' } });
  const s0 = save();
  const before = { cheese: s0.cheese ?? 0, m40: s0.missions?.M40?.completed === true, rank: s0.rank, owned: [...(s0.cosmetics?.owned ?? [])] };
  note(`before: ${JSON.stringify(before)}`);
  if (before.m40) return fail('the save already holds M40 before the run');
  if (before.rank !== 'made_rat') return fail(`the debug save's rank is ${before.rank}, not made_rat`);
  await startFinale();
  const t0 = S.clock().t;
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);
  await until('the first shot', () => cut().shot === 'CH4_end_s1', 10);
  await S.waitSim(2.2);
  const b1 = boss();
  note(`s1: gonzo ${JSON.stringify(b1 && { pos: b1.gonzo.pos, act: b1.gonzo.act, face: b1.gonzo.face, staged: b1.staged })}, haru ${JSON.stringify(D.state().player.pos)}`);
  if (!b1 || b1.gonzo.act !== 'fall' || !b1.staged) return fail(`Gonzo is not down in the first shot: ${JSON.stringify(b1 && b1.gonzo.act)}`);
  await S.shot('m40_finale_skip_s1');
  const phases = [];
  let sampling = true;
  const sample = () => {
    if (!sampling) return;
    const p = D.ui('transition')?.phase ?? 'play';
    if (phases[phases.length - 1] !== p) phases.push(p);
    requestAnimationFrame(sample);
  };
  sample();
  // Skip: Enter held like a player (the cutscene's hold to skip), let go once it ends.
  const w0 = performance.now();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
  try {
    await until('the skip', () => !cut().playing, 10);
  } finally {
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  }
  const holdMs = Math.round(performance.now() - w0);
  const end = since().filter((e) => e.type === 'cutscene:end');
  note(`cutscene:end ${JSON.stringify(end.map((e) => e.data))} after holding Enter ${holdMs} ms`);
  if (end.length !== 1 || end[0].data.id !== 'CH4_end' || end[0].data.skipped !== true) return fail('the finale did not end skipped');
  await until('the mission complete', () => M().status === 'complete', 10);
  // The end beat: Enter skips it to the results card after its short minimum.
  await reach('the end beat', () => ui().screen === 'missionEnd' || ui().screen === 'results', 15000);
  if (ui().screen === 'missionEnd') {
    await wallWait(650);
    const wb = performance.now();
    await S.key('Enter');
    await reach('the results after Enter in the end beat', () => ui().screen === 'results', 4000);
    note(`end beat skipped by Enter: results ${Math.round(performance.now() - wb)} ms after the press`);
  }
  if (phases.includes('card')) return fail(`a chapter card came before the results: ${phases.join(' > ')}`);
  const s1 = save();
  const unlocked = M().results?.unlocked ?? [];
  const got = { cheese: (s1.cheese ?? 0) - before.cheese, m40: s1.missions?.M40 ?? null, rank: s1.rank, owned: (s1.cosmetics?.owned ?? []).filter((x) => !before.owned.includes(x)), unlocked, rewardsApplied: (s1.rewardsApplied ?? []).includes('M40') };
  note(`after (save read back): ${JSON.stringify(got)}`);
  summary.save = got;
  if (!got.m40 || got.m40.completed !== true) return fail(`the save has no M40 completion: ${JSON.stringify(got.m40)}`);
  if (got.cheese < 80) return fail(`the run paid ${got.cheese} cheese, not the 80 of the reward`);
  if (!(s1.cosmetics?.owned ?? []).includes('foil_tooth')) return fail(`foil_tooth is not owned: ${JSON.stringify(s1.cosmetics?.owned)}`);
  if (got.rank !== before.rank) return fail(`the rank changed: ${before.rank} to ${got.rank} (Made Rat stays)`);
  if (!unlocked.some((n) => /tooth/i.test(n))) return fail(`the results do not list Gonzo's foil tooth as unlocked: ${JSON.stringify(unlocked)}`);
  await S.uiIdle('the results to draw in');
  await S.shot('m40_finale_skip_results');
  const r = ui().results;
  const next = (r.items || []).find((it) => it.id === 'next');
  note(`results rows ${JSON.stringify((r.items || []).map((it) => `${it.id}${it.disabled ? ' (off)' : ''}`))}`);
  // P6-012: M41 is built, so the results offer Next to it, and the Back to den path shows only Chapter 4 complete: the
  // Chapter 5 start card waits for M41's first start (it showed on the den path only while M41 was not built).
  if (!next || next.disabled) return fail('the results do not offer Next to M41 after M40 (M41 is built since P6-012)');
  const at = (id) => r.items.findIndex((it) => it.id === id);
  if (at('den') < 0) return fail(`no Back to den row: ${JSON.stringify(r.items)}`);
  for (let i = 0; i < 6 && ui().results.focus !== 'den'; i++) await S.key(at('den') > at(ui().results.focus) ? 'ArrowDown' : 'ArrowUp');
  if (ui().results.focus !== 'den') return fail(`results focus ${ui().results.focus}, wanted den`);
  const cc = () => ui().chapterCard || {};
  const hist0 = (cc().history || []).length;
  await S.key('Enter');
  const wantCards = [{ chapter: 4, kind: 'complete', ja: '水没区', shot: 'm40_finale_skip_card_ch4' }];
  for (let i = 1; i <= wantCards.length; i++) {
    const w = wantCards[i - 1];
    await reach(`chapter card ${i}`, () => cc().visible && (cc().history || []).length - hist0 === i - 1 && cc().phase === 'hold', 30000);
    const el = document.querySelector('#chapter-card');
    const text = el ? el.textContent || '' : '';
    note(`card ${i}: ${JSON.stringify({ chapter: cc().chapter, kind: cc().kind, text: text.replace(/\s+/g, ' ').trim().slice(0, 120) })}`);
    if (cc().chapter !== w.chapter || cc().kind !== w.kind) return fail(`chapter card ${i} is ${cc().chapter} ${cc().kind}, wanted ${w.chapter} ${w.kind}`);
    if (!text.includes(w.ja)) return fail(`chapter card ${i} does not show ${w.ja}: ${text}`);
    // The glyph test (chapter_card.js): the title's Japanese glyphs loaded from the bundled Noto Sans JP when the card draws.
    const glyphs = document.fonts.check('700 64px "Noto Sans JP"', w.ja);
    note(`card ${i}: glyphs of ${w.ja} loaded ${glyphs}`);
    if (!glyphs) return fail(`chapter card ${i}: the glyphs of ${w.ja} are not loaded (tofu risk)`);
    D.ui('chapterCardHold', { on: true });
    try {
      await S.shot(w.shot);
      await wallWait(600);
    } finally {
      D.ui('chapterCardHold', { on: false });
    }
    const sk = await S.cardSkip(200);
    note(`Enter on card ${i}: ${sk.how || sk.reason}`);
    if (!sk.ok) return fail(`chapter card ${i}: ${sk.reason}`);
  }
  await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 90000);
  sampling = false;
  const seen = save().cardsSeen ?? [];
  note(`phases ${phases.join(' > ')}; cards seen ${JSON.stringify(seen)}`);
  if (!seen.includes('ch4_complete')) return fail(`the Chapter 4 card is not marked seen: ${JSON.stringify(seen)}`);
  if (seen.includes('ch5_start')) return fail(`the Chapter 5 start card was marked seen on the den path (it waits for M41's start): ${JSON.stringify(seen)}`);
  let i = 0;
  for (const p of phases) if (p === ['results', 'card', 'loading'][i]) i++;
  if (i < 3) return fail(`phases ${phases.join(' > ')} do not run results > card > loading`);
  return { ok: true, log, summary };
}

try {
  return MODE === 'skip' ? await skip() : await framing();
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
