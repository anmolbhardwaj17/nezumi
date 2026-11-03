// P5-029 the boss camera (src/actors/player/bossCam.ts): Haru, Gonzo and the grunts share the frame through the whole fight.
// Page side: the body of an async function. The skilled boss bot (debug.gonzoBot, input only) fights phases 1, 2 and 3 in
// the storm drains arena (each started with region('gonzo', {op: 'brain', phase, placeHaru: true}), as gonzo_fight.js does).
// From the first step of a phase to its last, region('bossCam') is sampled every 0.25 s of sim (the live camera: every
// actor's NDC centre and box, its distance from Haru) with the HUD's panels (ui('hudOverlap')). FAILS when
//   - Haru is out of the safe box (centre inside 0.9 NDC, all of him in front of the lens) in any sample,
//   - any other actor within 6 m of Haru (Gonzo, each grunt) is in the safe box in under 98% of its samples in range,
//   - a HUD panel (the boss bar, the pips, the fight strip, the chips) covers Haru's or Gonzo's screen box in any sample,
//   - the valve Haru turns is out of the safe box in more than 2% of the samples of its turn, or the water line at a
//     swimming Haru is off screen in any,
//   - a charge that starts with Gonzo off screen is not framed before he reaches Haru (his run's end, or 0.6 m from Haru).
//   - P5-097: the light gem shows in a fight sample (it is off in a boss fight), or does not show "Hidden" in the dark arena
//     before the fight (still gonzo_cam_gem_nofight).
// Stills every 3 s of sim go on the contact sheets (sheet_gonzo_cam_p<n>).
// Negative control: NEZUMI_QUERY=gonzoCamFixed=1 holds a fixed arena camera (south of the centre, up on the wall) instead:
// the same check must fail, quoting the failing samples.
const D = window.__nezumi.debug;
const S = window.__sim;
const FIXED = new URLSearchParams(location.search).get('gonzoCamFixed') === '1';
const SAMPLE = 0.25;
const STILL = 3;
const RANGE = 6;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const r2 = (v) => (Array.isArray(v) ? v.map((x) => Math.round(x * 100) / 100) : Math.round(v * 100) / 100);
const player = () => D.state().player;

D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });

function botArena() {
  const a = D.region('arena');
  return { center: a.center, walk: a.walk, lane: a.lane, ramps: a.ramps, junk: a.junk, valveB: D.region('anchorPos', { name: 'valve_b' }) };
}

async function startAt(n) {
  D.region('gonzo', { op: 'remove' });
  D.region('rivals', { op: 'remove' });
  D.region('arena', { op: 'reset' });
  D.region('water', { level: 0 });
  D.region('waterZone', { remove: 'arena_current' });
  await S.freshStart('arena', 0.3);
  D.region('gonzo', { op: 'spawn', at: 'arena_low', fight: true });
  const r = D.region('gonzo', { op: 'brain', phase: n, placeHaru: true });
  if (!r || !r.brain) throw new Error(`the brain did not start: ${JSON.stringify(r)}`);
  await S.waitSim(0.2);
  return now();
}

/** Intersection (CSS px, more than 2 px each way) of two [x0, y0, x1, y1] boxes. */
const covers = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 2 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 2;

const samples = [];
const sheets = [];
const charges = [];

/** One sample: the probe, the HUD panels on Haru and Gonzo, Gonzo's move. */
function sample(n, t0) {
  const p = D.region('bossCam');
  if (!p) return null;
  const hud = D.ui('hudOverlap') || { items: [] };
  const hs = D.ui('state').hud || {};
  if (hs.boss) {
    gem.fight.n++;
    if (!hs.gemHidden) gem.fight.shown++;
  }
  const g = D.region('gonzo') || null;
  const pl = p.rig && p.rig.plan;
  const s = { t: r2(now() - t0), n, on: p.on, actors: [], hudOn: [], valve: p.valve, water: p.water, move: g ? `${g.act}:${g.phase}` : null, rig: pl ? `plan ${r2(pl.yaw)}/${pl.elev}/${pl.arm} loss ${pl.loss} turn ${JSON.stringify(p.rig.turn)} cam ${JSON.stringify(p.cam.pos)} rig ${JSON.stringify(p.rig.cam)} view ${JSON.stringify(p.rig.view)} arm ${p.rig.arm} lift ${p.rig.lift} wide ${p.rig.wide} sq ${p.rig.sq} fov ${p.cam.fov} haru ${JSON.stringify((p.actors[0] || {}).pos)} last ${JSON.stringify(p.rig.last)}` : 'no plan' };
  for (const a of p.actors) {
    s.actors.push({ id: a.id, kind: a.kind, dist: a.dist, ndc: a.ndc, safe: a.safe, front: a.front, whole: a.whole, px: a.px, pos: a.pos });
    // Haru: the HUD's own rule (P2-115: its drawn body box and every HUD element on it). Gonzo: his box from the probe.
    if (a.kind === 'haru') for (const o of hud.overlap || []) s.hudOn.push(`${typeof o === 'string' ? o : o.name || JSON.stringify(o)} on haru`);
    if (a.kind === 'gonzo') for (const it of hud.items || []) if (a.front && covers(a.px, it.rect)) s.hudOn.push(`${it.name} on ${a.id}`);
  }
  samples.push(s);
  // Charges: off screen at the telegraph's start, framed before he reaches Haru?
  const gz = s.actors.find((a) => a.kind === 'gonzo');
  const open = charges.length ? charges[charges.length - 1] : null;
  if (g && g.act === 'charge') {
    if (!open || open.done) charges.push({ n, at: s.t, offAtTell: gz ? !gz.safe : true, framedAt: gz && gz.safe ? s.t : null, done: false, reach: null });
    else if (open.framedAt === null && gz && gz.safe) open.framedAt = s.t;
    const c = charges[charges.length - 1];
    if (c.reach === null && gz && gz.dist <= 0.6) c.reach = s.t;
  } else if (open && !open.done) {
    open.done = true;
    if (open.reach === null) open.reach = s.t;
  }
  return s;
}

// P5-097: the light gem. Outside the fight (no brain) it shows, and at the darkest of a few arena spots it reads "Hidden"
// (well under the 0.25 step, clear of its hysteresis); in the fight (every sample below) it is off: stealth plays no part
// in a boss fight.
const gem = { before: null, spots: [], fight: { n: 0, shown: 0 } };
{
  D.region('gonzo', { op: 'remove' });
  D.region('rivals', { op: 'remove' });
  let best = null;
  for (const anchor of ['arena_gap', 'arena_tunnel', 'arena_low', 'arena']) {
    if (!D.region('anchorPos', { name: anchor })) continue;
    await S.freshStart(anchor, 0.3);
    await S.waitSim(1.2);
    const h = D.ui('state').hud || {};
    const row = { anchor, gemHidden: h.gemHidden, label: h.lightLabel, light: Number(h.light), boss: !!h.boss };
    gem.spots.push(row);
    if (!best || row.light < best.light) best = row;
  }
  if (best) await S.freshStart(best.anchor, 0.3);
  await S.waitSim(1.2);
  const h = D.ui('state').hud || {};
  gem.before = { anchor: best && best.anchor, gemHidden: h.gemHidden, label: h.lightLabel, light: h.light, boss: !!h.boss };
  note(`gem before the fight: ${JSON.stringify(gem)}`);
  await S.shot('gonzo_cam_gem_nofight');
  if (gem.before.gemHidden !== false) throw new Error(`outside the fight the light gem should show: ${JSON.stringify(gem)}`);
  if (Number(gem.before.light) < 0.22 && gem.before.label !== 'Hidden') throw new Error(`outside the fight, dark, the gem should read "Hidden": ${JSON.stringify(gem)}`);
}

const phases = [];
await D.gonzoBot({ phase: 1, arena: botArena(), timeout: 0 });
// Iteration only: NEZUMI_QUERY=gonzoCamPhases=2 (or 1,3) runs only those phases (the check needs all three).
const PHASES = (new URLSearchParams(location.search).get('gonzoCamPhases') || '1,2,3').split(',').map(Number);
for (const n of PHASES) {
  const t0 = await startAt(n);
  if (FIXED) {
    const c = D.region('arena').center;
    D.region('bossCam', { fixed: { pos: [c[0], 2.4, c[1] - 6.4], target: [c[0], 0, c[1] + 0.6] } });
  }
  const limit = n === 1 ? 100 : n === 2 ? 130 : 160;
  let done = null;
  const bot = D.gonzoBot({ phase: n, arena: botArena(), timeout: limit }).then((r) => {
    done = r;
  });
  let nextSample = now();
  let nextStill = now() + 1;
  let k = 0;
  const stills = [];
  const first = samples.length;
  while (!done) {
    if (now() >= nextSample - 1e-6) {
      sample(n, t0);
      nextSample += SAMPLE;
      if (nextSample < now()) nextSample = now() + SAMPLE;
    }
    if (now() >= nextStill && k < 60) {
      k++;
      nextStill += STILL;
      const name = `gonzo_cam_p${n}_${String(k).padStart(2, '0')}`;
      const s = samples[samples.length - 1];
      stills.push({ name, t: s ? s.t : r2(now() - t0), s });
      await S.shot(name);
    }
    await S.frames(1);
  }
  await bot;
  sample(n, t0);
  if (!done.ok) throw new Error(`phase ${n}: the bot did not clear it (${done.reason}) | ${done.log.slice(-10).join(' | ')}`);
  phases.push({ n, sim: r2(done.sim), samples: samples.length - first, from: samples[first] ? samples[first].t : null, to: samples[samples.length - 1].t });
  note(`phase ${n}: ${JSON.stringify(phases[phases.length - 1])}`);
  // The sheet: 6 stills a row (18 s), each tile's label the time and who is in the safe box.
  const rows = [];
  for (let i = 0; i < stills.length; i += 6) {
    const part = stills.slice(i, i + 6);
    rows.push({
      label: `phase ${n}  ${part[0].t.toFixed(0)}-${(part[part.length - 1].t + STILL).toFixed(0)} s`,
      sub: part.map((x) => (x.s ? `${x.t.toFixed(1)}: ${x.s.actors.filter((a) => a.kind === 'haru' || a.dist <= RANGE).map((a) => `${a.kind[0]}${a.safe ? '' : '!'}`).join('')}` : '')).join('  '),
      shots: part.map((x) => x.name),
    });
  }
  sheets.push({
    name: `sheet_gonzo_cam_p${n}`,
    title: `Boss camera, phase ${n}${FIXED ? ' (negative control: fixed arena camera)' : ''}`,
    subtitle: `a still every ${STILL} s of sim (the probe samples every ${SAMPLE} s); sub line: h Haru, g Gonzo, g grunts within ${RANGE} m, ! out of the safe box`,
    times: Array.from({ length: 6 }, (_, j) => `+${j * STILL} s`),
    tile: [320, 180],
    rows,
  });
  D.region('gonzo', { op: 'brain', on: false });
}
if (FIXED) D.region('bossCam', { fixed: false });

// ---- The checks over every sample.
const per = {};
let haruOut = [];
const hudHits = [];
const valveS = { n: 0, out: [] };
const waterS = { n: 0, out: [] };
for (const s of samples) {
  for (const a of s.actors) {
    if (a.kind === 'haru') {
      if (!a.safe || !a.front) haruOut.push(`p${s.n} ${s.t}s ndc ${JSON.stringify(a.ndc)} front ${a.front} ${s.rig}`);
      continue;
    }
    if (a.dist > RANGE) continue;
    const e = per[a.id] || (per[a.id] = { kind: a.kind, n: 0, ok: 0, miss: [] });
    e.n++;
    if (a.safe) e.ok++;
    else e.miss.push(`p${s.n} ${s.t}s ${a.dist}m ndc ${JSON.stringify(a.ndc)} at ${JSON.stringify(a.pos)} ${s.move} ${s.rig}`);
  }
  if (s.hudOn.length) hudHits.push(`p${s.n} ${s.t}s ${s.hudOn.join(', ')} haru ${JSON.stringify((s.actors[0] || {}).ndc)} box ${JSON.stringify((s.actors[0] || {}).px)} ${s.move} ${s.rig}`);
  if (s.valve) {
    valveS.n++;
    if (!s.valve.safe) valveS.out.push(`p${s.n} ${s.t}s ${JSON.stringify(s.valve.ndc)}`);
  }
  if (s.water && s.water.swim) {
    waterS.n++;
    if (!s.water.front || Math.abs(s.water.ndc[0]) > 1 || Math.abs(s.water.ndc[1]) > 1) waterS.out.push(`p${s.n} ${s.t}s ${JSON.stringify(s.water.ndc)}`);
  }
}
const rows = Object.entries(per).map(([id, e]) => ({ id, kind: e.kind, n: e.n, ok: e.ok, share: e.n ? Math.round((e.ok / e.n) * 10000) / 100 : 100, miss: e.miss.slice(0, 8) }));
const all = rows.reduce((a, r) => ({ n: a.n + r.n, ok: a.ok + r.ok }), { n: 0, ok: 0 });
const haruN = samples.length;
const offCharges = charges.filter((c) => c.offAtTell);
const lateCharges = offCharges.filter((c) => c.framedAt === null || (c.reach !== null && c.framedAt > c.reach));
const summary = {
  fixed: FIXED,
  samples: haruN,
  every: SAMPLE,
  phases,
  haru: { n: haruN, ok: haruN - haruOut.length, share: Math.round(((haruN - haruOut.length) / Math.max(1, haruN)) * 10000) / 100, out: haruOut.slice(0, 10) },
  actors: rows,
  others: { n: all.n, ok: all.ok, share: all.n ? Math.round((all.ok / all.n) * 10000) / 100 : 100 },
  hud: { hits: hudHits.length, first: hudHits.slice(0, 10) },
  valve: { n: valveS.n, out: valveS.out.length, first: valveS.out.slice(0, 6) },
  water: { n: waterS.n, out: waterS.out.length, first: waterS.out.slice(0, 6) },
  gem,
  charges: { n: charges.length, offAtTell: offCharges.length, late: lateCharges.length, list: charges.slice(0, 12).map((c) => `p${c.n} ${c.at}s off ${c.offAtTell} framed ${c.framedAt} reach ${c.reach}`) },
  sheets,
};
note(`summary ${JSON.stringify({ ...summary, sheets: undefined })}`);
const fails = [];
if (haruOut.length) fails.push(`Haru out of the safe box in ${haruOut.length} of ${haruN} samples: ${haruOut.slice(0, 6).join(' | ')}`);
for (const r of rows) if (r.share < 98) fails.push(`${r.id} in the safe box in ${r.share}% of ${r.n} samples within ${RANGE} m (want 98%): ${r.miss.slice(0, 6).join(' | ')}`);
if (hudHits.length) fails.push(`the HUD covers Haru or Gonzo in ${hudHits.length} samples: ${hudHits.slice(0, 6).join(' | ')}`);
if (valveS.n && valveS.out.length / valveS.n > 0.02) fails.push(`the valve out of the safe box in ${valveS.out.length} of ${valveS.n} turn samples: ${valveS.out.slice(0, 4).join(' | ')}`);
if (waterS.out.length) fails.push(`the water line off screen in ${waterS.out.length} of ${waterS.n} swim samples: ${waterS.out.slice(0, 4).join(' | ')}`);
if (gem.fight.shown > 0) fails.push(`the light gem shows in ${gem.fight.shown} of ${gem.fight.n} fight samples (P5-097: off in a boss fight)`);
if (lateCharges.length) fails.push(`${lateCharges.length} of ${offCharges.length} charges from off screen not framed before he reached Haru: ${lateCharges.slice(0, 4).map((c) => `p${c.n} ${c.at}s framed ${c.framedAt} reach ${c.reach}`).join(' | ')}`);
if (fails.length) throw new Error(`${FIXED ? 'NEGATIVE CONTROL (fixed arena camera): ' : ''}${fails.join(' || ')} || summary ${JSON.stringify({ samples: haruN, haru: summary.haru.share, actors: rows.map((r) => `${r.id} ${r.share}%/${r.n}`), others: summary.others, hud: hudHits.length, valve: summary.valve, water: summary.water, charges: summary.charges })}`);
return { ok: true, log, summary, metrics: { gemFightShown: gem.fight.shown, samples: haruN, haru: summary.haru.share, others: summary.others.share, hud: hudHits.length, valveOut: valveS.out.length, chargesLate: lateCharges.length } };
