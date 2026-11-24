// P4-056 (Anmol 2026-10-27): M18 and M05 can no longer be walked along the floor, and a fall off a swing or a ride costs
// only the checkpoint just before it. Page-side: the body of an async function; lockstep. window.__gateMode picks the part
// (set by the scenario before the script):
//   'm05'       M05 at cp_alley (the arcade's back landing): walk east off the landing along the flooded floor toward the
//               meter box and AC4. The gate sweeps the rat back (mission retry, reason swept, toast "Swept away") before any
//               objective is done; it is back on arcade_step. Position of the sweep quoted.
//   'm18_alley' M18 from the start (denki_vent): off the vent's ledge onto the floor, west toward the arcade's back door:
//               swept back to the start (no checkpoint yet). Then from cp_ac4 (AC4's top, before the swing): the line at
//               hook_ac_s, let go at once (gadget) into the water: back on cp_ac4. Then from cp_ac5 (AC5's top, after the
//               swing): the zip line, let go half way (gadget) into the water: back on cp_ac5. Each quoted.
//   'm18_roof'  M18 from cp_part1 (the walkway's east end, one part in): to the LED bead's hook spot, the line at
//               hook_roof_led, let go (gadget) over the arcade: the fall onto the arcade floor (about 5 m) restarts at cp_part1
//               (reason fell_off, toast "Fell").
// Rules (VERIFY.md autopilot): the rat is driven only through window.__nezumi.debug.input; mission starts at a checkpoint
// are the staging. Shots: gate_<mode>_*.
// P4-088: the swept stills (gate_m05_swept, gate_m18_floor) hold the caught flow at the end of its catch hold
// (`ui('retryHold', {phase: 'hold'})`, the catchlint guard): the flow is wall clock, and on a loaded page the still's own
// checks outlasted the hold, so it landed on the black SWEPT AWAY card (mean 0.032). Released right after the still.
const D = window.__nezumi.debug;
const S = window.__sim;
const MODE = window.__gateMode || 'm05';
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const M = () => D.mission('state');
const r3 = (n) => Math.round(n * 1000) / 1000;
const P3 = (p) => p.map(r3);
const camYaw = () => D.region('cameraYaw');
const gadget = () => D.region('gadget');
const anchor = (name) => D.region('anchorPos', { name });
const fail = (reason, extra) => ({ ok: false, reason, log, ...(extra ? { result: extra } : {}) });
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const ctx = () => `rat ${JSON.stringify(P3(pos()))} ${player().mode}, mission ${M().status} ${M().objective ? M().objective.id : '-'} cp ${M().checkpoint}`;
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol || (o.stopIf && o.stopIf())) return true;
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    move(x - p[0], z - p[2]);
    return false;
  }, o.timeout ?? 15);
  stop();
  D.input('sneak', false);
};
const press = async (action, sec = 0.1) => {
  D.input(action, true);
  await S.waitSim(sec);
  D.input(action, false);
  await S.frames(1);
};
const evSince = (t, type) => D.events().filter((e) => e.t >= t && e.type === 'mission:event' && e.data && e.data.type === type);
/**
 * P4-080: the warning before a sweep. The gate's foam rings and pull start the step the rat stands in its water (mission
 * event gate_warn); the sweep comes 0.3 s later. Waits for the warning (the input as it is), shoots the cue 0.12 s in (the
 * rings have faded in), and returns the warning's sim time.
 */
const warnShot = async (t0, label, shotName) => {
  await until(`${label}: the gate's warning`, () => evSince(t0, 'gate_warn').length > 0 || evSince(t0, 'm05_swept').length > 0 || evSince(t0, 'm18_swept').length > 0, 15);
  const w = evSince(t0, 'gate_warn')[0];
  if (!w) throw new Error(`${label}: swept with no warning first`);
  await S.waitSim(0.12);
  if (shotName) await S.shot(shotName);
  return w.t;
};
/** P4-080: the warning came first, and the sweep at least 0.25 s after it. */
const warnedBefore = (t0, label, sweptType) => {
  const w = evSince(t0, 'gate_warn')[0];
  const sw = evSince(t0, sweptType)[0];
  if (!w || !sw) return `${label}: warning ${!!w}, sweep ${!!sw}`;
  if (sw.t - w.t < 0.25) return `${label}: the sweep came ${(sw.t - w.t).toFixed(2)} s after the warning (want 0.25 s or more)`;
  note(`${label}: warning at ${w.t.toFixed(2)}, swept ${(sw.t - w.t).toFixed(2)} s later`);
  return null;
};
/**
 * Waits for the caught flow's restart after a fail: the retry event (its reason and toast), then control back on the
 * checkpoint. Returns where the rat stands and which checkpoint the run is at.
 */
const restartAfter = async (t0, label) => {
  await until(`${label}: the retry`, () => evSince(t0, 'retry').length > 0, 6);
  const retry = evSince(t0, 'retry')[0].data.data || {};
  await until(`${label}: back running`, () => M().status === 'running' && evSince(t0, 'restart').length > 0, 12);
  await until(`${label}: the rat on the ground`, () => player() && player().grounded && !player().knockedOut, 6);
  await S.waitSim(0.4);
  return { reason: retry.reason, toast: retry.text, checkpoint: M().checkpoint, at: P3(pos()), done: [...M().done] };
};
const result = { mode: MODE };
/** P4-088: the next caught flow stops before its fade (and the card) until `releaseCatch()`. */
const holdCatch = () => D.ui('retryHold', { phase: 'hold' });
const releaseCatch = () => D.ui('retryHold', { phase: null });
try {
  if (MODE === 'm05') {
    if (M().id !== 'M05' || M().checkpoint !== 'cp_alley') return fail(`not M05 at cp_alley: ${M().id} ${M().checkpoint}`);
    await until('the rat on the landing', () => player() && player().grounded, 8);
    const start = P3(pos());
    const t0 = S.clock().t;
    // East off the landing along the floor toward the meter box and AC4 (the gas pipe's side, but on the floor).
    let swept = null;
    holdCatch();
    move(1, (0.6 - pos()[2]) * 2);
    await until('off the landing', () => {
      if (evSince(t0, 'gate_warn').length > 0) return true;
      if (M().status === 'running') move(1, (0.6 - pos()[2]) * 2);
      return false;
    }, 15);
    await warnShot(t0, 'M05 floor', 'gate_m05_warn');
    await until('swept by the gate', () => {
      const s = evSince(t0, 'm05_swept')[0];
      if (s) {
        swept = s.data.data && s.data.data.at;
        stop();
        return true;
      }
      if (M().status === 'running') move(1, (0.6 - pos()[2]) * 2);
      return false;
    }, 15);
    await S.shot('gate_m05_swept');
    releaseCatch();
    const back = await restartAfter(t0, 'M05 floor');
    result.m05 = { start, sweptAt: swept && P3(swept), ...back };
    note(`M05: walked the floor from ${start}, swept at ${JSON.stringify(result.m05.sweptAt)}; ${JSON.stringify(back)}`);
    if (back.reason !== 'swept' || back.toast !== 'Swept away') return fail(`not the swept flow: ${JSON.stringify(back)}`, result);
    const wb = warnedBefore(t0, 'M05 floor', 'm05_swept');
    if (wb) return fail(wb, result);
    if (back.checkpoint !== 'cp_alley' || back.done.includes('m05_line')) return fail(`not back at cp_alley with the line still to do: ${JSON.stringify(back)}`, result);
    const a = anchor('arcade_step'); // P7-423: cp_alley lands on arcade_step (clear of the door leaf)
    if (Math.hypot(back.at[0] - a[0], back.at[2] - a[2]) > 0.3) return fail(`not on arcade_step: ${JSON.stringify(back.at)}`, result);
    await S.shot('gate_m05_back');
  } else if (MODE === 'm18_alley') {
    // 1. From the start: off the vent's ledge onto the floor, west toward the arcade's back door.
    if (M().id !== 'M18') return fail(`not M18: ${M().id}`);
    await until('the rat on the vent ledge', () => player() && player().grounded, 10);
    const start = P3(pos());
    let t0 = S.clock().t;
    let swept = null;
    holdCatch();
    const offVent = () => move(pos()[2] > 0.75 ? -0.4 : -1, pos()[2] > 0.75 ? -1 : (0.6 - pos()[2]) * 2);
    await until('off the vent into the water', () => {
      if (evSince(t0, 'gate_warn').length > 0) return true;
      if (M().status === 'running') offVent();
      return false;
    }, 15);
    await warnShot(t0, 'M18 floor', 'gate_m18_warn');
    await until('swept by the gate (start)', () => {
      const s = evSince(t0, 'm18_swept')[0];
      if (s) {
        swept = s.data.data && s.data.data.at;
        stop();
        return true;
      }
      if (M().status === 'running') move(pos()[2] > 0.75 ? -0.4 : -1, pos()[2] > 0.75 ? -1 : (0.6 - pos()[2]) * 2);
      return false;
    }, 15);
    await S.shot('gate_m18_floor');
    releaseCatch();
    let back = await restartAfter(t0, 'M18 floor');
    result.floor = { start, sweptAt: swept && P3(swept), ...back };
    note(`M18 floor: from ${start}, swept at ${JSON.stringify(result.floor.sweptAt)}; ${JSON.stringify(back)}`);
    if (back.reason !== 'swept' || back.done.length !== 0) return fail(`the floor walk was not swept back to the start: ${JSON.stringify(back)}`, result);
    let wb = warnedBefore(t0, 'M18 floor', 'm18_swept');
    if (wb) return fail(wb, result);
    const vent = anchor('denki_vent');
    if (Math.hypot(back.at[0] - vent[0], back.at[2] - vent[2]) > 0.3) return fail(`not back at denki_vent: ${JSON.stringify(back.at)}`, result);

    // 2. cp_ac4: the line at the course hook, let go at once into the water: back on AC4.
    await D.startMission('M18', { checkpoint: 1 });
    await until('M18 at cp_ac4', () => M().status === 'running' && M().checkpoint === 'cp_ac4' && player() && player().grounded, 20);
    await S.waitSim(0.5);
    const h = anchor('c_ac4_hook');
    await goto(h[0], h[2] + 0.08, { tol: 0.03, sneak: true });
    await goto(h[0], h[2], { tol: 0.02, sneak: true });
    await S.waitSim(0.4);
    const aim = gadget().aim;
    if (!aim || aim.id !== 'hook_ac_s') return fail(`no aim at hook_ac_s from cp_ac4: ${JSON.stringify(aim)} at ${JSON.stringify(P3(pos()))}`, result);
    t0 = S.clock().t;
    await press('gadget', 0.05);
    await until('on the line', () => player().mode === 'swing', 3);
    await S.waitSim(0.5);
    await press('gadget', 0.05);
    await warnShot(t0, 'M18 swing drop', 'gate_m18_ac4_warn');
    back = await restartAfter(t0, 'M18 swing drop');
    wb = warnedBefore(t0, 'M18 swing drop', 'm18_swept');
    if (wb) return fail(wb, result);
    swept = evSince(t0, 'm18_swept')[0];
    result.swing = { sweptAt: swept && P3(swept.data.data.at), ...back };
    note(`M18 swing drop: ${JSON.stringify(result.swing)}`);
    if (back.reason !== 'swept' || back.checkpoint !== 'cp_ac4') return fail(`a fall off the swing did not restart at cp_ac4: ${JSON.stringify(back)}`, result);
    if (Math.hypot(back.at[0] - h[0], back.at[2] - h[2]) > 0.25 || Math.abs(back.at[1] - h[1]) > 0.05) return fail(`not back on AC4 by the hook: ${JSON.stringify(back.at)}`, result);
    await S.shot('gate_m18_cp_ac4');

    // 3. cp_ac5: the zip line, let go half way into the water: back on AC5 under its high end.
    await D.startMission('M18', { checkpoint: 2 });
    await until('M18 at cp_ac5', () => M().status === 'running' && M().checkpoint === 'cp_ac5' && player() && player().grounded, 20);
    await S.waitSim(0.5);
    const z = anchor('c_zip_start');
    await goto(z[0], z[2], { tol: 0.03, sneak: true });
    await S.waitSim(0.4);
    const zaim = gadget().aim;
    if (!zaim || zaim.id !== 'laundry_zip') return fail(`no aim at the zip line from cp_ac5: ${JSON.stringify(zaim)}`, result);
    t0 = S.clock().t;
    await press('gadget', 0.05);
    await until('on the zip line', () => player().mode === 'zip', 3);
    await until('half way down', () => pos()[0] < 3.6, 6);
    await press('gadget', 0.05);
    await warnShot(t0, 'M18 zip drop', null);
    back = await restartAfter(t0, 'M18 zip drop');
    wb = warnedBefore(t0, 'M18 zip drop', 'm18_swept');
    if (wb) return fail(wb, result);
    swept = evSince(t0, 'm18_swept')[0];
    result.zip = { sweptAt: swept && P3(swept.data.data.at), ...back };
    note(`M18 zip drop: ${JSON.stringify(result.zip)}`);
    if (back.reason !== 'swept' || back.checkpoint !== 'cp_ac5') return fail(`a fall off the zip line did not restart at cp_ac5: ${JSON.stringify(back)}`, result);
    if (Math.hypot(back.at[0] - z[0], back.at[2] - z[2]) > 0.25 || Math.abs(back.at[1] - z[1]) > 0.05) return fail(`not back on AC5 under the zip line: ${JSON.stringify(back.at)}`, result);
    await S.shot('gate_m18_cp_ac5');
  } else if (MODE === 'm18_roof') {
    if (M().id !== 'M18' || M().checkpoint !== 'cp_part1') return fail(`not M18 at cp_part1: ${M().id} ${M().checkpoint}`);
    await until('the rat on the walkway', () => player() && player().grounded, 10);
    await S.waitSim(0.4);
    const lane = -2.6;
    await goto(36.15, lane, { tol: 0.06, sneak: true });
    await goto(36.15, -2.84, { tol: 0.04, sneak: true });
    await goto(36.15, -2.5, { tol: 0.03, sneak: true });
    await S.waitSim(0.4);
    const aim = gadget().aim;
    if (!aim || aim.id !== 'hook_roof_led') return fail(`no aim at hook_roof_led: ${JSON.stringify(aim)} at ${JSON.stringify(P3(pos()))}`, result);
    const t0 = S.clock().t;
    await press('gadget', 0.05);
    await until('on the line', () => player().mode === 'swing', 3);
    await S.waitSim(1.0);
    await S.shot('gate_m18_roof_line');
    await press('gadget', 0.05);
    const back = await restartAfter(t0, 'M18 roof drop');
    const off = evSince(t0, 'm18_fell_off')[0];
    result.roof = { fellAt: off && P3(off.data.data.at), height: off && off.data.data.height, ...back };
    note(`M18 roof drop: ${JSON.stringify(result.roof)}`);
    if (back.reason !== 'fell_off' || back.toast !== 'Fell' || back.checkpoint !== 'cp_part1') return fail(`a fall off the roof did not restart at cp_part1: ${JSON.stringify(back)}`, result);
    const e = anchor('roof_end');
    if (Math.hypot(back.at[0] - e[0], back.at[2] - e[2]) > 0.3 || Math.abs(back.at[1] - e[1]) > 0.05) return fail(`not back on the walkway's east end: ${JSON.stringify(back.at)}`, result);
    await S.shot('gate_m18_cp_part1');
  } else return fail(`unknown mode ${MODE}`);
  return { ok: true, log, result };
} catch (e) {
  return fail(String(e && e.message ? e.message : e), result);
} finally {
  releaseCatch();
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('jump', false);
  D.input('gadget', false);
}
