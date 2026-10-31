// P5-011 sneak takedown in camp_lab (GAME.md "Chapter 4 systems": Sneak takedown). Page side: the body of an async function.
//   1. A pacing grunt (staging: a camp grunt on a two point route south of the patrol block, a 6 s look at each end) walks
//      west toward the hide crate; Haru waits behind the crate's west face. When the grunt stops at its west end and faces
//      east, Haru sneaks round the crate's south side to its back (input only: stick and sneak), the Takedown prompt shows
//      (from 0.8 m), and attack bites its nape: player:combat takedown start and hit, takedown:done, the grunt down.
//   2. Haru walks off west out of its sight. A second grunt (staging) walks past and finds the body (rival:body, it goes to
//      look: investigating, never alert). The taken down grunt stays down every sample for 30 s of sim; its stir tell starts
//      27 s in (mission:event grunt_waking, takedown:stir), shot takedown_lab_stir, then it wakes (takedown:wake) dazed and searches (camp act
//      search, rival:state to search, investigating), then walks back.
//   3. The prompt set: Haru behind a standing grunt in the lit station by the west lantern, the HUD on; the prompt text with
//      the keyboard and mouse, Xbox and PlayStation glyphs (stubbed pads), a shot each, and the frame cost (debug.perf).
//   4. From the front: a grunt standing 0.3 m in front of him facing him, unaware; no prompt; sneak and attack is a plain
//      bite (player:combat bite) that steps in and lands, and it starts a fight (rival:state hunt, fight:start).
// Haru is driven ONLY through debug.input; staging is the respawns and the rival spawns.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const metrics = {};
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const camp = () => D.region('camp') || { rats: [] };
const rat = (id) => camp().rats.find((r) => r.id === id) || null;
const player = () => D.state().player;
const combat = () => (D.region('combat') || {}).player || {};
const hud = () => D.ui('state').hud;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (p) => p.map((n) => +n.toFixed(2));
const evs = (t, re) => D.events().filter((e) => e.t > t && re.test(e.type));
const quote = (e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 140)}`;
const fail = (reason) => ({ ok: false, reason, log, metrics, summary: { camp: camp(), combat: combat() } });
const PI = Math.PI;

const clear = () => {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.input('attack', false);
};
/** Stick toward a world direction (dx, dz) at `mag`, relative to the camera's move yaw. */
const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
/** Walks to `pt` steering every frame; `o.each()` runs every frame and may return true to stop early. */
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  for (;;) {
    const p = player().pos;
    const d = flat(p, pt);
    if (d <= tol) break;
    if (o.each && o.each()) break;
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`goto ${r2(pt)} timed out at ${r2(p)}`);
    stick(pt[0] - p[0], pt[2] - p[2], o.mag ?? (d < 0.25 ? 0.55 : 1));
    await S.frames(1);
  }
  if (o.stop !== false) D.input('move', [0, 0]);
};
const tap = async (action) => {
  D.input(action, true);
  await S.frames(2);
  D.input(action, false);
};

// The pacing route (camp_lab CAMP_LAB.takedown): A by the hide crate, B east of it, a 6 s look at each end.
const A = [2.85, 0, -2.0];
const B = [4.45, 0, -2.0];
const L = flat(A, B);

try {
  if (D.state().region !== 'camp_lab') return fail(`expected camp_lab, got ${D.state().region}`);
  clear();
  D.region('movePreset', { name: 'weighty' });
  D.region('camp', { op: 'remove' });
  D.respawn('td_wait');
  await S.waitSim(0.6);

  // ---- 1. The takedown from behind.
  D.region('rivals', { op: 'spawn', rats: [{ id: 'pacer', at: B, yaw: -PI / 2, group: 'camp', route: { points: [A, B], start: L + 0.3, pause: 6 } }] });
  if (!rat('pacer')) return fail('the pacing grunt did not spawn');
  await S.until('the pacer stopped at its west end', () => {
    const r = rat('pacer');
    return r && r.route && r.route.corner === 0 && r.route.pause > 0;
  }, 12);
  const atA = rat('pacer');
  note(`pacer at its west end ${r2(atA.pos)}, facing ${atA.yaw.toFixed(2)}, meter ${atA.meter} ${atA.state}, pause ${atA.route.pause.toFixed(2)} s`);
  if (atA.state !== 'unaware') return fail(`the pacer is ${atA.state} before he moved (it should not know he is there)`);
  const mark1 = now() - 1e-6;
  D.input('sneak', true);
  let promptSeen = null;
  const watchPrompt = () => {
    if (!promptSeen && player().focus === 'takedown:pacer' && hud().prompt) promptSeen = { at: now(), d: flat(player().pos, rat('pacer').pos), prompt: hud().prompt };
    return false;
  };
  await goto([1.32, 0, -2.44], { each: watchPrompt });
  await goto([2.3, 0, -2.44], { each: watchPrompt });
  let pressedAt = null;
  await goto([2.47, 0, -2.04], {
    tol: 0.05,
    each: () => {
      watchPrompt();
      const r = rat('pacer');
      return combat().prompt === 'pacer' && flat(player().pos, r.pos) <= 0.45;
    },
  });
  const pr = rat('pacer');
  const dPress = flat(player().pos, pr.pos);
  note(`press at ${r2(player().pos)}: ${dPress.toFixed(3)} m from the pacer, its state ${pr.state} (meter ${pr.meter}), act ${pr.act}, prompt ${combat().prompt}`);
  if (pr.act !== 'patrol' || (pr.state !== 'unaware' && pr.state !== 'suspicious')) return fail(`the pacer is ${pr.act} / ${pr.state} when he got behind it`);
  await tap('attack');
  pressedAt = now();
  await S.until('the takedown to land', () => evs(mark1, /^takedown:done$/).length > 0, 2);
  const startEv = evs(mark1, /^player:combat$/).find((e) => e.data.phase === 'start');
  const hitEv = evs(mark1, /^player:combat$/).find((e) => e.data.phase === 'hit' || e.data.phase === 'miss');
  const done = evs(mark1, /^takedown:done$/)[0];
  metrics.takedown = { promptAt: promptSeen && { d: +promptSeen.d.toFixed(3), prompt: promptSeen.prompt }, pressDist: +dPress.toFixed(3), state: pr.state, start: startEv && quote(startEv), hit: hitEv && quote(hitEv), done: quote(done) };
  note(`events: ${[startEv, hitEv, done].filter(Boolean).map(quote).join(' | ')}`);
  if (!promptSeen) return fail('no Takedown prompt showed on the way in');
  if (!promptSeen.prompt.endsWith('Takedown')) return fail(`the prompt read "${promptSeen.prompt}"`);
  if (promptSeen.d > 0.8 + 0.02) return fail(`the prompt showed ${promptSeen.d.toFixed(2)} m off (want within 0.8 m)`);
  if (!startEv || startEv.data.act !== 'takedown' || startEv.data.cost !== 0) return fail(`the press started ${startEv ? JSON.stringify(startEv.data) : 'nothing'}, not a free takedown`);
  if (!hitEv || hitEv.data.phase !== 'hit') return fail(`the takedown did not land: ${hitEv ? JSON.stringify(hitEv.data) : 'no hit event'}`);
  const downAt = done.t;
  if (rat('pacer').act !== 'down') return fail(`the pacer is ${rat('pacer').act} after the takedown`);
  // A frame of the slump (a fixed camera on the pacer's west end), then back to the follow camera.
  await S.waitSim(0.6);
  D.setCamera('takedown_pace');
  await S.waitSim(0.1);
  await S.shot('takedown_lab_down');
  D.region('cameraPlace', {});

  // ---- 2. Away out of its sight; a second grunt finds the body; the pacer stays down 30 s, stirs at 27 s, wakes dazed.
  const downSamples = { n: 0, notDown: 0 };
  const sampleDown = () => {
    const r = rat('pacer');
    if (!r) return;
    if (now() - downAt < 26.9) {
      downSamples.n++;
      if (r.act !== 'down') downSamples.notDown++;
    }
  };
  D.input('sneak', false);
  await goto([2.25, 0, -2.5], { each: () => (sampleDown(), false) });
  await goto([-4.0, 0, -2.6], { each: () => (sampleDown(), false), timeout: 40 });
  D.input('sneak', true);
  note(`Haru away at ${r2(player().pos)}, ${flat(player().pos, rat('pacer').pos).toFixed(2)} m from the body`);
  D.region('rivals', { op: 'spawn', rats: [{ id: 'finder', at: [4.7, 0, -1.2], yaw: -PI / 2, group: 'camp', route: { points: [[4.7, 0, -1.2], [3.6, 0, -1.2]], start: 0 } }] });
  const markF = now() - 1e-6;
  await S.until('the second grunt to find the body', () => (sampleDown(), evs(markF, /^rival:body$/).length > 0), 12);
  const body = evs(markF, /^rival:body$/)[0];
  const finderDetect = evs(markF, /^rival:detect$/).filter((e) => e.data.id === 'finder');
  metrics.body = { found: quote(body), detects: finderDetect.map(quote) };
  note(`body found: ${quote(body)}; finder ${finderDetect.map((e) => `${e.data.from}->${e.data.to} (${e.data.reason})`).join(', ')}`);
  if (body.data.id !== 'finder' || body.data.body !== 'pacer') return fail(`wrong body event ${JSON.stringify(body.data)}`);
  if (finderDetect.some((e) => e.data.to === 'alert')) return fail('the finder went alert at a body (want investigating, never alert)');
  if (!finderDetect.some((e) => e.data.to === 'investigating')) return fail('the finder did not go investigating at the body');
  // The wait for the stun: four times the clock.
  D.timeScale(4);
  try {
    await S.until('the stir tell', () => (sampleDown(), evs(downAt, /^takedown:stir$/).length > 0), 32);
  } finally {
    D.timeScale(1);
  }
  // A frame of the stir tell (the head up off the floor, a shiver), then the wake at the normal clock.
  D.setCamera('takedown_pace');
  await S.waitSim(0.5);
  await S.shot('takedown_lab_stir');
  D.region('cameraPlace', {});
  await S.until('the wake', () => (sampleDown(), evs(downAt, /^takedown:wake$/).length > 0), 4);
  const stir = evs(downAt, /^takedown:stir$/)[0];
  const waking = evs(downAt, /^mission:event$/).find((e) => e.data.type === 'grunt_waking');
  const wake = evs(downAt, /^takedown:wake$/)[0];
  const searchState = evs(downAt, /^rival:state$/).find((e) => e.data.id === 'pacer' && e.data.from === 'down');
  metrics.stun = { downFor: +(wake.t - downAt).toFixed(2), stirAt: +(stir.t - downAt).toFixed(2), grunt_waking: waking && quote(waking), wake: quote(wake), state: searchState && quote(searchState), samples: downSamples };
  note(`stun: down ${downSamples.n} samples (${downSamples.notDown} not down), stir ${(stir.t - downAt).toFixed(2)} s, wake ${(wake.t - downAt).toFixed(2)} s; ${searchState ? quote(searchState) : 'no state change'}`);
  if (downSamples.n < 100 || downSamples.notDown > 0) return fail(`the pacer was not down every sample of its stun (${downSamples.notDown} of ${downSamples.n})`);
  if (!waking) return fail('no grunt_waking event');
  if (Math.abs(stir.t - downAt - 27) > 0.15) return fail(`the stir tell came ${(stir.t - downAt).toFixed(2)} s in (want 27)`);
  if (Math.abs(wake.t - downAt - 30) > 0.15) return fail(`it woke ${(wake.t - downAt).toFixed(2)} s in (want 30)`);
  if (!searchState || searchState.data.to !== 'search') return fail(`it woke into ${searchState ? searchState.data.to : 'nothing'} (want search)`);
  // It wakes investigating (it knows something put it down there); the meter then runs down as it searches.
  const wokeMeter = evs(wake.t - 1e-6, /^rival:detect$/).find((e) => e.data.id === 'pacer');
  await S.waitSim(1.2);
  const woke = rat('pacer');
  note(`awake: ${wokeMeter ? quote(wokeMeter) : 'no meter change'}; 1.2 s on act ${woke.act}, state ${woke.state}, meter ${woke.meter}`);
  metrics.stun.awake = { meter: wokeMeter && quote(wokeMeter), act: woke.act, state: woke.state, value: woke.meter };
  if (!wokeMeter || wokeMeter.data.to !== 'investigating' || wokeMeter.data.act !== 'search') return fail(`it did not wake investigating into its search: ${wokeMeter ? JSON.stringify(wokeMeter.data) : 'no rival:detect'}`);
  if (woke.act !== 'search') return fail(`1.2 s after waking it is ${woke.act} (want the dazed search)`);
  D.setCamera('takedown_pace');
  await S.waitSim(0.1);
  await S.shot('takedown_lab_search');
  D.region('cameraPlace', {});
  await S.until('the dazed search to end', () => ['return', 'patrol'].includes(rat('pacer').act), 10);
  note(`search over: ${rat('pacer').act}`);
  if (evs(downAt, /^rival:detect$/).some((e) => e.data.to === 'alert')) return fail('a grunt went alert in the takedown run');

  // ---- 3. The prompt set: three devices, the frame cost.
  clear();
  D.region('camp', { op: 'remove' });
  const pads = (() => {
    const mk = (id, index) => ({ id, index, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) });
    return { xbox: mk('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 0), ds: mk('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 1) };
  })();
  const realPads = navigator.getGamepads.bind(navigator);
  navigator.getGamepads = () => [pads.xbox, pads.ds];
  try {
    D.respawn('s_takedown');
    await S.waitSim(0.5);
    const p0 = player().pos;
    D.region('rivals', { op: 'spawn', rats: [{ id: 'stand', at: [p0[0] + 0.55, p0[1], p0[2] + 0.06], yaw: PI / 2, group: 'camp', post: true }] });
    D.input('sneak', true);
    D.hud(true);
    D.region('cameraPlace', { feet: p0, yaw: PI / 2 + 0.5, pitch: 0.28 });
    await S.until('the Takedown prompt', () => player().focus === 'takedown:stand' && hud().prompt, 4);
    const press = async (pad, b) => {
      pad.buttons[b] = { pressed: true, value: 1 };
      await S.frames(4);
      pad.buttons[b] = { pressed: false, value: 0 };
      await S.frames(2);
    };
    const use = { keyboard: () => S.key('KeyL'), xbox: () => press(pads.xbox, 16), playstation: () => press(pads.ds, 16) };
    metrics.prompts = {};
    const perf = D.perf(1500);
    for (const dev of ['keyboard', 'xbox', 'playstation']) {
      await use[dev]();
      await S.until(`${dev} prompt`, () => hud().promptDevice === dev && hud().prompt, 4);
      const h = hud();
      metrics.prompts[dev] = { prompt: h.prompt, glyph: h.promptGlyph };
      note(`${dev}: prompt "${h.prompt}" glyph ${JSON.stringify(h.promptGlyph)}`);
      if (!h.prompt.endsWith(' Takedown')) return fail(`${dev}: the prompt reads "${h.prompt}"`);
      await S.waitSim(0.15);
      await S.shot(`takedown_prompt_${dev}`);
    }
    const fp = await perf;
    metrics.perf = fp && { avgFps: fp.avgFps, p95FrameMs: fp.p95FrameMs, cpuP95: fp.cpuMs && fp.cpuMs.p95, drawCalls: fp.drawCalls, triangles: fp.triangles };
    note(`perf: ${JSON.stringify(metrics.perf)}`);
    for (const [dev, v] of Object.entries(metrics.prompts)) if (!v.glyph || v.glyph.device !== dev) return fail(`${dev}: the prompt glyph is drawn for ${v.glyph ? v.glyph.device : 'nothing'}`);
    if (metrics.prompts.keyboard.prompt === metrics.prompts.xbox.prompt || metrics.prompts.xbox.prompt === metrics.prompts.playstation.prompt) return fail(`the prompt did not change per device: ${JSON.stringify(metrics.prompts)}`);
  } finally {
    navigator.getGamepads = realPads;
    clear();
    D.region('camp', { op: 'remove' });
  }
  // ---- 4. From the front: a plain bite, and a fight.
  clear();
  D.region('camp', { op: 'remove' });
  D.respawn('s_takedown');
  await S.waitSim(0.5);
  D.input('sneak', true);
  await S.waitSim(0.3);
  const me = player().pos;
  const yaw = player().yaw;
  const fpos = [me[0] + Math.sin(yaw) * 0.3, me[1], me[2] + Math.cos(yaw) * 0.3];
  D.region('rivals', { op: 'spawn', rats: [{ id: 'front', at: fpos, yaw: yaw + PI, group: 'camp', post: true }] });
  const mark3 = now() - 1e-6;
  const fr = rat('front');
  const frontPrompt = combat().prompt;
  await tap('attack');
  await S.until('the front grunt to fight', () => evs(mark3, /^fight:start$/).length > 0, 5);
  const fStart = evs(mark3, /^player:combat$/).find((e) => e.data.phase === 'start');
  const fHunt = evs(mark3, /^rival:state$/).find((e) => e.data.id === 'front' && e.data.to === 'hunt');
  const fFight = evs(mark3, /^fight:start$/)[0];
  metrics.front = { state: fr.state, prompt: frontPrompt, start: fStart && quote(fStart), hunt: fHunt && quote(fHunt), fight: quote(fFight), takedowns: evs(mark3, /^takedown:done$/).length };
  note(`front: ${fr.state} at the press, prompt ${frontPrompt}; ${[fStart, fHunt, fFight].filter(Boolean).map(quote).join(' | ')}`);
  if (frontPrompt !== null) return fail(`a Takedown prompt showed in front of the grunt (${frontPrompt})`);
  if (!fStart || fStart.data.act !== 'bite') return fail(`attack from the front started ${fStart ? fStart.data.act : 'nothing'} (want a plain bite)`);
  if (metrics.front.takedowns > 0) return fail('a takedown landed from the front');
  if (!fHunt) return fail('the front grunt did not start a fight');
  clear();
  D.region('camp', { op: 'remove' });

  return { ok: true, log, metrics };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
