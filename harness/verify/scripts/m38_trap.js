// P5-024 M38 "Bathhouse Truce": the meeting, the trap, the cat, the shield fight and the escape to the sump, from cp_door (the
// staff door's gap, Ginko behind). Page side: the body of an async function; lockstep. Haru moves only through debug.input
// (move, look, throw, block, attack, ui_confirm); the staging is the debug start at cp_door. Two modes (window.__m38Trap):
//   shield   (m38_shield_fight) the meeting's cutscene is SKIPPED (ui_confirm held): the trap is still sprung (trap_sprung
//            skipped true, trap_closed, the two door grunts in their stare down, the cat springing to its post, two fish
//            scraps ready); a scrap past the cat turns it (cat_turned); the two grunts come and shield_lab's blocker bot (block
//            on a red flash after 0.2 s, else close in and tap attack; never dodges) beats them: both beaten, Haru on 1 pip or
//            more, Ginko never hurt (no ally:hurt, 3 pips), the turned cat lying by the firebox. Shots m38_shield_block,
//            m38_shield_after, m38_shield_cat.
//   framing  (m38_framing) the cutscene plays; every 0.25 s of sim from the walk in to the sump: in play Haru whole in the
//            frame (his drawn body, ratDrawn) and never under the subtitle box, Ginko never covering him and the lens never inside her, the grunts, the
//            cat and the attendant never hiding him and the lens never inside them (moving actors: Ginko following, the cat's
//            ambush and meal, the grunts' rush, the attendant on his lane); in the cutscene each shot's subjects on screen and
//            the line's speaker's face never under the subtitle box, the lens never inside an actor. The actors on screen per
//            shot are quoted. Negative control NEZUMI_QUERY=m38framingneg=1 pins Ginko between the lens and Haru for 1 s of
//            sim on the escape: the check must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const MODE = String(window.__m38Trap || 'shield') === 'framing' ? 'framing' : 'shield';
const NEG = /[?&]m38framingneg=1/.test(location.search);
const log = [];
const summary = { mode: MODE, neg: NEG };
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-5).join(' / ')}`, log, summary });
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const M = () => D.mission('state');
const ui = () => D.ui('state');
const player = () => D.state().player;
const pos = () => player().pos;
const mc = () => ((D.region('marketCat') || {}).cats || []).find((c) => c.id === 'market_cat');
const ally = () => D.region('ally');
const att = () => {
  const a = D.region('aiState', { id: 'attendant' });
  return Array.isArray(a) ? a[0] : null;
};
const rivals = () => (D.region('rivals') || { rats: [] }).rats.filter((r) => r.id === 'm38_grunt_a' || r.id === 'm38_grunt_b');
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mev = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type);
const camYaw = () => D.region('cameraYaw');
const cut = () => D.state().cutscene;
const why = () => `rat ${JSON.stringify(pos().map(r2))} ${player().mode}, mission ${M().status} ${M().objective && M().objective.id}, cat ${mc() ? mc().state : '-'}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const move = (dx, dz, k = 1) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx / len) * right[0] + (dz / len) * right[1]) * k, ((dx / len) * fwd[0] + (dz / len) * fwd[1]) * k]);
};
const clear = () => {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  for (const k of ['attack', 'dodge', 'block', 'sprint', 'sneak', 'throw', 'ui_confirm']) D.input(k, false);
};

// ---- Framing samples (every 0.25 s of sim while the window is open) -----------------------------------------------------
const problems = [];
const trail = [];
const perShot = {};
const seen = { ginko: { on: 0, enters: 0, was: null }, cat: { on: 0, enters: 0, was: null }, grunts: { on: 0, enters: 0, was: null }, attendant: { on: 0, enters: 0, was: null } };
let win = false;
let pinning = false;
let nextAt = 0;
let samples = 0;
/** Where M38_trap.json places its cast rats per shot (the grunts cut in behind the rats in s3, back in the doorway in s5). */
const CAST0 = { envoy: [12.9, 0, 3.38], ginko: [13.3, 0, 4.15] };
const CAST3 = { ...CAST0, grunt1: [12.4, 0, 5.5], grunt2: [13.1, 0, 5.65], grunt3: [11.9, 0, 5.85] };
const CAST_AT = { M38_trap_s1: CAST0, M38_trap_s2: CAST0, M38_trap_s3: CAST3, M38_trap_s4: CAST3, M38_trap_s5: { ginko: [13.3, 0, 4.15], grunt1: [11.8, 0, 7.05], grunt2: [12.45, 0, 7.6] } };
/** Who is on stage per shot (M38_trap.json's note): only these are looked for on screen. */
const STAGE = {
  M38_trap_s1: ['haru', 'ginko', 'envoy', 'cat'],
  M38_trap_s2: ['haru', 'ginko', 'envoy', 'cat'],
  M38_trap_s3: ['haru', 'ginko', 'envoy', 'grunt1', 'grunt2', 'grunt3', 'cat'],
  M38_trap_s4: ['haru', 'ginko', 'envoy', 'grunt1', 'grunt2', 'grunt3', 'cat'],
  M38_trap_s5: ['haru', 'ginko', 'grunt1', 'grunt2', 'cat'],
};
const SUBJECTS = { M38_trap_s1: ['haru', 'ginko', 'envoy'], M38_trap_s2: ['envoy'], M38_trap_s3: ['haru', 'ginko', 'grunt1', 'grunt2'], M38_trap_s4: ['envoy'], M38_trap_s5: ['haru', 'grunt1', 'grunt2'] };
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
const lastLine = () => {
  const l = D.events().filter((e) => e.type === 'dialogue:line').at(-1);
  return l ? l.data : null;
};
const track = (k, on) => {
  const s = seen[k];
  if (on) s.on++;
  if (s.was === false && on) s.enters++;
  s.was = on;
};
const sample = () => {
  samples++;
  const t = now();
  const p = pos();
  const cs = cut();
  const q = subRect();
  if (cs) {
    // The cutscene: who is on screen this shot, each subject on screen, the speaker's face never under the subtitle box.
    const shotId = cs.shot || '?';
    const c = mc();
    const names = STAGE[shotId] || ['haru', 'ginko', 'envoy', 'grunt1', 'grunt2', 'grunt3', 'cat'];
    const CAST = CAST_AT[shotId] || CAST0;
    const at = (n) => (n === 'haru' ? p : n === 'cat' ? (c ? c.pos : null) : CAST[n] || null);
    const pts = names.map((n) => at(n)).map((a) => (a ? [a[0], a[1] + (a === (c && c.pos) ? 0.18 : 0.07), a[2]] : [0, -50, 0]));
    const sc = D.region('screenOf', { points: pts });
    const on = names.filter((n, i) => at(n) && sc.pts[i].on && sc.pts[i].front);
    const ps = (perShot[shotId] = perShot[shotId] || { samples: 0, on: {} });
    ps.samples++;
    for (const n of on) ps.on[n] = (ps.on[n] || 0) + 1;
    names.forEach((n, i) => {
      if (at(n) && sc.pts[i].front && sc.pts[i].dist < 0.08) problems.push(`${t.toFixed(2)} s ${shotId}: the lens is inside ${n} (${sc.pts[i].dist} m)`);
    });
    const ln = lastLine();
    if (ln && q) {
      const who = ln.speaker === 'dobu_envoy' ? 'envoy' : ln.speaker;
      const i = names.indexOf(who);
      if (i >= 0 && at(who) && sc.pts[i].on && inRect(q, sc.pts[i].x, sc.pts[i].y)) problems.push(`${t.toFixed(2)} s ${shotId}: the subtitle box is over ${who}'s face`);
    }
    return;
  }
  const rs = D.region('ratScreen');
  const rd = D.region('ratDrawn');
  const g = att();
  const c = mc();
  const gr = rivals().filter((r) => r.alive && r.mode !== 'gone');
  const others = [];
  if (g) others.push(['attendant', [g.pos[0], g.pos[1] + 0.25, g.pos[2]]], ['attendant', [g.pos[0], g.pos[1] + 0.95, g.pos[2]]]);
  if (c) others.push(['cat', [c.pos[0], c.pos[1] + 0.18, c.pos[2]]]);
  for (const r of gr) others.push(['grunts', [r.pos[0], r.pos[1] + 0.07, r.pos[2]]]);
  const sc = D.region('screenOf', { points: [[p[0], p[1] + 0.06, p[2]], ...others.map((o) => o[1])] });
  const W = sc.w;
  const H = sc.h;
  // Haru's drawn body (fur and eyes, the tail excluded: ratDrawn) whole in the frame and clear of the subtitle box.
  const body = rd && rd.x1 > rd.x0 ? rd : null;
  const haru = !!rs && rs.visible && !!body && body.x0 >= 0 && body.y0 >= 0 && body.x1 <= W && body.y1 <= H;
  const haruLens = sc.pts[0].dist;
  // The known slide trail (ISSUES, P5-024): on the drain slide the follow camera's vertical deadzone eases toward the feet
  // (`CAM_FEEL.deadzone.slopeStep` 0.012 m a step; the slide drops about 0.018), so for a moment at the chute's foot the body's
  // lower half dips under the frame's bottom edge. Counted and quoted, never more than 2 samples, head always in the frame.
  const slideTrail = player().mode === 'slide' && !!body && body.y0 >= 0 && body.y0 < H * 0.85 && body.x0 >= 0 && body.x1 <= W;
  if (!haru && slideTrail) trail.push(`${t.toFixed(2)} s body ${JSON.stringify([body.x0, body.y0, body.x1, body.y1].map(Math.round))} at ${JSON.stringify(p.map(r2))}`);
  else if (!haru) problems.push(`${t.toFixed(2)} s Haru not whole in the frame: body ${JSON.stringify(body && [body.x0, body.y0, body.x1, body.y1].map(Math.round))} rat ${JSON.stringify(p.map(r2))} ${player().mode}`);
  if (q && body && !slideTrail && body.x0 < q.right - 2 && body.x1 > q.left + 2 && body.y0 < q.bottom - 2 && body.y1 > q.top + 2) problems.push(`${t.toFixed(2)} s the subtitle box is over Haru`);
  const gs = D.region('ally', { op: 'screen' });
  const a = ally();
  if (gs && a) {
    const on = gs.visible && gs.x1 > 0 && gs.x0 < W && gs.y1 > 0 && gs.y0 < H;
    // Her drawn body's nearest point to the lens (a pin moves the drawn body, not her brain's place).
    const gl = typeof gs.lens === 'number' ? gs.lens : sc.lens ? Math.hypot(a.pos[0] - sc.lens[0], a.pos[1] + 0.05 - sc.lens[1], a.pos[2] - sc.lens[2]) : Infinity;
    const ov = rd && on ? Math.max(0, Math.min(gs.x1, rd.x1) - Math.max(gs.x0, rd.x0)) * Math.max(0, Math.min(gs.y1, rd.y1) - Math.max(gs.y0, rd.y0)) : 0;
    const share = rd ? ov / Math.max(1, (rd.x1 - rd.x0) * (rd.y1 - rd.y0)) : 0;
    track('ginko', on);
    if (pinning) note(`NEG sample: on ${on} share ${r2(share)} gl ${r3(gl)} haruLens ${r3(haruLens)} box ${JSON.stringify([gs.x0, gs.y0, gs.x1, gs.y1].map(Math.round))} rd ${JSON.stringify(rd && [rd.x0, rd.y0, rd.x1, rd.y1].map(Math.round))}`);
    if (on && share > 0.2 && gl < haruLens - 0.05) problems.push(`${t.toFixed(2)} s Ginko covers Haru (${Math.round(share * 100)}% of his body)`);
    if (gs.lens < 0.06) problems.push(`${t.toFixed(2)} s the lens is inside Ginko (${r3(gs.lens)} m)`);
  }
  const onBy = { attendant: false, cat: false, grunts: false };
  others.forEach(([k], i) => {
    const x = sc.pts[i + 1];
    if (x.on) onBy[k] = true;
    if (x.front && x.dist < (k === 'attendant' ? 0.3 : 0.1)) problems.push(`${t.toFixed(2)} s the lens is inside the ${k} (${x.dist} m)`);
    if (rd && x.on && x.x > rd.x0 && x.x < rd.x1 && x.y > rd.y0 && x.y < rd.y1 && x.dist < haruLens - 0.05) problems.push(`${t.toFixed(2)} s the ${k} hides Haru`);
  });
  for (const k of ['attendant', 'cat', 'grunts']) if ((k === 'attendant' && g) || (k === 'cat' && c) || (k === 'grunts' && gr.length)) track(k, onBy[k]);
};
let badShots = 0;
const tick = async () => {
  if (win && now() >= nextAt) {
    nextAt += 0.25;
    const n = problems.length;
    sample();
    // A still of the first bad samples (to read what went wrong).
    if (problems.length > n && badShots < 3) await S.shot(`m38_framing_bad_${++badShots}`);
  }
  await S.frames(1);
};
const goto = async (x, z, o = {}) => {
  const t0 = now();
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= (o.tol ?? 0.1)) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    if (o.watch && o.watch()) break;
    if (o.sneak !== undefined) D.input('sneak', o.sneak);
    move(x - p[0], z - p[2], o.k ?? 1);
    await tick();
  }
  D.input('move', [0, 0]);
};
const waitFor = async (what, fn, sec = 20) => {
  const t0 = now();
  for (;;) {
    if (fn()) return;
    if (now() - t0 > sec) throw new Error(`timeout waiting for ${what} (${why()})`);
    await tick();
  }
};
const hold = async (sec) => {
  const t0 = now();
  while (now() - t0 < sec) await tick();
};
let lookSign = 0;
const lookYaw = async (yaw) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [0.6, 0]);
    for (let i = 0; i < 4; i++) await tick();
    D.input('look', [0, 0]);
    for (let i = 0; i < 2; i++) await tick();
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const d = wrap(yaw - camYaw());
    if (Math.abs(d) < 0.04) break;
    D.input('look', [lookSign * Math.max(-1, Math.min(1, d * 2.5)), 0]);
    await tick();
  }
  D.input('look', [0, 0]);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M38', { checkpoint: 1 });
  await until('running at the staff door', () => M().status === 'running' && player() && M().objective && M().objective.id === 'm38_boiler', 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !ui().loading.visible, 10, { paused: true, wallMs: 20000 });
  await until('Ginko behind', () => ally() && ally().gap < 1.9, 6);
  const t0 = mark();
  win = MODE === 'framing';
  nextAt = now();

  // ---- The meeting: through the gap to the envoy.
  await goto(11.5, 6.97, { tol: 0.1 });
  await goto(12.4, 6.0, { tol: 0.15 });
  await goto(12.9, 4.0, { tol: 0.06 });
  await waitFor('the cutscene', () => cut() !== undefined, 12);
  note(`the meeting's cutscene starts (Ginko ${JSON.stringify(ally())})`);
  if (MODE === 'shield') {
    D.input('ui_confirm', false);
    await tick();
    D.input('ui_confirm', true);
    await waitFor('the cutscene to skip', () => cut() === undefined, 20);
    D.input('ui_confirm', false);
  } else await waitFor('the cutscene to end', () => cut() === undefined, 60);
  await waitFor('the cat step', () => M().objective && M().objective.id === 'm38_cat', 8);
  const sprung = mev(t0, 'trap_sprung').map((e) => e.data.data);
  const ends = since(t0, 'cutscene:end').map((e) => e.data);
  summary.trap = { sprung, ends, closed: mev(t0, 'trap_closed').length, grunts: rivals().map((r) => `${r.id} ${r.mode} at ${JSON.stringify(r.pos.map(r2))}`), cat: mc() && `${mc().state} at ${JSON.stringify(mc().pos)}`, pouch: (() => { const th = D.region('throw'); return th && { item: th.item, left: th.left }; })(), ginko: ally() && { pips: ally().pips, order: ally().order, pos: ally().pos } };
  note(`trap: ${JSON.stringify(summary.trap)}`);
  if (sprung.length !== 1 || mev(t0, 'trap_closed').length !== 1) return fail('the trap did not spring once');
  if (MODE === 'shield' && !(ends[0] && ends[0].skipped && sprung[0].skipped)) return fail(`the skip: cutscene:end ${JSON.stringify(ends)}, trap_sprung ${JSON.stringify(sprung)}`);
  if (rivals().length !== 2 || !summary.trap.pouch || summary.trap.pouch.item !== 'fish_scrap' || summary.trap.pouch.left !== 2) return fail('the trap state is not set (two grunts, two fish scraps)');

  // ---- The cat: a scrap past it toward the crate, the view raised until the marker is 3 m out.
  await waitFor('the cat at its post', () => mc() && mc().state === 'guard', 8);
  const p0 = pos();
  await lookYaw(Math.atan2(14.0 - p0[0], 7.2 - p0[2]));
  for (let i = 0; i < 120; i++) {
    const a = D.region('throw').aim;
    if (a && flat(a.land, pos()) >= 3.0) break;
    D.input('look', [0, -0.6]);
    await tick();
  }
  D.input('look', [0, 0]);
  const eT = mark();
  D.input('throw', true);
  await tick();
  await tick();
  D.input('throw', false);
  await waitFor('the cat turned', () => M().done.includes('m38_cat'), 10);
  summary.cat = { scrap: since(eT, 'throw:event').filter((e) => e.data.phase === 'scrap').map((e) => e.data.at.map(r2)), turned: mev(eT, 'cat_turned').length };
  note(`the cat turned: ${JSON.stringify(summary.cat)}`);

  // ---- The shield fight: the blocker bot (never a dodge).
  const BOT = { react: 0.2, tap: 0.12, near: 0.5, limit: 90, reach: 1.4 };
  const ts = now();
  const flash = new Map();
  let lastTap = -9;
  let tapDown = false;
  let blockFor = null;
  let pipsLow = 99;
  let out = null;
  let blockShot = false;
  for (;;) {
    const p = player();
    const rs = rivals();
    const live = rs.filter((r) => r.alive && r.mode !== 'flee' && r.mode !== 'gone');
    const t = now();
    if (p.health) pipsLow = Math.min(pipsLow, p.health.pips);
    if (live.length === 0 || M().done.includes('m38_fight')) {
      out = 'won';
      break;
    }
    if (p.knockedOut || since(ts, 'player:knockout').length > 0 || M().status !== 'running') {
      out = 'knocked out';
      break;
    }
    if (t - ts > BOT.limit) {
      out = `still fighting after ${BOT.limit} s`;
      break;
    }
    for (const r of rs) {
      if (r.phase === 'windup' && r.flash && r.flash.kind === 'telegraph') {
        if (!flash.has(r.id)) flash.set(r.id, t);
      } else if (r.phase !== 'strike') flash.delete(r.id);
    }
    if (blockFor) {
      const r = rs.find((x) => x.id === blockFor);
      if (!r || !r.alive || (r.phase !== 'windup' && r.phase !== 'strike')) blockFor = null;
    }
    if (!blockFor) {
      const fl = live.filter((r) => flash.has(r.id) && t - flash.get(r.id) >= BOT.react && flat(r.pos, p.pos) < BOT.reach);
      if (fl.length > 0) blockFor = fl[0].id;
    }
    if (blockFor) {
      const r = rs.find((x) => x.id === blockFor);
      D.input('attack', false);
      tapDown = false;
      D.input('block', true);
      const off = Math.abs(wrap(Math.atan2(r.pos[0] - p.pos[0], r.pos[2] - p.pos[2]) - p.yaw));
      if (off > 0.45) move(r.pos[0] - p.pos[0], r.pos[2] - p.pos[2], 0.3);
      else D.input('move', [0, 0]);
      if (!blockShot && p.shield && p.shield.up && MODE === 'shield') {
        blockShot = true;
        await S.shot('m38_shield_block');
      }
    } else {
      D.input('block', false);
      const near = [...live].sort((a, b) => flat(a.pos, p.pos) - flat(b.pos, p.pos))[0];
      if (near && flat(near.pos, p.pos) > BOT.near) move(near.pos[0] - p.pos[0], near.pos[2] - p.pos[2]);
      else D.input('move', [0, 0]);
      if (tapDown) {
        D.input('attack', false);
        tapDown = false;
      } else if (t - lastTap >= BOT.tap) {
        D.input('attack', true);
        tapDown = true;
        lastTap = t;
      }
    }
    await tick();
  }
  clear();
  await hold(0.6);
  const p = player();
  const shield = since(ts, 'player:shield');
  summary.fight = {
    outcome: out,
    sim: r2(now() - ts),
    pips: p.health ? p.health.pips : null,
    pipsLow: pipsLow === 99 ? null : pipsLow,
    blocks: shield.filter((e) => e.data.phase === 'block').length,
    perfects: shield.filter((e) => e.data.phase === 'perfect').length,
    hits: since(ts, 'fight:hit').filter((e) => e.data.by === 'haru' && e.data.landed).length,
    ginkoHurt: since(t0, 'ally:hurt').map((e) => e.data),
    ginkoPips: ally() && ally().pips,
    rats: rivals().map((r) => `${r.id} ${r.mode} alive ${r.alive}`),
    events: ['shield_fight_start', 'grunt_chase', 'block_hint', 'perfect_block', 'shield_fight_won', 'ginko_chased'].filter((x) => mev(t0, x).length > 0),
  };
  note(`fight ${JSON.stringify(summary.fight)}`);
  if (out !== 'won') return fail(`the fight ended ${out}`);
  if (summary.fight.ginkoHurt.length > 0 || summary.fight.ginkoPips !== 3) return fail(`Ginko was hurt: ${JSON.stringify(summary.fight.ginkoHurt)}`);
  if ((summary.fight.pips ?? 0) < 1) return fail(`won on ${summary.fight.pips} pips`);
  if (MODE === 'shield') {
    await S.shot('m38_shield_after');
    await waitFor('the turned cat lying by the firebox', () => mc() && mc().state === 'guard' && flat(mc().pos, [11.7, 0, 1.0]) < 0.4, 20);
    const st = since(t0, 'ai:marketcat').filter((e) => e.data.type === 'state').map((e) => `${e.data.from}>${e.data.to}`);
    summary.catAfter = { at: mc().pos, states: st };
    note(`the cat rests at ${JSON.stringify(mc().pos)}; states ${st.join(' ')}`);
    await S.shot('m38_shield_cat');
    if (st.some((s) => s.endsWith('>pounce') || s.endsWith('>chase'))) return fail('the turned cat went after Haru');
    if (!blockShot) return fail('the shield never went up');
    return { ok: true, log, summary };
  }

  // ---- framing: the escape out the gap, through the hall to the slide and the sump (timed to the attendant's lane).
  await waitFor('the escape step', () => M().objective && M().objective.id === 'm38_escape', 6);
  await goto(12.3, 6.4, { tol: 0.2 });
  await goto(11.5, 6.97, { tol: 0.08 });
  await waitFor('the attendant in the changing room', () => {
    const g = att();
    return !g || (g.pos[2] < 4.6 && (!g.goal || g.goal[2] < 4.6));
  }, 90);
  await goto(10.65, 6.97, { tol: 0.1 });
  if (NEG) {
    // Negative control: Ginko's drawn body held between the lens and Haru for 1 s of sim (re-aimed every frame on the line
    // from his body to the lens, slid sideways until her box is centred on his).
    let side = 0;
    const t1 = now();
    pinning = true;
    while (now() - t1 < 1.0) {
      const sc0 = D.region('screenOf', { points: [pos()] });
      const lens = sc0.lens;
      const h = pos();
      const yaw = camYaw();
      const k = 0.33;
      const at = [h[0] + (lens[0] - h[0]) * k - Math.cos(yaw) * side, h[1] + 0.06 + (lens[1] - h[1] - 0.06) * k - 0.045, h[2] + (lens[2] - h[2]) * k + Math.sin(yaw) * side];
      D.region('ally', { op: 'pin', at });
      await tick();
      const gb = D.region('ally', { op: 'screen' });
      const hb = D.region('ratDrawn');
      if (gb && hb) side -= Math.max(-0.05, Math.min(0.05, ((gb.x0 + gb.x1) / 2 - (hb.x0 + hb.x1) / 2) / 2600));
    }
    pinning = false;
    D.region('ally', { op: 'pin', at: null });
    note(`NEGATIVE CONTROL: Ginko held between the lens and Haru for 1 s (side ${r3(side)} m); problems ${problems.length}`);
  }
  await goto(10.1, 8.4, { tol: 0.12 });
  await goto(9.45, 9.4, { tol: 0.1 });
  await goto(9.45, 10.6, { tol: 0.06 });
  await goto(10.2, 10.6, { tol: 0.1, watch: () => player().mode === 'slide' || pos()[1] < -0.9 });
  await waitFor('down in the sump', () => pos()[1] < -1.0 && player().mode === 'ground', 10);
  await waitFor('the escape step done', () => M().done.includes('m38_escape'), 4);
  win = false;
  clear();
  summary.framing = { samples, problems: problems.length, perShot, seen, first: problems.slice(0, 5), slideTrail: trail };
  if (trail.length > 2) problems.push(`the slide trail lasted ${trail.length} samples (${trail.join('; ')})`);
  note(`framing: ${samples} samples every 0.25 s; per shot ${JSON.stringify(perShot)}; seen ${JSON.stringify(seen)}; slide trail ${JSON.stringify(trail)}; problems ${problems.length}`);
  if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
  for (const [shot, want] of Object.entries(SUBJECTS)) {
    const ps = perShot[shot];
    if (!ps) return fail(`no samples of ${shot}`);
    const missing = want.filter((n) => !ps.on[n]);
    if (missing.length) return fail(`${shot}: ${missing.join(', ')} never on screen (${JSON.stringify(ps)})`);
  }
  if (seen.ginko.enters < 1 || seen.cat.on < 1 || seen.grunts.on < 1) return fail(`a moving actor was never sampled in the lens (${JSON.stringify(seen)})`);
  return { ok: true, log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
} finally {
  clear();
}
