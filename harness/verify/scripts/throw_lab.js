// Throwables (P4-007, GAME.md "Chapter 3 systems": Throwables). Page-side: the body of an async function. Rules (VERIFY.md
// autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move, throw); the script reads state, events,
// region('throw') (read only, its aim probe too), region('aiState') and region('catState'). Setups: the save's
// pouch through the debug save (ui('den', {save})), the rat and the follow camera placed with region('cameraPlace') (the aim is
// the screen centre: the script picks the camera pitch whose centre ray lands on the target), the guards with region('aiSpawn')
// and region('aiStage'), region('throw', {op: 'stage'}) to switch the ready item. Region stealth_lab_cat (a sleeping cat on a
// 0.3 m crate, no cook).
//   A  pepper pellet (from the save's pouch: the HUD chip shows it with 2 left and the throw button): the cook stands lit in lamp
//      A's pool facing the rat 3 m west of him; the marker sits at his feet; one press lobs it: a puff at his feet (throw:event
//      puff), he sneezes (ai:sneeze, the sneeze bark) and is blind 3 s (aiState blind 'peppered', sight rate 0) while the rat
//      walks into the light 0.9 m in front of him; then he sees it again (rate over 0). Quoted per 0.5 s. P4-039: while blind
//      his meter gains nothing from sight or the close senses (aiState pepperGain.seen 0); it may rise only by what he heard
//      (pepperGain.heard: hearing stays on).
//   B  firecracker (the pouch set to it): two guards stand 5 m from the spot with their backs to it; a press lobs it 2.8 m; it
//      lies lit (throw:event fuse) and bangs 2.5 s later (throw:event bang, the heard list): both walk over to look (ai:state
//      investigate reason bang, each within 1 m of the spot) and the sleeping cat wakes (cat:state woke).
//   C  the second pellet onto the cat's crate: the cat in the puff sneezes (ai:sneeze kind cat) and is blind 3 s (catLab
//      peppered, perceived false). A third press does nothing (throw:event empty, no lob).
// Shots: throw_marker (the follow camera: the marker at the cook's feet, the HUD chip), throw_marker_open (the firecracker's
// marker on open floor, the chip), throw_sneeze (from his side at the
// sneeze's snap), throw_puff (the follow camera: the puff, the bark),
// throw_fuse (the firecracker lying lit), throw_bang (the guards walking over), throw_cat_puff (the cat in the puff).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log, summary: log.slice(-12).join(' | ') });
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const ai = (id) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const th = () => D.region('throw');
const cat = () => {
  const c = D.region('catState');
  return Array.isArray(c) ? c[0] : undefined;
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const why = () => `rat ${JSON.stringify(pos().map(r2))}, throw ${JSON.stringify({ item: th().item, left: th().left, aim: th().aim })}`;
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: why });
/** Places the rat at `feet` facing `target` and finds the camera pitch whose screen centre lands the throw on `target`. */
const aimAt = async (feet, target) => {
  const yaw = Math.atan2(target[0] - feet[0], target[2] - feet[2]);
  const want = flat(feet, target);
  let lo = -0.05;
  let hi = 0.85;
  let best = null;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    D.region('cameraPlace', { feet, yaw, pitch: mid });
    const a = D.region('throw', { probe: true });
    if (!a) throw new Error(`no aim at pitch ${mid}`);
    const err = flat(a.land, target);
    if (!best || err < best.err) best = { pitch: mid, err, land: a.land, dist: a.dist };
    // Higher pitch looks further down: the throw lands nearer.
    if (a.dist > want) lo = mid;
    else hi = mid;
  }
  D.region('cameraPlace', { feet, yaw, pitch: best.pitch });
  await S.frames(2);
  note(`aim: pitch ${r3(best.pitch)} lands ${JSON.stringify(best.land.map(r2))} (${r2(best.dist)} m, ${r2(best.err)} m off the target ${JSON.stringify(target.map(r2))})`);
  return best;
};
const still = async (name, cam) => {
  const yaw0 = camYaw();
  D.setCamera(cam);
  await S.frames(2);
  await S.shot(name);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(1);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  // The aim is the follow camera's screen centre: no auto follow or wall hugging turning it while the script aims.
  D.ui('setting', { path: 'camera.follow', value: 'off' });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'stealth_lab_cat') return fail(`region is ${D.state().region}, not stealth_lab_cat`);
  const c0 = cat();
  if (!c0 || c0.state !== 'asleep') return fail(`the lab cat is not asleep: ${JSON.stringify(c0)}`);
  const catAt = c0.pos;
  // The save: the Thread-Line in the gadget slot, both throwables owned, the pellet in the pouch.
  D.ui('den', { save: { gadgets: { owned: ['thread_line', 'pepper_pellet', 'firecracker'], equipped: 'thread_line', pouch: 'pepper_pellet', upgrades: {} } } });
  D.region('throw', { op: 'refill' });
  await S.frames(2);
  let t0 = th();
  note(`ready: ${t0.item} ${t0.left}/${t0.max} (pouch ${t0.pouch}, lent ${t0.lent})`);
  if (t0.item !== 'pepper_pellet' || t0.left !== 2 || t0.max !== 2) return fail(`the pouch should ready 2 pepper pellets: ${JSON.stringify(t0)}`);
  const sv = D.mission('save');
  if (sv.gadgets.equipped !== 'thread_line' || sv.gadgets.pouch !== 'pepper_pellet') return fail(`save gadgets ${JSON.stringify(sv.gadgets)}`);

  // ---- A: the pellet at the cook 3 m away.
  const G = [0.8, 0, 1.6];
  const R = [-2.2, 0, 1.6];
  if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'cook_b' } })) return fail('the cook did not spawn');
  D.region('aiStage', { id: 'cook', at: G, yaw: -Math.PI / 2 });
  D.region('aiCones', { on: false });
  const aimA = await aimAt(R, G);
  if (aimA.err > 0.3) return fail(`A: no camera pitch lands the pellet at the cook's feet (best ${r2(aimA.err)} m off)`);
  await S.waitSim(0.3);
  const hudA = D.ui('state').hud;
  note(`HUD throw chip: ${JSON.stringify(hudA.throwChip)}`);
  if (!hudA.throwChip || hudA.throwChip.id !== 'pepper_pellet' || hudA.throwChip.left !== 2 || !hudA.throwChip.glyph) return fail(`A: HUD throw chip ${JSON.stringify(hudA.throwChip)}`);
  const tA = th();
  if (!tA.marker || !tA.aim || flat(tA.aim.land, G) > 0.35) return fail(`A: the marker is not at the cook's feet: ${JSON.stringify(tA.aim)}`);
  const cookBefore = ai('cook');
  note(`A: cook at ${r2(flat(R, G))} m, state ${cookBefore.state}, sight rate ${cookBefore.rate} (${cookBefore.blind}), meter ${cookBefore.meter}`);
  await S.shot('throw_marker');
  const eA = mark();
  await S.press('throw');
  const toss = await until('the pellet tossed', () => since(eA, 'throw:event').find((e) => e.data.phase === 'toss'), 2);
  note(`A: toss ${JSON.stringify(toss.data)}`);
  const puffA = await until('the puff', () => since(eA, 'throw:event').find((e) => e.data.phase === 'puff'), 3);
  const sneezeA = await until('the cook sneezes', () => since(eA, 'ai:sneeze').find((e) => e.data.id === 'cook'), 1);
  note(`A: puff at ${JSON.stringify(puffA.data.at.map(r2))} (${r2(flat(puffA.data.at, G))} m from his feet), @${r2(sneezeA.t)} ai:sneeze ${JSON.stringify(sneezeA.data)}`);
  if (th().left !== 1) return fail(`A: one pellet should be left, got ${th().left}`);
  // The sneeze's snap (0.42 s in), from his side: the puff round him, his head down.
  await until('the sneeze snap', () => S.clock().t >= sneezeA.t + 0.46, 1);
  note(`A: the puff drawn: ${JSON.stringify(th().puffs.map((p) => p.drawn))}`);
  await still('throw_sneeze', { pos: [G[0] + 0.5, 1.35, G[2] - 2.1], target: [G[0], 0.95, G[2]] });
  await S.shot('throw_puff');
  // Walk into the light in front of him while he is blind.
  const tBlind = sneezeA.t;
  const quotes = [];
  let maxBlindRate = 0;
  let nextQuote = 0;
  // P4-039: while peppered he gains nothing from sight or the close senses; hearing stays on (PEPPER_SENSES). Every rise of
  // his meter over the spell must be covered by what he heard (pepperGain.heard), and pepperGain.seen stays 0.
  const meterAtSneeze = ai('cook').meter;
  const heardAtStart = ai('cook').pepperGain?.heard ?? 0;
  let worstUnheard = 0;
  const goal = [G[0] - 0.9, 0, G[2]];
  for (;;) {
    const c = ai('cook');
    const dt = S.clock().t - tBlind;
    if (c.peppered > 0) {
      maxBlindRate = Math.max(maxBlindRate, c.rate);
      worstUnheard = Math.max(worstUnheard, c.meter - meterAtSneeze - ((c.pepperGain?.heard ?? 0) - heardAtStart));
    }
    if (dt >= nextQuote) {
      quotes.push(`+${dt.toFixed(1)}s ${c.blind} rate ${c.rate} peppered ${c.peppered} meter ${c.meter} (heard ${c.pepperGain?.heard}, seen ${c.pepperGain?.seen}) rat ${r2(flat(pos(), G))} m`);
      nextQuote += 0.5;
    }
    if (c.peppered <= 0) break;
    if (dt > 4) throw new Error('the cook is still blind 4 s after the sneeze');
    const p = pos();
    if (flat(p, goal) > 0.08) move(goal[0] - p[0], goal[2] - p[2]);
    else stop();
    await S.frames(1);
  }
  stop();
  const blindFor = S.clock().t - tBlind;
  note(`A: blind ${r2(blindFor)} s; ${quotes.join('; ')}`);
  if (maxBlindRate > 0) return fail(`A: the cook saw the rat while blind (rate ${maxBlindRate})`);
  const gainA = ai('cook').pepperGain;
  note(`A: blind spell meter gain ${JSON.stringify(gainA)} (from ${meterAtSneeze}), worst rise not covered by hearing ${r3(worstUnheard)}`);
  if (!gainA || gainA.seen > 0) return fail(`A: the cook's meter rose from sight or the close senses while blind: ${JSON.stringify(gainA)}`);
  if (worstUnheard > 0.002) return fail(`A: the cook's meter rose ${r3(worstUnheard)} more than he heard while blind`);
  if (Math.abs(blindFor - 3) > 0.15) return fail(`A: blind for ${r2(blindFor)} s, not 3`);
  if (flat(pos(), G) > 1.3) return fail(`A: the rat did not get into the light in front of him (${r2(flat(pos(), G))} m)`);
  const seen = await until('the cook sees the rat again', () => {
    const c = ai('cook');
    return c.rate > 0 ? c : null;
  }, 1);
  note(`A: after: ${seen.blind} rate ${seen.rate} meter ${seen.meter} (${r2(S.clock().t - tBlind)} s after the sneeze)`);
  D.region('aiRemove', { id: 'cook' });
  await S.waitSim(0.2);

  // ---- B: the firecracker 5 m from two guards; the sleeping cat wakes.
  D.ui('den', { save: { gadgets: { pouch: 'firecracker' } } });
  await S.frames(2);
  const tB0 = th();
  note(`B: ready ${tB0.item} ${tB0.left}/${tB0.max}`);
  if (tB0.item !== 'firecracker' || tB0.left !== 1) return fail(`B: the pouch should ready 1 firecracker: ${JSON.stringify(tB0)}`);
  const L = [0.1, 0, -1.4];
  const RB = [-2.3, 0, -0.5];
  const G1 = [-2.7, 0, 2.7];
  const G2 = [2.7, 0, 2.7];
  for (const [id, at, arch] of [['cook', G1, 'night_cook'], ['officer', G2, 'officer']]) {
    if (!D.region('aiSpawn', { spec: { id, archetype: arch, at: 'cook_b' } })) return fail(`B: ${id} did not spawn`);
    D.region('aiStage', { id, at, yaw: 0 });
  }
  const aimB = await aimAt(RB, L);
  if (aimB.err > 0.3) return fail(`B: no camera pitch lands the firecracker on the spot (best ${r2(aimB.err)} m off)`);
  const landB = aimB.land;
  note(`B: the spot is ${r2(flat(landB, G1))} m from the cook, ${r2(flat(landB, G2))} m from the officer, ${r2(flat(landB, catAt))} m from the sleeping cat`);
  await S.waitSim(0.3);
  if (!th().marker) return fail('B: no marker for the firecracker');
  await S.shot('throw_marker_open');
  const eB = mark();
  await S.press('throw');
  const fuse = await until('the firecracker lands lit', () => since(eB, 'throw:event').find((e) => e.data.phase === 'fuse'), 3);
  await S.waitSim(0.6);
  await still('throw_fuse', { pos: [fuse.data.at[0] - 0.26, fuse.data.at[1] + 0.09, fuse.data.at[2] - 0.2], target: [fuse.data.at[0], fuse.data.at[1] + 0.012, fuse.data.at[2]] });
  const bang = await until('the bang', () => since(eB, 'throw:event').find((e) => e.data.phase === 'bang'), 4);
  const fuseSec = bang.t - fuse.t;
  note(`B: fuse @${r2(fuse.t)} at ${JSON.stringify(fuse.data.at.map(r2))}, bang @${r2(bang.t)} (${r2(fuseSec)} s), heard ${JSON.stringify(bang.data.heard)}`);
  if (Math.abs(fuseSec - 2.5) > 0.1) return fail(`B: the fuse burnt ${r2(fuseSec)} s, not 2.5`);
  const heard = new Map(bang.data.heard.map((h) => [h.id, h]));
  for (const id of ['cook', 'officer']) if (heard.get(id)?.did !== 'look') return fail(`B: ${id} did not go to look (${JSON.stringify(heard.get(id))})`);
  if (heard.get(c0.id)?.did !== 'wake') return fail(`B: the cat did not wake (${JSON.stringify(heard.get(c0.id))})`);
  const states = since(eB, 'ai:state').filter((e) => e.data.reason === 'bang');
  const woke = since(eB, 'cat:state').find((e) => e.data.to === 'awake' && e.data.reason === 'woke');
  note(`B: ${states.map((e) => `@${r2(e.t)} ai:state ${e.data.id} ${e.data.from}>${e.data.to} ${e.data.reason}`).join(', ')}; ${woke ? `@${r2(woke.t)} cat:state ${woke.data.from}>${woke.data.to} ${woke.data.reason}` : 'no cat wake'}`);
  if (states.length < 2 || !woke) return fail('B: the bang events are missing');
  const banged = bang.data.at;
  await S.waitSim(1.2);
  await still('throw_bang', { pos: [-0.9, 1.5, -2.7], target: [0.1, 0.4, 0.6] });
  const arrived = await until('both guards at the spot', () => {
    const a = ai('cook');
    const b = ai('officer');
    return a && b && flat(a.pos, banged) < 1.0 && flat(b.pos, banged) < 1.0 ? [a, b] : null;
  }, 12);
  note(`B: at the spot: cook ${r2(flat(arrived[0].pos, banged))} m (${arrived[0].state}), officer ${r2(flat(arrived[1].pos, banged))} m (${arrived[1].state}); cat ${JSON.stringify({ state: cat().state, attend: cat().attend })}`);
  D.region('aiRemove', { id: 'cook' });
  D.region('aiRemove', { id: 'officer' });
  await S.waitSim(0.2);

  // ---- C: the second pellet onto the cat's crate; a third press does nothing.
  D.ui('den', { save: { gadgets: { pouch: 'pepper_pellet' } } });
  await S.frames(2);
  const tC0 = th();
  if (tC0.item !== 'pepper_pellet' || tC0.left !== 1) return fail(`C: one pellet should be left: ${JSON.stringify(tC0)}`);
  const RC = [catAt[0] - 2.3, 0, catAt[2] + 0.1];
  const aimC = await aimAt(RC, catAt);
  note(`C: the aim lands ${r2(aimC.err)} m from the cat`);
  if (aimC.err > 0.45) return fail(`C: no pitch lands the pellet by the cat (best ${r2(aimC.err)} m off)`);
  const eC = mark();
  await S.press('throw');
  const sneezeC = await until('the cat sneezes', () => since(eC, 'ai:sneeze').find((e) => e.data.kind === 'cat'), 3);
  const puffC = since(eC, 'throw:event').find((e) => e.data.phase === 'puff');
  await S.waitSim(0.3);
  const cc = cat();
  note(`C: puff at ${JSON.stringify(puffC.data.at.map(r2))} (${r2(flat(puffC.data.at, catAt))} m from the cat), @${r2(sneezeC.t)} ai:sneeze ${JSON.stringify(sneezeC.data)}; cat ${cc.state} peppered ${cc.peppered} perceived ${cc.perceived}`);
  if (!(cc.peppered > 2.4) || cc.perceived) return fail(`C: the cat is not blind: ${JSON.stringify(cc)}`);
  await still('throw_cat_puff', { pos: [catAt[0] - 0.95, catAt[1] + 0.4, catAt[2] - 0.45], target: [catAt[0], catAt[1] + 0.12, catAt[2]] });
  if (th().left !== 0) return fail(`C: no pellet should be left, got ${th().left}`);
  const e3 = mark();
  await S.press('throw');
  await S.waitSim(0.3);
  const empty = since(e3, 'throw:event');
  note(`C: third press: ${JSON.stringify(empty.map((e) => e.data.phase))}, flights ${th().flights.length}`);
  if (!empty.some((e) => e.data.phase === 'empty') || empty.some((e) => e.data.phase === 'toss') || th().flights.length > 0) return fail('C: a third pellet was thrown');
  const hudC = D.ui('state').hud;
  if (!hudC.throwChip || hudC.throwChip.left !== 0) return fail(`C: the HUD chip should say 0 left: ${JSON.stringify(hudC.throwChip)}`);
  return { ok: true, log, summary: { blindFor: r2(blindFor), fuse: r2(fuseSec), heard: bang.data.heard, catPeppered: cc.peppered } };
} catch (e) {
  return { ok: false, reason: String((e && e.message) || e), log, summary: log.slice(-12).join(' | ') };
} finally {
  D.ui('setting', { path: 'camera.follow', value: 'strong' });
}
