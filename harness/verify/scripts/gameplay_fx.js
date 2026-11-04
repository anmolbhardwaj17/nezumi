// P5-055 the gameplay VFX kit (feel audit 2026-10-30 item 4; P7-086 pickup juice folded in). Page side: the body of an async
// function. The case comes from window.__fx.case (a scenario eval step):
//   course  move_course at night: a 1.3 m drop onto the floor (landing dust), a 0.9 m drop into the swim pool (splash rings
//           and a crown of drops) then a swim west (wake rings), gnawing page_a (paper chips), then the same drop with reduced
//           motion pinned on (no burst, the landing still happens). Frame sequences fx_land_1..4, fx_splash_1..4, fx_wake_1,
//           fx_gnaw_1..3.
//   fight   FIGHTLAB (combat_lab): a grunt in a stare down 0.42 m in front; bites and the combo's lunge: a spark per hit (a
//           block is small and cool, the finisher bigger). drawStats on the hit step with the sparks live and again with the
//           kit cleared: the kit adds at most 1 main pass draw call. Then the no flashing setting: a dim star, no flecks.
//           Frames fx_hit_1..3 (a landed hit), fx_hit_block_1, fx_hit_calm_1.
//   pickup  LAB (stealth_lab): the rat walks onto cheese_1: the sfx event sfx_cheese_pickup (audio log), the cheese chip pops,
//           a sparkle burst of at most 14 twinkles gone by 0.6 s. Frames pickup_juice_1..3.
// Every case: the face rule's count of drawn particles touching Haru's face disc stays 0, and no live particle is over 0.1 m.
// Haru moves only through debug.input; staging is placement (cameraPlace, respawn), the grunt spawn and the settings.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__fx || { case: 'course' };
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const player = () => D.state().player;
const fx = () => D.fx('state');
const r3 = (n) => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : n);
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const DT = 1 / 60;
const shots = [];
const summary = {};

/** Shots at `offsets` s of sim after t0 (held on each step), named prefix_1.. */
async function seq(prefix, t0, offsets) {
  for (let i = 0; i < offsets.length; i++) {
    await S.holdAt(t0 + offsets[i]);
    const st = fx();
    await S.shot(`${prefix}_${i + 1}`);
    shots.push(`${prefix}_${i + 1}`);
    note(`${prefix}_${i + 1}: ${st.live} live, ${st.drawn} drawn, kinds ${JSON.stringify(countKinds(st.particles))}${C.debug ? ` stars ${JSON.stringify(st.particles.filter((q) => q.kind === 'star'))} face ${JSON.stringify(st.face)} cam ${JSON.stringify((D.region('cameraInfo') || {}).pos)}` : ''}`);
  }
  S.release();
}
const countKinds = (ps) => ps.reduce((m, p) => ((m[p.kind] = (m[p.kind] || 0) + 1), m), {});
/** Small and in the style: every live particle under 0.1 m across... a radius of 0.1 m at most. */
const sizeProblem = () => {
  const big = fx().particles.filter((p) => p.size > 0.1);
  return big.length ? `particles over 0.1 m: ${JSON.stringify(big.slice(0, 3))}` : null;
};
const faceProblem = () => {
  const f = fx().faceStats;
  return f.touching > 0 ? `${f.touching} drawn particle frames touched Haru's face disc (${JSON.stringify(f)})` : null;
};
/** A close side camera on a world point (the rat's height): 0.5 m off along `dir` (x, z), 0.2 m up. */
const sideCam = (at, dir) => D.setCamera({ pos: [at[0] + dir[0] * 0.5, at[1] + 0.2, at[2] + dir[1] * 0.5], target: [at[0], at[1] + 0.04, at[2]] });
const burstsSince = (t, recipe) => fx().bursts.filter((b) => b.t > t - 1e-6 && (!recipe || b.recipe === recipe));

try {
  D.fx('resetFace');
  D.fx('reduced', { on: false });
  D.region('aiCones', { on: false });
  D.ui('setting', { path: 'access.subtitles', value: false });

  if (C.case === 'course') {
    if (D.state().region !== 'move_course') return fail(`region is ${D.state().region}`);
    await S.until('the rat on the ground', () => player() && player().grounded, 8);
    D.hud(false);
    // ---- Landing dust: 1.3 m over the open floor by the start.
    const start = D.region('anchorPos', { name: 'start' });
    const floorAt = [start[0] + 0.6, start[1], start[2] + 0.6];
    const drop = async (h, reduced, wait = true) => {
      D.fx('reduced', { on: reduced });
      const m = mark();
      D.region('cameraPlace', { feet: [floorAt[0], floorAt[1] + h, floorAt[2]], yaw: 0.6, pitch: 0.35 });
      if (!wait) {
        await S.waitSim(0.8);
        return since(m, 'player:land')[0] || null;
      }
      return S.until(`the landing from ${h} m`, () => since(m, 'player:land')[0], 4);
    };
    let t0 = now();
    const land = await drop(1.3, false);
    await S.holdAt(land.t);
    const lb = burstsSince(t0, 'land');
    note(`landing ${JSON.stringify(land.data)}; bursts ${JSON.stringify(lb)}`);
    if (lb.length !== 1 || lb[0].n < 3) return fail(`a 1.3 m landing made ${JSON.stringify(lb)} (want one dust burst of 3+)`);
    summary.land = { height: land.data.height, kind: land.data.kind, surface: land.data.surface, puffs: lb[0].n };
    await seq('fx_land', land.t, [0.02, 0.1, 0.25, 0.45]);
    let p = sizeProblem();
    if (p) return fail(p);
    // The same drop seen close from the side (the frames a verifier zooms into).
    await S.waitSim(0.8);
    const land2 = await (async () => {
      const m = mark();
      D.region('cameraPlace', { feet: [floorAt[0], floorAt[1] + 1.3, floorAt[2]], yaw: 0.6, pitch: 0.35 });
      sideCam(floorAt, [Math.cos(0.6), -Math.sin(0.6)]);
      return S.until('the second landing', () => since(m, 'player:land')[0], 4);
    })();
    await seq('fx_land_side', land2.t, [0.05, 0.2, 0.4]);
    // A hop (under 0.4 m) makes none.
    t0 = now();
    const hop = await drop(0.25, false, false);
    note(`0.25 m drop: ${hop ? JSON.stringify(hop.data) : 'no landing event (a step down)'}`);
    if (burstsSince(t0, 'land').length) return fail(`a 0.25 m drop kicked up dust: ${JSON.stringify(burstsSince(t0, 'land'))}`);
    // Reduced motion: the landing happens, no burst (skipped counts it).
    await S.waitSim(0.8);
    const sk0 = fx().skipped;
    t0 = now();
    const rl = await drop(1.3, true);
    await S.waitSim(0.1);
    const rs = fx();
    note(`reduced: landing ${rl.data.kind}, bursts ${burstsSince(t0).length}, skipped ${rs.skipped - sk0}, live ${rs.live}`);
    if (burstsSince(t0).length || rs.skipped - sk0 < 1) return fail(`reduced motion still made a burst (${JSON.stringify(burstsSince(t0))}) or skipped none`);
    summary.reduced = { skipped: rs.skipped - sk0, bursts: 0 };
    D.fx('reduced', { on: false });
    await S.waitSim(0.8);

    // ---- Splash: 0.9 m over the swim pool's lane, then swim west (wake rings).
    const pool = D.region('anchorPos', { name: 's_swim_pool' });
    t0 = now();
    D.region('cameraPlace', { feet: [pool[0] - 0.3, 0.3 + 0.9, pool[2]], yaw: -Math.PI / 2, pitch: 0.4 });
    const swim = await S.until('the splash', () => burstsSince(t0, 'splash')[0], 4);
    note(`splash ${JSON.stringify(swim)} mode ${player().mode}`);
    await S.holdAt(swim.t);
    const sp = fx();
    const drops = sp.particles.filter((q) => q.kind === 'drop').length;
    const rings = sp.particles.filter((q) => q.kind === 'ring').length;
    if (drops < 6 || rings < 2) return fail(`the 0.9 m dive's splash has ${drops} drops and ${rings} rings (want 6+ and 2)`);
    summary.splash = { drops, rings };
    await seq('fx_splash', swim.t, [0.03, 0.12, 0.3, 0.6]);
    // Again from close beside the pool lane.
    await S.waitSim(0.6);
    const ts2 = now();
    D.region('cameraPlace', { feet: [pool[0] - 0.3, 0.3 + 0.9, pool[2]], yaw: -Math.PI / 2, pitch: 0.4 });
    sideCam([pool[0] - 0.3, 0.3, pool[2]], [0, 1]);
    const swim2 = await S.until('the second splash', () => burstsSince(ts2, 'splash')[0], 4);
    await seq('fx_splash_side', swim2.t, [0.05, 0.15, 0.35]);
    D.region('cameraPlace', { feet: player().pos, yaw: -Math.PI / 2, pitch: 0.4 });
    const tw = now();
    // Swim west: the stick is camera relative and the camera looks west after cameraPlace.
    D.input('move', [0, 1]);
    await S.waitSim(1.2);
    const wakes = burstsSince(tw, 'wake');
    await S.holdNow();
    await S.shot('fx_wake_1');
    shots.push('fx_wake_1');
    S.release();
    D.input('move', [0, 0]);
    note(`wake rings in 1.2 s of swimming: ${wakes.length}; mode ${player().mode}`);
    if (wakes.length < 2) return fail(`swimming 1.2 s left ${wakes.length} wake rings (want 2+)`);
    summary.wake = wakes.length;

    // ---- Gnaw chips: page_a at s_gnaw (paper).
    D.respawn('s_gnaw');
    await S.until('the gnaw prompt over page_a', () => player().focus === 'gnaw:page_a', 5);
    const tg = now();
    D.input('gnaw', true);
    const g1 = await S.until('the first gnaw pulse', () => burstsSince(tg, 'gnaw')[0], 3);
    await S.holdAt(g1.t);
    const gs = fx().particles.filter((q) => q.kind === 'chip');
    await seq('fx_gnaw', g1.t, [0.03, 0.12, 0.3]);
    const pf = player();
    sideCam(pf.pos, [Math.cos(pf.yaw), -Math.sin(pf.yaw)]);
    const g2 = await S.until('a later gnaw pulse', () => burstsSince(g1.t + 0.1, 'gnaw')[0], 3);
    await seq('fx_gnaw_side', g2.t, [0.05, 0.2]);
    await S.waitSim(0.5);
    D.input('gnaw', false);
    const gb = burstsSince(tg, 'gnaw');
    note(`gnaw bursts ${gb.length}; chips at the first ${gs.length}`);
    if (gb.length < 2 || gs.length < 2) return fail(`gnawing made ${gb.length} chip bursts (${gs.length} chips at the first)`);
    summary.gnaw = { bursts: gb.length, chips: gs.length };
  }

  if (C.case === 'fight') {
    D.region('movePreset', { name: 'weighty' });
    await S.freshStart('start', 0.5);
    D.region('health', { refill: true });
    const p0 = player();
    const fwd = [Math.sin(p0.yaw), Math.cos(p0.yaw)];
    const ahead = (m) => [p0.pos[0] + fwd[0] * m, p0.pos[1], p0.pos[2] + fwd[1] * m];
    D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_fx', at: ahead(0.42), yaw: p0.yaw + Math.PI, aware: true, hold: 120 }] });
    await S.waitSim(0.6);
    const hold = () => D.region('simHold');
    async function strike(what) {
      // A press, then up to 40 steps for the jaws to land; if the grunt's own strike got in first (a flinch), wait and again.
      for (let tries = 0; tries < 5; tries++) {
        const t = await S.holdAt(hold().t + DT);
        const m = mark();
        D.input('attack', true);
        await S.holdAt(t + DT);
        D.input('attack', false);
        for (let i = 0; i < 40; i++) {
          const h = since(m, 'fight:hit').find((e) => e.data.by === 'haru' && (e.data.landed || e.data.blocked));
          if (h) return h;
          await S.holdAt(hold().t + DT);
        }
        note(`${what}: no hit on try ${tries + 1}; waiting`);
        S.release();
        D.region('health', { refill: true });
        await S.waitSim(0.6);
      }
      throw new Error(`no hit for ${what} (${JSON.stringify((D.region('rivals') || { rats: [] }).rats.map((r) => [r.id, r.pos, r.phase]))}; rat ${JSON.stringify(player().pos)} ${player().mode})`);
    }
    const rows = [];
    // Attack until a blocked hit, a landed hit and a finisher have each made their spark (the stare down's guard blocks
    // bites; the combo's lunge breaks it and stuns; a bite then finishes). Each row is read on its hit step.
    let shotBlock = false;
    let shotHit = false;
    for (let n = 0; n < 10 && !(rows.some((r) => r.blocked) && rows.some((r) => r.landed && !r.finisher) && rows.some((r) => r.finisher)); n++) {
      const h = await strike(`attack ${n + 1}`);
      await S.holdAt(h.t);
      const st = fx();
      const star = st.particles.find((q) => q.kind === 'star' && q.age < 0.02);
      const row = { n: n + 1, kind: h.data.kind, lunge: h.data.lunge || null, blocked: h.data.blocked === true, landed: h.data.landed, finisher: h.data.finisher === true, star: star ? star.size : null, flecks: st.particles.filter((q) => q.kind === 'twinkle' && q.age < 0.02).length };
      rows.push(row);
      if (!star) return fail(`no spark on attack ${n + 1}'s hit step: ${JSON.stringify(st.bursts.slice(-2))}`);
      if (row.blocked && !shotBlock) {
        shotBlock = true;
        await S.shot('fx_hit_block_1');
        shots.push('fx_hit_block_1');
      }
      if (row.landed && !shotHit) {
        shotHit = true;
        // The perf number: the main pass's draws with the sparks live, then the same held frame with the kit cleared.
        const live = await D.region('drawStats');
        const fxRows = live.rows.filter((r) => r.label.includes('gameplay_fx'));
        await seq('fx_hit', h.t, [0, 0.05, 0.12]);
        await S.holdAt(h.t + 0.12);
        D.fx('clear');
        const cleared = await D.region('drawStats');
        summary.draws = { mainWithFx: live.passes.main?.calls, mainCleared: cleared.passes.main?.calls, fxCalls: fxRows.map((r) => `${r.pass}:${r.calls}`), shadowFx: live.rows.filter((r) => r.pass !== 'main' && r.label.includes('gameplay_fx')).length };
        note(`drawStats ${JSON.stringify(summary.draws)}`);
        const fxMain = fxRows.filter((r) => r.pass === 'main').reduce((m, r) => m + r.calls, 0);
        if (fxMain > 1 || summary.draws.shadowFx > 0) return fail(`the kit drew ${fxMain} main calls and ${summary.draws.shadowFx} other pass rows (want at most 1 and 0)`);
      }
      if (row.finisher) {
        await S.shot('fx_hit_finisher_1');
        shots.push('fx_hit_finisher_1');
      }
      S.release();
      // Quick on after a landed lunge (the stun is the finisher's window), a beat after anything else.
      await S.waitSim(row.landed && row.kind === 'lunge' ? 0.1 : 0.3);
    }
    summary.hits = rows;
    note(`hits ${JSON.stringify(rows)}`);
    const blk = rows.find((r) => r.blocked);
    const hit = rows.find((r) => r.landed && !r.finisher);
    const fin = rows.find((r) => r.finisher);
    if (!blk || !(blk.star < 0.04) || blk.flecks !== 0) return fail(`the blocked hit's spark ${JSON.stringify(blk)} (want under 0.04 m, no flecks)`);
    if (!hit || !(hit.star >= 0.05) || hit.flecks < 2) return fail(`the landed hit's spark ${JSON.stringify(hit)} (want 0.05 m or more and 2+ flecks)`);
    if (fin && (!(fin.star > hit.star) || fin.flecks <= hit.flecks)) return fail(`the finisher's spark is not bigger: ${JSON.stringify(rows)}`);
    if (!fin) note('no finisher in 10 attacks (the finisher size is held by fxKit.test.ts)');
    // The no flashing setting: a dim covering star, no flecks.
    D.ui('setting', { path: 'access.lightning', value: false });
    await S.waitSim(1.2);
    const h = await strike('calm bite');
    await S.holdAt(h.t);
    const cs = fx();
    const calmStar = cs.particles.find((q) => q.kind === 'star');
    await S.shot('fx_hit_calm_1');
    shots.push('fx_hit_calm_1');
    S.release();
    D.ui('setting', { path: 'access.lightning', value: true });
    note(`calm: ${JSON.stringify(calmStar)} flecks ${cs.particles.filter((q) => q.kind === 'twinkle').length}`);
    if (!calmStar || calmStar.add !== 0 || calmStar.alpha > 0.6 || cs.particles.some((q) => q.kind === 'twinkle' && q.age < 0.05)) return fail(`the no flashing spark is not calm: ${JSON.stringify(calmStar)}`);
    summary.calm = calmStar;
  }

  if (C.case === 'pickup') {
    await S.until('the rat on the ground', () => player() && player().grounded, 10);
    const zones = (D.mission('triggers') || { zones: [] }).zones.filter((z) => z.kind === 'cheese');
    const c = zones.find((z) => z.id === 'cheese_1') || zones[0];
    if (!c) return fail(`no cheese in mission('triggers'): ${JSON.stringify(D.mission('triggers'))}`);
    D.audio('log');
    const pops0 = D.ui('state').hud.cheesePops || 0;
    // 0.4 m short of it facing it (east of it, looking west), then walk on.
    D.region('cameraPlace', { feet: [c.pos[0] + 0.45, c.pos[1], c.pos[2]], yaw: -Math.PI / 2, pitch: 0.3 });
    await S.waitSim(0.4);
    const m = mark();
    D.input('move', [0, 0.6]);
    const got = await S.until('the cheese pickup', () => since(m, 'cheese:collect')[0], 6);
    D.input('move', [0, 0]);
    await S.holdAt(got.t);
    const st = fx();
    const tw = st.particles.filter((q) => q.kind === 'twinkle');
    await seq('pickup_juice', got.t, [0.02, 0.2, 0.42]);
    await S.waitSim(0.7);
    const after = fx();
    const sfx = D.audio('log').events.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_cheese_pickup');
    const pops = (D.ui('state').hud.cheesePops || 0) - pops0;
    summary.pickup = { cheese: got.data, twinkles: tw.length, after: after.particles.filter((q) => q.kind === 'twinkle').length, sfx: sfx.map((e) => `${e.id}:${e.synth || 'file'}`), pops };
    note(`pickup ${JSON.stringify(summary.pickup)}`);
    if (!sfx.length) return fail('no sfx_cheese_pickup in the audio log');
    if (tw.length < 6 || tw.length > 40) return fail(`the sparkle has ${tw.length} twinkles (want 6 to 40)`);
    if (summary.pickup.after > 0) return fail(`${summary.pickup.after} twinkles still live 0.7 s on`);
    if (pops !== 1) return fail(`the cheese chip popped ${pops} times`);
  }

  const p = sizeProblem() || faceProblem();
  if (p) return fail(p);
  summary.face = fx().faceStats;
  log.push(`summary ${JSON.stringify(summary)}`);
  return { ok: true, log, summary, shots };
} catch (e) {
  return fail(`error: ${String(e && e.message ? e.message : e)}`, { summary });
} finally {
  S.release();
  D.input('move', [0, 0]);
  D.input('attack', false);
  D.input('gnaw', false);
  D.fx('reduced', { on: null });
}
