// P4-032 M28 "Flood Night", beat 3: the drain's current. Page-side: the body of an async function; the scenario runs in
// lockstep. Rules (VERIFY.md autopilot): the rat moves only through window.__nezumi.debug.input (move, sprint); the staging is
// the debug start at a checkpoint, the third pup's objective forced done and a respawn in the drain basin's water.
//   M28 from cp_pups; m28_pup3 forced done, so the drain objective starts (the kitten's cry through the grate). Young Tetsu
//   respawned swimming in the basin north of the drain's mouth (den drain_exit), then swims at a sprint straight at the mouth
//   (the culvert to the back alley, z 2.0) for 6 s of sim, steered every frame: the current pours in faster than the swim and
//   holds him off. Quoted: where he started, the farthest south he got, where he ended, the region; the mission event
//   drain_current, then the dogcatcher's van (van_arrives) and the last pup's objective.
//   Flashback check (P4-010): the save holds Haru's loadout (sunglasses and a chain worn, the Thread-Line and pellets); all run
//   long the player is young Tetsu with a locked, empty loadout (sampled every frame of the swim). Staging after the van: the
//   last pup and the clock forced done, the flood scene skipped; the results' Back to den (confirm, input) loads the den hub,
//   where the player is Haru again with the save's loadout (quoted), and the save has M28 done with its 40 cheese.
// FAILS when he reaches the mouth (z over 1.9) or another region, the current never throws him back (drain_current), the
// van and beat 4 do not follow, he is not young Tetsu with nothing worn during the run, or Haru's loadout is not back after.
// Shots m28_current_swim (in the current, the foam), m28_current_van, m28_current_haru (the den hub after).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r3 = (n) => Math.round(n * 1000) / 1000;
const MOUTH = [1.55, 2.0];
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const why = () => `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(player() && pos().map(r3))} ${player() && player().mode} region ${D.state().region}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mevents = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type);
const SAVE = { owned: ['sunglasses', 'chain'], equipped: { eyes: 'sunglasses', neck: 'chain' }, gadgets: { owned: ['thread_line', 'pepper_pellet'], equipped: 'thread_line', pouch: 'pepper_pellet' } };
const variants = new Set();
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.mission('resetSave');
  D.ui('den', { save: SAVE });
  await D.startMission('M28', { checkpoint: 1 });
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  const lo0 = D.region('playerLoadout');
  summary.during = { variant: player().variant, loadout: lo0, look: D.region('flashbackLook') };
  note(`during the run: player ${player().variant}, loadout ${JSON.stringify(lo0)}`);
  if (player().variant !== 'young_tetsu' || !lo0.locked || lo0.gadget !== null) return fail(`not young Tetsu with a locked loadout: ${player().variant} ${JSON.stringify(lo0)}`);
  const t0 = D.events().at(-1)?.t ?? 0;
  D.mission('complete', { id: 'm28_pup3' });
  await until('the drain objective', () => M().objective && M().objective.id === 'm28_drain', 5);
  await until('the kitten crying', () => mevents(t0, 'kitten_cry').length > 0, 8);
  D.respawn('drain_exit');
  await S.frames(20);
  await until('swimming in the basin', () => player().mode === 'swim', 3);
  const start = [...pos()];
  const zone = (D.region('water').zones || []).find((z) => z.id === 'm28_drain_current');
  summary.start = start.map(r3);
  summary.current = zone ? { strength: zone.strength, dir: zone.dir, box: zone.shape } : null;
  note(`start ${JSON.stringify(summary.start)}, current ${JSON.stringify(summary.current)}`);
  if (!zone || !(zone.strength > 0.8)) return fail(`no drain current faster than the sprint swim (0.8 m/s): ${JSON.stringify(zone)}`);
  // Sprint swim straight at the mouth, steered every frame.
  const tSwim = S.clock().t;
  let maxZ = start[2];
  let shot = false;
  D.input('sprint', true);
  while (S.clock().t - tSwim < 6) {
    const p = pos();
    variants.add(player().variant);
    maxZ = Math.max(maxZ, p[2]);
    move(MOUTH[0] - p[0], MOUTH[1] - p[2]);
    if (!shot && S.clock().t - tSwim > 2.2) {
      shot = true;
      await S.shot('m28_current_swim');
    }
    if (D.state().region !== 'den') break;
    await S.frames(1);
  }
  D.input('sprint', false);
  D.input('move', [0, 0]);
  const end = [...pos()];
  summary.maxZ = r3(maxZ);
  summary.end = end.map(r3);
  summary.region = D.state().region;
  summary.swimMode = player().mode;
  note(`swam 6 s at the mouth: farthest z ${r3(maxZ)}, end ${JSON.stringify(summary.end)}, region ${summary.region}`);
  if (summary.region !== 'den') return fail(`the swim reached ${summary.region}`);
  if (maxZ > 1.9) return fail(`he got to z ${maxZ}, into the drain's mouth (z ${MOUTH[1]})`);
  await until('the current throws him back', () => mevents(t0, 'drain_current').length > 0, 4);
  summary.thrownBack = r3(mevents(t0, 'drain_current')[0].t);
  await until('the van', () => mevents(t0, 'van_arrives').length > 0, 8);
  await until('the last pup', () => M().objective && M().objective.id === 'm28_last', 8);
  summary.lastPup = M().target && M().target.map(r3);
  note(`van at ${r3(mevents(t0, 'van_arrives')[0].t)}, the last pup's marker ${JSON.stringify(summary.lastPup)}`);
  await S.shot('m28_current_van');
  variants.add(player().variant);
  summary.variantsDuringRun = [...variants];
  if (variants.size !== 1 || !variants.has('young_tetsu')) return fail(`the player was not young Tetsu all run: ${[...variants].join(',')}`);
  // Staging: the last pup and the clock done, the flood scene skipped (P4-033: m28_end is the cutscene M28_flood), then the
  // results' Back to den (input).
  D.mission('complete', { id: 'm28_last' });
  D.mission('complete', { id: 'm28_flood' });
  await until('the flood scene objective', () => M().objective && M().objective.id === 'm28_end', 4);
  await until('the flood scene skipped and the mission complete', () => {
    if (M().status !== 'complete') {
      const c = D.ui('state').cutscene;
      if (c && c.playing) D.ui('cutscene', { skip: true });
      else D.mission('skipDialogue');
    }
    return M().status === 'complete';
  }, 30, { wallMs: 60000 });
  await until('the results', () => D.ui('state').screen === 'results', 10, { paused: true, wallMs: 10000 });
  const save = D.mission('save');
  summary.save = { m28: save.missions && save.missions.M28, cheese: save.cheese };
  await S.uiIdle('the results to settle');
  // P4-074: since M30 is built the results focus Next (M30), so Back to den is picked by its row (as core_next does).
  for (let i = 0; i < 6 && D.ui('state').results.focus !== 'den'; i++) await S.key('ArrowDown');
  if (D.ui('state').results.focus !== 'den') return fail(`could not focus Back to den: ${D.ui('state').results.focus}`);
  D.input('ui_confirm', true);
  await S.frames(3);
  D.input('ui_confirm', false);
  await until('the den hub with Haru', () => D.state().region === 'den' && player() && player().variant === 'haru' && !D.ui('state').loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.waitSim(0.8);
  const lo1 = D.region('playerLoadout');
  summary.after = { variant: player().variant, loadout: lo1, era: D.region('flashbackLook') && D.region('flashbackLook').era };
  note(`after: player ${player().variant}, loadout ${JSON.stringify(lo1)}, save ${JSON.stringify(summary.save)}`);
  const worn = JSON.stringify(lo1.worn);
  if (lo1.locked || lo1.gadget !== 'thread_line' || !/sunglasses/.test(worn) || !/chain/.test(worn)) return fail(`Haru's loadout is not back after the flashback: ${worn}`);
  if (!summary.save.m28 || summary.save.m28.completed !== true) return fail(`the save has no M28 completion: ${JSON.stringify(summary.save)}`);
  await S.shot('m28_current_haru');
  return { ok: true, log, summary };
} catch (e) {
  return fail(String((e && e.message) || e));
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('ui_confirm', false);
}
