// P4-067 rat fights that read and feel good (GAME.md "Chapter 2 systems", Combat feel; TECH.md "Combat"). Page side: the body
// of an async function. The case comes from window.__fightFeel.case (a scenario eval step):
//   novice    FIGHTLAB (combat_lab as a mission): two grunts, and a scripted novice who only spams attack and dodges on the
//             red flash (a human's 0.2 s after a telegraph starts, mashing dodge until a roll starts), pushing the stick at
//             the nearest rat when it stands off. P4-082: must beat both without a knock out in 10 to 20 s of sim, with at
//             least 2 strikes dodged. Then a spammer (the same, never dodging) fights two fresh grunts: quoted, and it must
//             not do better (it is hurt more, or knocked out). Quotes the time, the pips left, hits, blocks, combos, perfect
//             dodges, counters and finishers. Shots fight_novice_mid, fight_novice_won.
//   feedback  one grunt standing still in front of Haru (a stare down, staging): a bite, a bite (P4-082: both met its guard),
//             the third attack (the combo's finisher lunge breaks the guard and stuns), a bite on the stunned rat (the
//             finisher). Every hit is checked on its own step: the hit stop (asked, and frames that ran no step), the coat's
//             flash (white for a hit, blue grey for a block), the knockback (how far it slid along the hit in 0.3 s, at least
//             0.2 m for a bite), the rival's health and the HUD's pips over its head, the target ring under it, the control
//             strip with the device's glyphs, a lunge's stamina cost on the arc. A second grunt: a forced telegraph (the red
//             coat pulse and the "!" mark) of a lunge that falls short; open while it recovers from the miss: a dodge then a
//             lunge (stunned: the sway and the "Stunned" tag) and a bite (the finisher). A third grunt 4 m off: a forced telegraph (the red pulse must be strong at range). Shots
//             fight_feedback_block, fight_feedback_hit, fight_feedback_telegraph, fight_feedback_stunned,
//             fight_feedback_finisher, fight_feedback_telegraph_far.
// Haru is driven ONLY through debug.input; staging is the spawns, the stare downs and the forced telegraph.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__fightFeel || { case: 'novice' };
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const rivals = () => D.region('rivals') || { rats: [], fights: [], log: [] };
const rat = (id) => rivals().rats.find((r) => r.id === id) || null;
const player = () => D.state().player;
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r3 = (n) => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : n);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });

/** P5-052: the fight's sfx since the last drain of the audio log: chomp and crack counts, ids in order, and any on the wrong class. */
const WANT_CLASS = { sfx_combat_bite: 'chomp', sfx_combat_block: 'chomp', sfx_takedown_bite: 'chomp', sfx_combat_finisher: 'crack', sfx_combat_hit_heavy: 'crack' };
function fightSounds() {
  const ev = D.audio('log').events.filter((e) => e.type === 'sfx:play' && WANT_CLASS[e.id]);
  // No `synth` on an event: a delivered file played (the file wins over the kit), so the counts are not judged.
  const wrong = ev.filter((e) => e.synth && e.synth !== WANT_CLASS[e.id]).map((e) => `${e.id}:${e.synth}`);
  const files = ev.filter((e) => !e.synth).length;
  return { chomp: ev.filter((e) => e.synth === 'chomp').length, crack: ev.filter((e) => e.synth === 'crack').length, files, ids: ev.map((e) => `${e.id}:${e.synth || 'file'}@${e.t.toFixed(2)}`), wrong };
}
const DT = 1 / 60;
/** The move stick (camera relative) toward a world point. */
const stickTo = (to) => {
  const p = player().pos;
  const yaw = D.region('cameraYaw');
  const dx = to[0] - p[0];
  const dz = to[2] - p[2];
  const l = Math.hypot(dx, dz) || 1;
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [(dx * r[0] + dz * r[1]) / l, (dx * f[0] + dz * f[1]) / l];
};
const clear = () => {
  D.input('move', [0, 0]);
  D.input('attack', false);
  D.input('dodge', false);
};

clear();
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: true });

if (C.case === 'novice') {
  /** A human's reaction to the red flash (s of sim), the gap between attack taps (s), how close the stick pushes in (m). */
  const NOVICE = { react: 0.2, tap: 0.12, near: 0.5, limit: 90 };
  /** P4-082: the novice's win (s of sim) and the strikes he must have dodged. */
  const TARGET = { min: 10, max: 20, dodged: 2 };
  const fightOnce = async (who, dodges) => {
  await S.freshStart('start', 0.5);
  D.region('health', { refill: true });
  const t0 = mark();
  const ts = now();
  D.region('rivals', {
    op: 'spawn',
    rats: [
      { id: 'grunt_1', anchor: 'grunt_n', aware: true },
      { id: 'grunt_2', anchor: 'grunt_nw', aware: true },
    ],
  });
  note(`spawned two grunts; the ${who}: attack spam${dodges ? ', dodge on the red flash' : ', never dodges'}`);
  const seen = new Map();
  let lastTap = -9;
  let tapDown = false;
  let dodgeDown = false;
  let midShot = false;
  let out = null;
  for (;;) {
    const p = player();
    const rs = rivals().rats;
    const live = rs.filter((r) => r.alive);
    const t = now();
    if (rs.length > 0 && live.length === 0) {
      out = 'won';
      break;
    }
    if (p.knockedOut || since(t0, 'player:knockout').length > 0) {
      out = 'knocked out';
      break;
    }
    if (t - ts > NOVICE.limit) {
      out = `still fighting after ${NOVICE.limit} s`;
      break;
    }
    // P4-082: the cue is the red flash itself (it comes a fixed 0.35 s before every strike; a lunge's crouch starts unlit).
    for (const r of rs) {
      if (r.phase === 'windup' && r.flash && r.flash.kind === 'telegraph') {
        if (!seen.has(r.id)) seen.set(r.id, t);
      } else seen.delete(r.id);
    }
    // The red flash, seen for a human's reaction time, from a rat close enough to strike: dodge (mash it until a roll starts).
    const flash = dodges && live.some((r) => seen.has(r.id) && t - seen.get(r.id) >= NOVICE.react && flat(r.pos, p.pos) < 1.4);
    const act = p.combat ? p.combat.act : 'none';
    if (flash && act !== 'dodge') {
      dodgeDown = !dodgeDown;
      D.input('dodge', dodgeDown);
      D.input('attack', false);
      tapDown = false;
      D.input('move', [0, 0]);
    } else {
      if (dodgeDown) {
        dodgeDown = false;
        D.input('dodge', false);
      }
      const near = [...live].sort((a, b) => flat(a.pos, p.pos) - flat(b.pos, p.pos))[0];
      D.input('move', near && flat(near.pos, p.pos) > NOVICE.near ? stickTo(near.pos) : [0, 0]);
      if (tapDown) {
        D.input('attack', false);
        tapDown = false;
      } else if (t - lastTap >= NOVICE.tap) {
        D.input('attack', true);
        tapDown = true;
        lastTap = t;
      }
    }
    if (dodges && !midShot && since(t0, 'fight:hit').some((e) => e.data.by === 'haru' && e.data.landed) && (D.ui('state').hud.fight || {}).strip) {
      midShot = true;
      clear();
      await S.shot('fight_novice_mid');
      continue;
    }
    await S.frames(1);
  }
  clear();
  const simTime = Number((now() - ts).toFixed(2));
  await S.waitSim(1.0);
  if (dodges) await S.shot('fight_novice_won');
  const ev = since(t0);
  const hits = ev.filter((e) => e.type === 'fight:hit' && e.data.by === 'haru' && e.data.landed);
  const starts = ev.filter((e) => e.type === 'player:combat' && e.data.phase === 'start');
  const perfect = ev.filter((e) => e.type === 'player:combat' && e.data.phase === 'perfect');
  const hurt = ev.filter((e) => e.type === 'player:hurt').map((e) => e.data.source);
  const p = player();
  const metrics = {
    case: who,
    outcome: out,
    sim: simTime,
    pips: p.health ? p.health.pips : null,
    max: p.health ? p.health.max : null,
    hits: hits.length,
    blocked: ev.filter((e) => e.type === 'fight:hit' && e.data.by === 'haru' && e.data.blocked).length,
    timeline: ev
      .filter((e) => (e.type === 'fight:hit' && (e.data.landed || e.data.blocked)) || (e.type === 'rival:attack' && e.data.phase !== 'strike') || e.type === 'player:hurt')
      .map((e) => `${(e.t - ts).toFixed(2)} ${e.type === 'fight:hit' ? `${e.data.by === 'haru' ? 'H>' : 'R>'}${e.data.target} ${e.data.lunge || e.data.kind}${e.data.blocked ? ' blocked' : ` -${e.data.n}`}${e.data.finisher ? ' F' : ''}${e.data.guardBreak ? ' G' : ''}` : e.type === 'player:hurt' ? `hurt ${e.data.source}` : `${e.data.id} ${e.data.kind} ${e.data.phase}`}`),
    guardBreaks: hits.filter((e) => e.data.guardBreak).length,
    bites: hits.filter((e) => e.data.kind === 'bite').length,
    lunges: hits.filter((e) => e.data.kind === 'lunge').map((e) => e.data.lunge),
    finishers: hits.filter((e) => e.data.finisher).length,
    perfectDodges: perfect.length,
    dodges: starts.filter((e) => e.data.act === 'dodge').length,
    attacks: starts.filter((e) => e.data.act !== 'dodge').length,
    windups: ev.filter((e) => e.type === 'rival:attack' && e.data.phase === 'windup').length,
    dodged: ev.filter((e) => e.type === 'rival:attack' && e.data.phase === 'dodged').length,
    hurt,
    hitStops: ev.filter((e) => e.type === 'fight:feel' && e.data.kind === 'hitstop').length,
    slowmo: ev.filter((e) => e.type === 'fight:feel' && e.data.kind === 'slowmo').length,
  };
  note(`${who}: ${out} in ${simTime} s of sim, pips ${metrics.pips}/${metrics.max}; hits ${metrics.hits} (bites ${metrics.bites}, lunges ${metrics.lunges.join(',')}, finishers ${metrics.finishers}, guard breaks ${metrics.guardBreaks}); blocked ${metrics.blocked}; dodged ${metrics.dodged} of ${metrics.windups} windups (perfect ${metrics.perfectDodges} of ${metrics.dodges} rolls); hurt ${hurt.join(',')}`);
  return metrics;
  };
  const metrics = await fightOnce('novice', true);
  if (metrics.outcome !== 'won') return fail(`the novice did not win: ${metrics.outcome}`, { metrics });
  if (metrics.hitStops < metrics.hits) return fail(`${metrics.hits} hits but ${metrics.hitStops} hit stops`, { metrics });
  if (metrics.sim < TARGET.min || metrics.sim > TARGET.max) return fail(`the novice won in ${metrics.sim} s of sim (want ${TARGET.min} to ${TARGET.max})`, { metrics });
  if (metrics.dodged < TARGET.dodged) return fail(`the novice dodged ${metrics.dodged} strikes (want ${TARGET.dodged} or more: dodges needed)`, { metrics });
  // Dodges are needed: a spammer who never dodges does no better (hurt more, or knocked out).
  const spam = await fightOnce('spammer', false);
  metrics.spammer = spam;
  const lost = (m) => (m.max ?? 0) - (m.pips ?? 0);
  if (spam.outcome === 'won' && lost(spam) <= lost(metrics)) return fail(`the spammer did as well without a dodge (pips lost ${lost(spam)} vs ${lost(metrics)})`, { metrics });
  return { ok: true, metrics, log };
}

if (C.case === 'feedback') {
  await S.freshStart('start', 0.5);
  // P7-111: `reduce` runs the same fight with Reduce motion on: every hit still asks for a stop (the event), but the loop never
  // holds a step and never slows (the clock's feel stats stay at 0).
  if (C.reduce) D.ui('setting', { path: 'access.reduceMotion', value: true });
  // P7-196: the camera shakes asked and started from here (a finisher lunge and the finisher bite each ask for one).
  const shakes0 = (D.region('cameraSettings', {}).shakes) || { asked: 0, started: 0 };
  let shakePeak = 0;
  D.region('health', { refill: true });
  const t0 = mark();
  // P5-052: the audio probe's log from here on (the call drains it): every bite and hit plays a gameplay kit class.
  D.audio('log');
  const p0 = player();
  const fwd = [Math.sin(p0.yaw), Math.cos(p0.yaw)];
  const ahead = (m) => [p0.pos[0] + fwd[0] * m, p0.pos[1], p0.pos[2] + fwd[1] * m];
  // A grunt 0.42 m in front, facing Haru, standing still (a stare down): the bites step in to it.
  D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_a', at: ahead(0.42), yaw: p0.yaw + Math.PI, aware: true, hold: 120 }] });
  await S.waitSim(0.6);
  const hold = () => D.region('simHold');
  const step = async () => S.holdAt(hold().t + DT);
  /** One attack press on an exact step; steps on until Haru's jaws land (`fight:hit`): the hit step, held (the sim paused). */
  async function strike(what) {
    const t = await S.holdAt(hold().t + DT);
    const m = mark();
    D.input('attack', true);
    await S.holdAt(t + DT);
    D.input('attack', false);
    for (let i = 0; i < 40; i++) {
      const h = since(m, 'fight:hit').find((e) => e.data.by === 'haru' && (e.data.landed || e.data.blocked));
      if (h) return h;
      await step();
    }
    throw new Error(`no hit landed for ${what} (${JSON.stringify(rivals().rats.map((r) => [r.id, r.pos, r.phase]))}; rat ${JSON.stringify(player().pos)})`);
  }
  /** After a hit (held on its step): the frames that ran no step, then the slide along the hit 0.4 s on. */
  async function after(id, hit, before) {
    const r0 = rat(id);
    const f0 = D.clock().feel.stats.heldFrames;
    S.release();
    const t1 = now();
    let frames = 0;
    while (now() <= t1 + 1e-9 && frames < 30) {
      await S.frames(1);
      frames++;
    }
    const held = D.clock().feel.stats.heldFrames - f0;
    // P7-196: the shake's angle on every frame of the next 0.3 s (the shake lasts 0.35 s from the hit).
    const tEnd = now() + 0.3;
    for (let i = 0; i < 120 && now() < tEnd; i++) {
      shakePeak = Math.max(shakePeak, D.region('cameraSettings', {}).shakeDeg || 0);
      await S.frames(1);
    }
    const r1 = rat(id);
    const dir = hit.data.pos ? [r0.pos[0] - player().pos[0], r0.pos[2] - player().pos[2]] : [0, 1];
    const dl = Math.hypot(dir[0], dir[1]) || 1;
    const slide = r1 ? ((r1.pos[0] - r0.pos[0]) * dir[0] + (r1.pos[2] - r0.pos[2]) * dir[1]) / dl : null;
    const hud = D.ui('state').hud;
    const foe = ((hud.fight || {}).foes || []).find((f) => f.id === id) || null;
    return { heldFrames: held, framesToStep: frames, knockback: r3(slide), healthAfter: r1 ? r1.health : 0, hudPipsAfter: foe ? foe.health : null, before };
  }
  const rows = [];
  // P4-082: the first two bites meet the stare down's guard; the combo's lunge breaks it (stunned); the bite then finishes.
  const kinds = ['bite', 'bite', 'finisher lunge', 'finisher bite'];
  let firstShot = null;
  for (let k = 0; k < kinds.length; k++) {
    const before = { health: rat('grunt_a').health, hudPips: (((D.ui('state').hud.fight || {}).foes || []).find((f) => f.id === 'grunt_a') || {}).health ?? null };
    const st0 = player().stamina;
    const hit = await strike(kinds[k]);
    // On the hit step (held): the coat's flash, the hit stop asked for, the HUD.
    const ra = rat('grunt_a');
    const feel = since(hit.t - 1e-6, 'fight:feel').filter((e) => e.data.kind === 'hitstop').map((e) => e.data.sec);
    const hud = D.ui('state').hud;
    const row = {
      hit: kinds[k],
      kind: hit.data.kind,
      lunge: hit.data.lunge || null,
      n: hit.data.n,
      blocked: !!hit.data.blocked,
      guardBreak: !!hit.data.guardBreak,
      finisher: !!hit.data.finisher,
      knockAsked: hit.data.knock,
      stop: hit.data.stop,
      hitStopAsked: feel[0] ?? null,
      flash: ra ? ra.flash : null,
      ring: hud.targetRing,
      strip: hud.fight && hud.fight.strip ? hud.fight.strip.rows.map((r) => r.label) : null,
    };
    if (k === 0 || k === 2) {
      await S.frames(1);
      // P4-082: the first bite meets the guard (the "Blocked" tag); the combo's lunge breaks it.
      await S.shot(k === 0 ? 'fight_feedback_block' : 'fight_feedback_hit');
      if (k === 0) firstShot = { ring: hud.targetRing, foes: (hud.fight || {}).foes, strip: (hud.fight || {}).strip };
    }
    // A blocked bite ends the stare down: it stands for the next bite again (staging; its shove still plays), so it does not
    // wind up in the 0.3 s the knockback is measured over.
    if (hit.data.blocked) D.region('rivals', { op: 'hold', id: 'grunt_a', sec: 120 });
    const a = await after('grunt_a', hit, before);
    Object.assign(row, a, { pipChange: before.health - a.healthAfter, staminaCost: r3(st0 - player().stamina), staminaArcCost: D.ui('state').hud.staminaCost });
    rows.push(row);
    note(`${kinds[k]}: stop ${row.hitStopAsked} s (${row.heldFrames} frames held), flash ${row.flash && row.flash.kind} ${row.flash && row.flash.k}, knockback ${row.knockback} m, health ${before.health} -> ${row.healthAfter} (HUD pips ${before.hudPips} -> ${row.hudPipsAfter})`);
    if (row.healthAfter <= 0) break;
    // A hit ends a stare down: it stands still again for the next one (staging), the knockback already measured. The stunned
    // rat is left to sway (a hold would not end its stun; the finisher bite comes inside it).
    if (k < 2) D.region('rivals', { op: 'hold', id: 'grunt_a', sec: 120 });
    else if (k === 2) {
      rows[k].stunned = (rat('grunt_a') || {}).stunned ?? null;
      // Back in reach of the stunned rat (staging: the lunge's knockback slid it off), then the bite.
      const ra = rat('grunt_a');
      if (ra && flat(ra.pos, player().pos) > 0.36) {
        const d = flat(ra.pos, player().pos);
        note(`stunned grunt ${r3(d)} m off: step to it`);
        for (let i = 0; i < 40 && flat((rat('grunt_a') || ra).pos, player().pos) > 0.34 && (rat('grunt_a') || {}).stunned; i++) {
          D.input('move', stickTo((rat('grunt_a') || ra).pos));
          await S.frames(1);
        }
        D.input('move', [0, 0]);
      }
    }
  }
  // The first grunt has had its rows: off the floor (staging), so it does not join the second grunt's checks.
  D.region('rivals', { op: 'remove', id: 'grunt_a' });
  // The second grunt, 1.3 m off: its lunge's telegraph (shot); the lunge falls short (Haru out of its reach), and P4-082 a rat
  // whose strike missed is open while it recovers: dodge toward it and attack as the roll ends (the lunge after a dodge: it
  // stuns), then a bite (the finisher).
  await S.waitSim(1.2);
  const p1 = player();
  const fwd1 = [Math.sin(p1.yaw), Math.cos(p1.yaw)];
  const at1 = [p1.pos[0] + fwd1[0] * 1.3, p1.pos[1], p1.pos[2] + fwd1[1] * 1.3];
  D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_b', at: at1, yaw: p1.yaw + Math.PI, aware: true, hold: 120 }] });
  await S.waitSim(0.8);
  D.region('rivals', { op: 'windup', id: 'grunt_b', attack: 'lunge' });
  const tw = await S.holdAt(hold().t + 0.48);
  const tele = rat('grunt_b');
  await S.shot('fight_feedback_telegraph');
  const teleHud = (((D.ui('state').hud.fight || {}).foes || []).find((f) => f.id === 'grunt_b') || null);
  S.release();
  await S.until('its lunge missed (recovering)', () => (rat('grunt_b') || {}).phase === 'recover', 3);
  {
    const t = await S.holdAt(hold().t + DT);
    D.input('move', stickTo(rat('grunt_b').pos));
    D.input('dodge', true);
    await S.holdAt(t + DT);
    D.input('dodge', false);
    D.input('move', [0, 0]);
    await S.holdAt(t + 0.36);
  }
  const lungeHit = await strike('the lunge after a dodge');
  const stunHit = { kind: lungeHit.data.kind, lunge: lungeHit.data.lunge, n: lungeHit.data.n };
  S.release();
  await S.waitSim(0.25);
  const stunned = rat('grunt_b');
  await S.shot('fight_feedback_stunned');
  const stunHud = (((D.ui('state').hud.fight || {}).foes || []).find((f) => f.id === 'grunt_b') || null);
  const finHit = await strike('the finisher bite');
  const finWall = performance.now();
  const finHealth = (rat('grunt_b') || { health: 0 }).health;
  await S.frames(1);
  S.release();
  await S.waitSim(0.12);
  await S.shot('fight_feedback_finisher');
  // P5-038: the pop runs on the sim clock (0.9 s of sim), so the shot's wall time under load cannot end it before this read.
  const finPop = (D.ui('state').hud.fight || {}).pop;
  const finPopAt = { sim: r3(now() - finHit.t), wallMs: Math.round(performance.now() - finWall) };
  // P4-082: a third grunt 4 m off along the view: its telegraph must read at range (the red pulse grows with distance). From
  // the lab's start (facing +z down the room's middle), the rat 4 m ahead stands 0.9 m short of the north wall.
  D.region('rivals', { op: 'remove', id: 'grunt_b' });
  await S.freshStart('start', 0.5);
  await S.waitSim(0.6);
  const p2 = player();
  const at2 = [p2.pos[0] + Math.sin(p2.yaw) * 4, p2.pos[1], p2.pos[2] + Math.cos(p2.yaw) * 4];
  D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_c', at: at2, yaw: p2.yaw + Math.PI, aware: true, hold: 120 }] });
  await S.waitSim(0.8);
  D.region('rivals', { op: 'windup', id: 'grunt_c', attack: 'lunge' });
  await S.holdAt(hold().t + 0.5);
  const far = rat('grunt_c');
  const farRing = rivals().teleRing || null;
  await S.shot('fight_feedback_telegraph_far');
  const farHud = (((D.ui('state').hud.fight || {}).foes || []).find((f) => f.id === 'grunt_c') || null);
  S.release();
  const ev = since(t0);
  const metrics = {
    case: 'feedback',
    hits: rows,
    firstShot,
    telegraph: { flash: tele ? tele.flash : null, phase: tele ? tele.phase : null, hudMark: teleHud ? teleHud.windup : null, t: r3(tw) },
    stun: { hit: stunHit, stunned: stunned ? stunned.stunned : null, stun: stunned ? stunned.stun : null, hudTag: stunHud ? stunHud.stunned : null },
    finisher: { finisher: !!finHit.data.finisher, stop: finHit.data.stop, pop: finPop, health: finHealth, popReadAfter: finPopAt },
    telegraphFar: { dist: far ? r3(flat(far.pos, p2.pos)) : null, flash: far ? far.flash : null, phase: far ? far.phase : null, hudMark: farHud ? farHud.windup : null, ring: farRing },
    feel: ev.filter((e) => e.type === 'fight:feel').map((e) => `${e.data.kind}:${e.data.sec}:${e.data.why}`),
    sound: fightSounds(),
    kit: D.audio('state').kit,
    context: D.audio('state').context.state,
  };
  const bad = [];
  // P5-052: the bites (a blocked bite too) chomp, the lunge that breaks the guard and the finisher crack, one per hit stop.
  const snd = metrics.sound;
  if (snd.wrong.length) bad.push(`fight sounds on the wrong class: ${snd.wrong.join(', ')}`);
  const stops = metrics.feel.filter((f) => f.startsWith('hitstop')).length;
  // With a running context the takes really played (the bus's counter), and no fight sound blipped.
  if (metrics.context === 'running' && !(metrics.kit && metrics.kit.synth >= snd.chomp + snd.crack)) bad.push(`the kit played ${JSON.stringify(metrics.kit)} for ${snd.chomp + snd.crack} hit sounds`);
  if (!snd.files) {
    if (!(snd.chomp >= 2) || !(snd.crack >= 2) || !snd.ids.some((i) => i.startsWith('sfx_combat_finisher:crack'))) bad.push(`fight sounds: chomp ${snd.chomp}, crack ${snd.crack} (${snd.ids.join(', ')})`);
    if (snd.chomp + snd.crack < stops) bad.push(`${stops} hit stops but ${snd.chomp + snd.crack} chomp or crack sounds`);
  }
  rows.forEach((r, i) => {
    if (!(r.hitStopAsked > 0)) bad.push(`hit ${i + 1}: no hit stop asked`);
    if (C.reduce) {
      if (r.heldFrames !== 0) bad.push(`hit ${i + 1}: Reduce motion on but ${r.heldFrames} frames were held`);
    } else if (!(r.heldFrames >= (r.blocked ? 1 : 2))) bad.push(`hit ${i + 1}: the hit stop held ${r.heldFrames} frames`);
    const wantFlash = r.blocked ? 'guard' : 'hit';
    if (!r.flash || r.flash.kind !== wantFlash) bad.push(`hit ${i + 1}: no ${wantFlash} flash on the hit step (${JSON.stringify(r.flash)})`);
    // P4-082: a bite's knockback reads (at least 0.2 m in 0.3 s; it was 0.097).
    if (!(r.knockback >= (r.kind === 'bite' ? 0.2 : 0.04))) bad.push(`hit ${i + 1}: knockback ${r.knockback} m`);
    if (r.blocked ? r.pipChange !== 0 : !(r.pipChange >= 1)) bad.push(`hit ${i + 1}: health ${r.before.health} -> ${r.healthAfter}${r.blocked ? ' on a block' : ' did not drop'}`);
    if (r.healthAfter > 0 && r.hudPipsAfter !== r.healthAfter) bad.push(`hit ${i + 1}: HUD pips ${r.hudPipsAfter} for health ${r.healthAfter}`);
    // (The hit that beats it: it runs off at once, no longer fighting, so no ring under it on that step.)
    if (!r.ring && r.healthAfter > 0) bad.push(`hit ${i + 1}: no target ring`);
    // P4-090: four rows (dodge, bite, lunge, and the guard: finish the combo or counter).
    if ((!r.strip || r.strip.length !== 4) && r.healthAfter > 0) bad.push(`hit ${i + 1}: no control strip (${JSON.stringify(r.strip)})`);
  });
  {
    const sh = D.region('cameraSettings', {}).shakes || { asked: 0, started: 0 };
    metrics.shakes = { asked: sh.asked - shakes0.asked, started: sh.started - shakes0.started, peakDeg: r3(shakePeak) };
    if (!(metrics.shakes.asked >= 1)) bad.push(`no camera shake was asked for in the fight (${JSON.stringify(metrics.shakes)})`);
    if (C.reduce && (metrics.shakes.started !== 0 || shakePeak > 0)) bad.push(`Reduce motion on but the camera shook: ${JSON.stringify(metrics.shakes)}`);
    if (!C.reduce && !(metrics.shakes.started >= 1 && shakePeak > 0)) bad.push(`no camera shake on the finishers: ${JSON.stringify(metrics.shakes)}`);
  }
  if (C.reduce) {
    const fs = D.clock().feel.stats;
    metrics.feelStats = { holds: fs.holds, held: fs.held, heldFrames: fs.heldFrames, slows: fs.slows, slowed: fs.slowed };
    if (fs.holds || fs.held || fs.heldFrames || fs.slows || fs.slowed) bad.push(`Reduce motion on but the loop held or slowed: ${JSON.stringify(metrics.feelStats)}`);
  }
  if (rows.length !== 4 || rows[2].lunge !== 'finisher') bad.push(`the combo: ${rows.map((r) => r.lunge || r.kind).join(', ')}`);
  if (!(rows[0] && rows[0].blocked && rows[1] && rows[1].blocked)) bad.push(`the stare down's guard did not block the first two bites (${rows.map((r) => r.blocked).join(', ')})`);
  if (rows[2] && !(rows[2].guardBreak && rows[2].stunned)) bad.push(`the combo's lunge did not break the guard and stun (${JSON.stringify(rows[2] && { guardBreak: rows[2].guardBreak, stunned: rows[2].stunned })})`);
  if (rows[3] && !(rows[3].finisher && rows[3].pipChange >= 2)) bad.push(`the bite on the stunned rat was no finisher (${JSON.stringify(rows[3] && { finisher: rows[3].finisher, pips: rows[3].pipChange })})`);
  if (rows[2] && !(rows[2].staminaCost > 0.25 && rows[2].staminaArcCost !== null)) bad.push(`the finisher lunge's stamina cost ${rows[2].staminaCost} (arc ${rows[2].staminaArcCost})`);
  if (!tele || !tele.flash || tele.flash.kind !== 'telegraph' || !(tele.flash.k > 0.2)) bad.push(`no red telegraph on the coat (${JSON.stringify(tele && tele.flash)})`);
  if (!teleHud || !teleHud.windup) bad.push('no warning mark over the telegraphing rat');
  if (stunHit.kind !== 'lunge' || !stunned || !stunned.stunned || !stunHud || !stunHud.stunned) bad.push(`not stunned after the lunge (${JSON.stringify(metrics.stun)})`);
  if (!metrics.finisher.finisher || metrics.finisher.pop !== 'Finisher') bad.push(`no finisher (${JSON.stringify(metrics.finisher)})`);
  const tf = metrics.telegraphFar;
  if (!(tf.dist > 3.5) || !tf.flash || tf.flash.kind !== 'telegraph' || !(tf.flash.k > 0.9) || !tf.ring || !tf.ring.visible || !tf.hudMark) bad.push(`the telegraph 4 m off is weak (${JSON.stringify(tf)})`);
  if (bad.length) return fail(bad.join('; '), { metrics });
  return { ok: true, metrics, log };
}

return fail(`unknown case ${C.case}`);
