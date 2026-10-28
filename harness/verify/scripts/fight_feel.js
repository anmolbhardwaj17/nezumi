// P4-067 rat fights that read and feel good (GAME.md "Chapter 2 systems", Combat feel; TECH.md "Combat"). Page side: the body
// of an async function. The case comes from window.__fightFeel.case (a scenario eval step):
//   novice    FIGHTLAB (combat_lab as a mission): two grunts, and a scripted novice who only spams attack and dodges on the
//             red flash (a human's 0.2 s after a telegraph starts, mashing dodge until a roll starts), pushing the stick at
//             the nearest rat when it stands off. Must beat both without a knock out within 90 s of sim. Quotes the time, the
//             pips left, hits, combos, perfect dodges, counters and finishers. Shots fight_novice_mid, fight_novice_won.
//   feedback  one grunt standing still in front of Haru (a stare down, staging): a bite, a bite, the third attack (the
//             combo's finisher lunge). Every hit is checked on its own step: the hit stop (asked, and frames that ran no
//             step), the coat's white flash, the knockback (how far it slid along the hit in 0.4 s), the rival's health and
//             the HUD's pips over its head, the target ring under it, the control strip with the device's glyphs, a
//             lunge's stamina cost on the arc. A second grunt: a forced telegraph (the red coat pulse and the "!" mark), a
//             dodge then a lunge (stunned: the sway and the "Stunned" tag) and a bite (the finisher). Shots fight_feedback_hit,
//             fight_feedback_telegraph, fight_feedback_stunned, fight_feedback_finisher.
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
  note('spawned two grunts; the novice: attack spam, dodge on the red flash');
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
    for (const r of rs) {
      if (r.phase === 'windup') {
        if (!seen.has(r.id)) seen.set(r.id, t);
      } else seen.delete(r.id);
    }
    // The red flash, seen for a human's reaction time, from a rat close enough to strike: dodge (mash it until a roll starts).
    const flash = live.some((r) => seen.has(r.id) && t - seen.get(r.id) >= NOVICE.react && flat(r.pos, p.pos) < 1.4);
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
    if (!midShot && since(t0, 'fight:hit').some((e) => e.data.by === 'haru' && e.data.landed) && (D.ui('state').hud.fight || {}).strip) {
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
  await S.shot('fight_novice_won');
  const ev = since(t0);
  const hits = ev.filter((e) => e.type === 'fight:hit' && e.data.by === 'haru' && e.data.landed);
  const starts = ev.filter((e) => e.type === 'player:combat' && e.data.phase === 'start');
  const perfect = ev.filter((e) => e.type === 'player:combat' && e.data.phase === 'perfect');
  const hurt = ev.filter((e) => e.type === 'player:hurt').map((e) => e.data.source);
  const p = player();
  const metrics = {
    case: 'novice',
    outcome: out,
    sim: simTime,
    pips: p.health ? p.health.pips : null,
    max: p.health ? p.health.max : null,
    hits: hits.length,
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
  note(`novice: ${out} in ${simTime} s of sim, pips ${metrics.pips}/${metrics.max}; hits ${metrics.hits} (bites ${metrics.bites}, lunges ${metrics.lunges.join(',')}, finishers ${metrics.finishers}); perfect dodges ${metrics.perfectDodges} of ${metrics.dodges}; hurt ${hurt.join(',')}`);
  if (out !== 'won') return fail(`the novice did not win: ${out}`, { metrics });
  if (metrics.hitStops < metrics.hits) return fail(`${metrics.hits} hits but ${metrics.hitStops} hit stops`, { metrics });
  return { ok: true, metrics, log };
}

if (C.case === 'feedback') {
  await S.freshStart('start', 0.5);
  D.region('health', { refill: true });
  const t0 = mark();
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
      const h = since(m, 'fight:hit').find((e) => e.data.by === 'haru');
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
    await S.waitSim(0.3);
    const r1 = rat(id);
    const dir = hit.data.pos ? [r0.pos[0] - player().pos[0], r0.pos[2] - player().pos[2]] : [0, 1];
    const dl = Math.hypot(dir[0], dir[1]) || 1;
    const slide = r1 ? ((r1.pos[0] - r0.pos[0]) * dir[0] + (r1.pos[2] - r0.pos[2]) * dir[1]) / dl : null;
    const hud = D.ui('state').hud;
    const foe = ((hud.fight || {}).foes || []).find((f) => f.id === id) || null;
    return { heldFrames: held, framesToStep: frames, knockback: r3(slide), healthAfter: r1 ? r1.health : 0, hudPipsAfter: foe ? foe.health : null, before };
  }
  const rows = [];
  const kinds = ['bite', 'bite', 'finisher lunge'];
  let firstShot = null;
  for (let k = 0; k < 3; k++) {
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
      knockAsked: hit.data.knock,
      stop: hit.data.stop,
      hitStopAsked: feel[0] ?? null,
      flash: ra ? ra.flash : null,
      ring: hud.targetRing,
      strip: hud.fight && hud.fight.strip ? hud.fight.strip.rows.map((r) => r.label) : null,
    };
    if (k === 0) {
      await S.frames(1);
      await S.shot('fight_feedback_hit');
      firstShot = { ring: hud.targetRing, foes: (hud.fight || {}).foes, strip: (hud.fight || {}).strip };
    }
    const a = await after('grunt_a', hit, before);
    Object.assign(row, a, { pipChange: before.health - a.healthAfter, staminaCost: r3(st0 - player().stamina), staminaArcCost: D.ui('state').hud.staminaCost });
    rows.push(row);
    note(`${kinds[k]}: stop ${row.hitStopAsked} s (${row.heldFrames} frames held), flash ${row.flash && row.flash.kind} ${row.flash && row.flash.k}, knockback ${row.knockback} m, health ${before.health} -> ${row.healthAfter} (HUD pips ${before.hudPips} -> ${row.hudPipsAfter})`);
    if (row.healthAfter <= 0) break;
    // A hit ends a stare down: it stands still again for the next one (staging), the knockback already measured.
    D.region('rivals', { op: 'hold', id: 'grunt_a', sec: 120 });
  }
  // The second grunt: its telegraph, then a dodge and a lunge (stunned), then a bite (the finisher).
  await S.waitSim(1.2);
  const p1 = player();
  const fwd1 = [Math.sin(p1.yaw), Math.cos(p1.yaw)];
  const at1 = [p1.pos[0] + fwd1[0] * 1.3, p1.pos[1], p1.pos[2] + fwd1[1] * 1.3];
  D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_b', at: at1, yaw: p1.yaw + Math.PI, aware: true, hold: 120 }] });
  await S.waitSim(0.8);
  D.region('rivals', { op: 'windup', id: 'grunt_b', attack: 'bite' });
  const tw = await S.holdAt(hold().t + 0.22);
  const tele = rat('grunt_b');
  await S.shot('fight_feedback_telegraph');
  const teleHud = (((D.ui('state').hud.fight || {}).foes || []).find((f) => f.id === 'grunt_b') || null);
  S.release();
  await S.waitSim(0.8);
  // Dodge toward it (0.6 m), then attack as the roll ends: the lunge after a dodge (it stuns).
  {
    const t = await S.holdAt(hold().t + DT);
    D.input('move', stickTo(at1));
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
  await S.frames(1);
  S.release();
  await S.waitSim(0.12);
  await S.shot('fight_feedback_finisher');
  const finPop = (D.ui('state').hud.fight || {}).pop;
  const ev = since(t0);
  const metrics = {
    case: 'feedback',
    hits: rows,
    firstShot,
    telegraph: { flash: tele ? tele.flash : null, phase: tele ? tele.phase : null, hudMark: teleHud ? teleHud.windup : null, t: r3(tw) },
    stun: { hit: stunHit, stunned: stunned ? stunned.stunned : null, stun: stunned ? stunned.stun : null, hudTag: stunHud ? stunHud.stunned : null },
    finisher: { finisher: !!finHit.data.finisher, stop: finHit.data.stop, pop: finPop, beaten: !(rat('grunt_b') || { alive: false }).alive },
    feel: ev.filter((e) => e.type === 'fight:feel').map((e) => `${e.data.kind}:${e.data.sec}:${e.data.why}`),
  };
  const bad = [];
  rows.forEach((r, i) => {
    if (!(r.hitStopAsked > 0)) bad.push(`hit ${i + 1}: no hit stop asked`);
    if (!(r.heldFrames >= 2)) bad.push(`hit ${i + 1}: the hit stop held ${r.heldFrames} frames`);
    if (!r.flash || r.flash.kind !== 'hit') bad.push(`hit ${i + 1}: no white flash on the hit step (${JSON.stringify(r.flash)})`);
    if (!(r.knockback >= 0.04)) bad.push(`hit ${i + 1}: knockback ${r.knockback} m`);
    if (!(r.pipChange >= 1)) bad.push(`hit ${i + 1}: health did not drop (${r.before.health} -> ${r.healthAfter})`);
    if (r.healthAfter > 0 && r.hudPipsAfter !== r.healthAfter) bad.push(`hit ${i + 1}: HUD pips ${r.hudPipsAfter} for health ${r.healthAfter}`);
    // (The hit that beats it: it runs off at once, no longer fighting, so no ring under it on that step.)
    if (!r.ring && r.healthAfter > 0) bad.push(`hit ${i + 1}: no target ring`);
    if ((!r.strip || r.strip.length !== 3) && r.healthAfter > 0) bad.push(`hit ${i + 1}: no control strip`);
  });
  if (rows.length !== 3 || rows[2].lunge !== 'finisher') bad.push(`the combo: ${rows.map((r) => r.lunge || r.kind).join(', ')}`);
  if (rows[2] && !(rows[2].staminaCost > 0.25 && rows[2].staminaArcCost !== null)) bad.push(`the finisher lunge's stamina cost ${rows[2].staminaCost} (arc ${rows[2].staminaArcCost})`);
  if (!tele || !tele.flash || tele.flash.kind !== 'telegraph' || !(tele.flash.k > 0.2)) bad.push(`no red telegraph on the coat (${JSON.stringify(tele && tele.flash)})`);
  if (!teleHud || !teleHud.windup) bad.push('no warning mark over the telegraphing rat');
  if (stunHit.kind !== 'lunge' || !stunned || !stunned.stunned || !stunHud || !stunHud.stunned) bad.push(`not stunned after the lunge (${JSON.stringify(metrics.stun)})`);
  if (!metrics.finisher.finisher || !metrics.finisher.beaten || metrics.finisher.pop !== 'Finisher') bad.push(`no finisher (${JSON.stringify(metrics.finisher)})`);
  if (bad.length) return fail(bad.join('; '), { metrics });
  return { ok: true, metrics, log };
}

return fail(`unknown case ${C.case}`);
