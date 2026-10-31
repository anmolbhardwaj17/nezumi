// P5-012 the bottle-cap shield (GAME.md "Chapter 4 systems": Bottle-cap shield) in combat_lab on Weighty. Page side: the body
// of an async function. Haru is driven ONLY through debug.input; staging is the gadget slot (region('gadget')), the respawn,
// the health refill and the rival spawns.
//   1. The blocker bot, 5 seeds (the grunts' ids seed their brains: cooldowns, circling, bite or lunge): two grunts, and a bot
//      that holds block when it has seen a rat's red telegraph flash for a human's reaction time (0.2 s) and keeps it up
//      until that rat's strike is over, facing it with a small stick push; otherwise it taps attack (bites, the combo's
//      finisher) and closes in. It never dodges. It must end every fight on 2 pips or more (5 of 5). Quotes the time, the
//      pips, blocks, perfect blocks, strikes that came from the side, hits and finishers per seed.
//   2. A perfect block: the rat staggers (phase stagger, stunned) on the next frame and a hit in its 0.8 s window is a
//      finisher (events quoted). Shots shield_lab_guard (the raised guard, the floor arc, the strip's Block row lit) and
//      shield_lab_perfect (the "Perfect block" pop over the rat).
//   3. The novice who holds block all the time (never attacks, never dodges, no stick) against two fresh grunts for up to
//      40 s of sim: he must lose stamina (the bar does not refill while the guard is up) and be hit (from the side, or when
//      the guard drops at 0). Quotes the stamina low, blocks, guard drops, side and behind hits, hurts and pips.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const rivals = () => D.region('rivals') || { rats: [], fights: [], log: [] };
const player = () => D.state().player;
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const SEEDS = [1, 2, 3, 4, 5];
const BOT = { react: 0.2, tap: 0.12, near: 0.5, limit: 90, reach: 1.4 };
const HOLDER = { limit: 40 };

/** The move stick (camera relative) toward a world point, scaled by `k`. */
const stickTo = (to, k = 1) => {
  const p = player().pos;
  const yaw = D.region('cameraYaw');
  const dx = to[0] - p[0];
  const dz = to[2] - p[2];
  const l = Math.hypot(dx, dz) || 1;
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * k, ((dx * f[0] + dz * f[1]) / l) * k];
};
const clear = () => {
  D.input('move', [0, 0]);
  D.input('attack', false);
  D.input('dodge', false);
  D.input('block', false);
};

// P5-070: the shield_warm.js step before this one (the first guard-up made no program), quoted here.
for (const l of window.__shieldWarmLog || []) log.push(`shield_warm: ${l}`);
clear();
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: true });
const slot = D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });
if (!slot || !slot.shield || !slot.shield.equipped) return fail(`the shield is not in the slot: ${JSON.stringify(slot)}`);
note(`gadget slot: ${slot.save.equipped}; perfect window ${slot.shield.window} s; cap worn ${slot.shield.gear.worn}`);

/** One fight against two fresh grunts; `who` is 'bot' or 'holder'. */
async function fight(who, seed, shots) {
  D.region('rivals', { op: 'remove' });
  await S.freshStart('start', 0.5);
  D.region('health', { refill: true });
  // Every fight starts on a full stamina bar (the last one may have spent it; the guard holds the refill).
  await S.until('a full stamina bar', () => (player().stamina ?? 1) >= 0.995, 8);
  await S.waitSim(0.3);
  const t0 = mark();
  const ts = now();
  const ids = [`s${seed}_grunt_1`, `s${seed}_grunt_2`];
  D.region('rivals', { op: 'spawn', rats: [{ id: ids[0], anchor: 'grunt_n', aware: true }, { id: ids[1], anchor: 'grunt_nw', aware: true }] });
  const seen = new Map();
  let lastTap = -9;
  let tapDown = false;
  let blockFor = null;
  let staminaLow = 1;
  let pipsLow = 99;
  let out = null;
  let perfectSeen = null;
  let guardShot = !shots;
  let perfectShot = !shots;
  for (;;) {
    const p = player();
    const rs = rivals().rats.filter((r) => ids.includes(r.id));
    const live = rs.filter((r) => r.alive);
    const t = now();
    staminaLow = Math.min(staminaLow, p.stamina ?? 1);
    if (p.health) pipsLow = Math.min(pipsLow, p.health.pips);
    if (rs.length > 0 && live.length === 0) {
      out = 'won';
      break;
    }
    if (p.knockedOut || since(t0, 'player:knockout').length > 0) {
      out = 'knocked out';
      break;
    }
    const limit = who === 'bot' ? BOT.limit : HOLDER.limit;
    if (t - ts > limit) {
      out = who === 'bot' ? `still fighting after ${limit} s` : 'time up';
      break;
    }
    // The red telegraph flash, as a player sees it.
    for (const r of rs) {
      if (r.phase === 'windup' && r.flash && r.flash.kind === 'telegraph') {
        if (!seen.has(r.id)) seen.set(r.id, t);
      } else if (r.phase !== 'strike') seen.delete(r.id);
    }
    // A perfect block that just happened: the rat's state on the very next frame.
    if (!perfectSeen) {
      const parry = since(t0, 'rival:attack').find((e) => e.data.phase === 'parried');
      if (parry) {
        const r = rs.find((x) => x.id === parry.data.id);
        perfectSeen = { t: Number((parry.t - ts).toFixed(2)), id: parry.data.id, kind: parry.data.kind, phase: r ? r.phase : null, stunned: r ? r.stunned : null, stun: r ? r.stun : null, guard: r ? r.guard : null };
        note(`perfect block on ${parry.data.id}'s ${parry.data.kind}: next frame phase ${perfectSeen.phase}, stunned ${perfectSeen.stunned} (${perfectSeen.stun} s left), guard ${perfectSeen.guard}`);
        if (!perfectShot) {
          perfectShot = true;
          clear();
          await S.shot('shield_lab_perfect');
          continue;
        }
      }
    }
    if (who === 'holder') {
      D.input('block', true);
      await S.frames(1);
      continue;
    }
    // The bot: block when a rat close enough to strike has flashed red for the reaction time; keep it up through its strike.
    if (blockFor) {
      const r = rs.find((x) => x.id === blockFor);
      if (!r || !r.alive || (r.phase !== 'windup' && r.phase !== 'strike')) blockFor = null;
    }
    if (!blockFor) {
      const flashing = live.filter((r) => seen.has(r.id) && t - seen.get(r.id) >= BOT.react && flat(r.pos, p.pos) < BOT.reach);
      if (flashing.length > 0) blockFor = flashing[0].id;
    }
    if (blockFor) {
      const r = rs.find((x) => x.id === blockFor);
      D.input('attack', false);
      tapDown = false;
      D.input('block', true);
      // Face it: a small push toward it while it stands off the facing (the raised guard walks slowly).
      const off = Math.abs(wrap(Math.atan2(r.pos[0] - p.pos[0], r.pos[2] - p.pos[2]) - p.yaw));
      D.input('move', off > 0.45 ? stickTo(r.pos, 0.3) : [0, 0]);
      if (!guardShot && p.shield && p.shield.up && (D.ui('state').hud.fight || {}).strip) {
        guardShot = true;
        await S.shot('shield_lab_guard');
      }
    } else {
      D.input('block', false);
      const near = [...live].sort((a, b) => flat(a.pos, p.pos) - flat(b.pos, p.pos))[0];
      D.input('move', near && flat(near.pos, p.pos) > BOT.near ? stickTo(near.pos) : [0, 0]);
      if (tapDown) {
        D.input('attack', false);
        tapDown = false;
      } else if (t - lastTap >= BOT.tap) {
        D.input('attack', true);
        tapDown = true;
        lastTap = t;
      }
    }
    await S.frames(1);
  }
  clear();
  const sim = Number((now() - ts).toFixed(2));
  await S.waitSim(0.6);
  const ev = since(t0);
  const sh = ev.filter((e) => e.type === 'player:shield');
  const hits = ev.filter((e) => e.type === 'fight:hit' && e.data.by === 'haru' && e.data.landed);
  const p = player();
  const parried = ev.filter((e) => e.type === 'rival:attack' && e.data.phase === 'parried');
  // A finisher inside the stagger window after a perfect block (0.8 s).
  const finAfter = parried
    .map((pe) => hits.find((h) => h.data.finisher && h.data.target === pe.data.id && h.t >= pe.t && h.t <= pe.t + 0.85))
    .filter(Boolean)
    .map((h) => ({ t: Number((h.t - ts).toFixed(2)), target: h.data.target, kind: h.data.lunge || h.data.kind, n: h.data.n }));
  const m = {
    who,
    seed,
    outcome: out,
    sim,
    // Pips at the end (a knock out refills them at the checkpoint) and the lowest seen.
    pips: out === 'knocked out' ? 0 : p.health ? p.health.pips : null,
    pipsLow: pipsLow === 99 ? null : pipsLow,
    max: p.health ? p.health.max : null,
    staminaLow: Number(staminaLow.toFixed(3)),
    blocks: sh.filter((e) => e.data.phase === 'block').length,
    perfects: sh.filter((e) => e.data.phase === 'perfect').length,
    drops: sh.filter((e) => e.data.phase === 'drop').length,
    side: sh.filter((e) => e.data.phase === 'open').map((e) => `${e.data.kind}:${e.data.miss}`),
    hurt: ev.filter((e) => e.type === 'player:hurt').map((e) => e.data.source),
    hits: hits.length,
    finishers: hits.filter((e) => e.data.finisher).length,
    windups: ev.filter((e) => e.type === 'rival:attack' && e.data.phase === 'windup').length,
    slowmo: ev.filter((e) => e.type === 'fight:feel' && e.data.kind === 'slowmo' && e.data.why === 'perfect_block').map((e) => `${e.data.k}x${e.data.sec}s`),
    perfect: perfectSeen,
    finisherAfterPerfect: finAfter,
  };
  note(`${who} seed ${seed}: ${out} in ${sim} s, pips ${m.pips}/${m.max}, stamina low ${m.staminaLow}; blocks ${m.blocks}, perfect ${m.perfects}, drops ${m.drops}, open ${m.side.join(',') || 'none'}; hurt ${m.hurt.join(',') || 'none'}; hits ${m.hits}, finishers ${m.finishers} (${m.finisherAfterPerfect.length} in a parry window); windups ${m.windups}`);
  return m;
}

const runs = [];
for (const seed of SEEDS) {
  S.progress(`bot seed ${seed}`);
  runs.push(await fight('bot', seed, seed === SEEDS[0]));
}
const metrics = { bot: runs };
const bad = runs.filter((r) => r.outcome !== 'won' || (r.pips ?? 0) < 2);
if (bad.length > 0) return fail(`the blocker bot ended ${bad.length} of ${runs.length} fights under 2 pips or lost: ${bad.map((r) => `seed ${r.seed} ${r.outcome} pips ${r.pips}`).join('; ')}`, { metrics });
const withPerfect = runs.filter((r) => r.perfect);
if (withPerfect.length === 0) return fail('no perfect block in any seed', { metrics });
const pf = withPerfect[0].perfect;
if (pf.phase !== 'stagger' || pf.stunned !== true) return fail(`after a perfect block the rat is ${pf.phase}, stunned ${pf.stunned} (want stagger, stunned)`, { metrics });
const fin = runs.flatMap((r) => r.finisherAfterPerfect);
if (fin.length === 0) return fail('no finisher landed in a perfect block stagger window', { metrics });
if (!runs.some((r) => r.slowmo.length > 0)) return fail('no slow motion on a perfect block', { metrics });
S.progress('holder');
const holder = await fight('holder', 6, false);
metrics.holder = holder;
const lost = 1 - holder.staminaLow;
if (lost < 0.25) return fail(`the block holder lost only ${lost.toFixed(2)} of the stamina bar`, { metrics });
if (holder.hurt.length < 1) return fail('the block holder was never hit', { metrics });
note(`summary: bot ${runs.filter((r) => r.outcome === 'won' && r.pips >= 2).length}/5 on 2+ pips (pips ${runs.map((r) => r.pips).join(',')}); perfect blocks ${runs.map((r) => r.perfects).join(',')}; finishers in a parry window ${fin.length}; holder stamina low ${holder.staminaLow}, hurt ${holder.hurt.length}, drops ${holder.drops}`);
return { ok: true, metrics, log };
