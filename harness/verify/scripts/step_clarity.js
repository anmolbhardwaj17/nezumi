// P4-057 clear steps (Anmol 2026-10-27: "where does a step start and end, what position do I need, was a checkpoint saved?").
// Page-side script (lockstep). For three missions started at a checkpoint whose next step has a place:
//   A  the tracker shows the step number on its badge, the marker shows the distance, and the ground ring lies on the floor
//      at the step's spot (hud.goal, hud.goalRingWorld). Shot <M>_step.
//   B  the step done (debug complete, a UI check, not a mission proof): the tracker holds the finished step with a tick
//      (tracker.done, kicker "Done") and, when it saves a checkpoint, the save mark (P4-083): "Checkpoint" and "n of total"
//      in the bottom right corner on the HUD margin, clear of the tracker, the prompt, the subtitles and the rat, and no box
//      in the upper middle. Shot <M>_done (M02 and M04: <M>_checkpoint, the save mark with the next step after it).
//   C  a staged fail: the caught flow's card on the black names the checkpoint and the step it restarts at (held at the end of
//      the fade, `ui('retryHold')`), then the toast after it says where the run went back to. Shots <M>_retry_card, <M>_retry_toast.
// Waits are sim time or a game condition (window.__sim); the done tick and the toasts are wall clock, so the toast is held for
// the still (`ui('toastHold')`) and the done tick is read on the frames right after the completion.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const until = async (label, fn, simSec = 8, o = {}) => {
  try {
    await S.until(label, fn, simSec, o);
    return true;
  } catch (e) {
    log.push(String(e && e.message ? e.message : e));
    return false;
  }
};
const wall = { paused: true, wallMs: 10000 };
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const grounded = () => D.state().player && D.state().player.grounded;
// P2B-116 (catchlint): every still after the staged catch either waits for the black to clear (`clearShot`) or is the card
// on the black taken while the flow is held at the end of its fade (`heldShot` checks the hold).
const clearShot = async (name) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, wall);
  return S.shot(name);
};
const heldShot = async (name) => {
  const r = ui().retry;
  if (r.phase !== 'fade' || r.holdAt !== 'fade') throw new Error(`${name}: the caught flow is not held at the end of its fade (${JSON.stringify(r)})`);
  return S.shot(name);
};

// Missions: start checkpoint (1 based) and the step completed in B (it saves the next checkpoint where it has one). P4-083:
// M02 and M04 then complete one more step that saves a checkpoint (`saveStep`), for the save mark's shot <M>_checkpoint.
const CASES = [
  { id: 'M02', checkpoint: 1, region: 'ramen_kitchen', complete: 'm02_scraps', saves: 'cp_scraps', saveShot: true },
  { id: 'M04', checkpoint: 2, region: 'shotengai', complete: 'm04_row', saves: null, saveStep: 'm04_drop' },
  { id: 'M22', checkpoint: 1, region: 'rooftops', complete: 'm22_ring', saves: 'cp_nest' },
];
const rectOf = (e) => {
  if (!e || e.hidden || e.closest('[hidden]') || getComputedStyle(e).display === 'none') return null;
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } : null;
};
const touch = (a, b) => !!a && !!b && a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
/** P4-083: the save mark up, bottom right on the margin, off the tracker, prompt, subtitles and rat; no top middle box. */
const saveMarkCheck = (label) => {
  const h = ui().hud;
  const sv = h.save;
  if (!sv || sv.text !== 'Checkpoint' || !/^\d+ of \d+$/.test(String(sv.sub))) return `${label}: no save mark with its number (${JSON.stringify(sv)})`;
  if (h.toast) return `${label}: a toast box is up with the save (${JSON.stringify(h.toast)})`;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const b = { x0: sv.box[0], y0: sv.box[1], x1: sv.box[2], y1: sv.box[3] };
  if (!sv.lifted && (Math.abs(vw - b.x1 - 18) > 1 || Math.abs(vh - b.y1 - 18) > 1)) return `${label}: the save mark is not on the bottom right margin (${JSON.stringify(sv.box)} in ${vw}x${vh})`;
  if (b.x0 < vw / 2) return `${label}: the save mark is not in the right half (${JSON.stringify(sv.box)})`;
  const rat = h.ratBox ? { x0: h.ratBox[0], y0: h.ratBox[1], x1: h.ratBox[2], y1: h.ratBox[3] } : null;
  for (const [what, r] of [['tracker', rectOf(document.querySelector('.hud-tracker'))], ['prompt', rectOf(document.querySelector('.hud-prompt'))], ['subtitles', rectOf(document.querySelector('.subtitle-box'))], ['rat', rat]]) {
    if (touch(b, r)) return `${label}: the save mark overlaps the ${what} (${JSON.stringify(sv.box)} vs ${JSON.stringify(r)})`;
  }
  log.push(`${label}: save mark ${JSON.stringify(sv)} in ${vw}x${vh}, rat ${JSON.stringify(h.ratBox)}`);
  return null;
};

try {
  for (const c of CASES) {
    D.ui('toastHold', { on: false });
    await D.startMission(c.id, { checkpoint: c.checkpoint });
    if (!(await until(`${c.id} in ${c.region}, grounded`, () => D.state().region === c.region && grounded(), 20))) return fail(`${c.id}: not in ${c.region}`);
    await S.waitSim(1.2);
    // A: step number, marker with distance, ground ring at the spot.
    let s = ui();
    const t = s.hud.tracker;
    log.push(`${c.id} A: tracker ${JSON.stringify(t)} goal ${JSON.stringify(s.hud.goal)} ring ${JSON.stringify(s.hud.goalRingWorld)} marker ${s.hud.marker} at ${s.hud.markerAt}`);
    if (!t || !(t.step > 0) || !String(t.kicker).includes(`Step ${t.step} of`)) return fail(`${c.id}: no step number on the tracker (${JSON.stringify(t)})`);
    if (!s.hud.goal) return fail(`${c.id}: no goal for the step (${JSON.stringify(s.hud.goal)})`);
    if (!s.hud.goalRingWorld || !s.hud.goalRingWorld.visible) return fail(`${c.id}: the ground ring is not drawn (${JSON.stringify(s.hud.goalRingWorld)})`);
    if (!s.hud.marker) return fail(`${c.id}: no marker`);
    await clearShot(`${c.id}_step`);
    // A close look at the ring: the rat put 1.3 m short of a floor level spot on its own line to it, facing it (a UI still, not
    // a route).
    const g = s.hud.goal;
    if (g.pos[1] < 0.3) {
      const p0 = D.state().player.pos;
      const d = Math.hypot(p0[0] - g.pos[0], p0[2] - g.pos[2]) || 1;
      const k = Math.min(1, 1.3 / d);
      const feet = [g.pos[0] + (p0[0] - g.pos[0]) * k, p0[1], g.pos[2] + (p0[2] - g.pos[2]) * k];
      D.region('cameraPlace', { feet, yaw: Math.atan2(g.pos[0] - feet[0], g.pos[2] - feet[2]), pitch: 0.35 });
      await S.waitSim(0.6);
      log.push(`${c.id} A: close ring ${JSON.stringify(ui().hud.goalRingWorld)} marker ${ui().hud.marker}`);
      await clearShot(`${c.id}_ring`);
    }

    // B: the done tick (and the checkpoint toast).
    D.ui('toastHold', { on: true });
    const stepBefore = t.step;
    await D.mission('complete', { id: c.complete });
    if (!(await until(`${c.id} the done tick`, () => ui().hud.tracker && ui().hud.tracker.done === true, 0.6))) return fail(`${c.id}: no done tick after ${c.complete} (${JSON.stringify(ui().hud.tracker)})`);
    s = ui();
    log.push(`${c.id} B: tracker ${JSON.stringify(s.hud.tracker)} toast ${JSON.stringify([s.hud.toast, s.hud.toastSub, s.hud.toastIcon])}`);
    if (!String(s.hud.tracker.kicker).includes(`Step ${stepBefore} of`) || !String(s.hud.tracker.kicker).includes('Done')) return fail(`${c.id}: the done kicker reads ${s.hud.tracker.kicker}`);
    if (c.saves) {
      // P4-083: the save mark (bottom right), at full after its 0.2 s fade in (wall clock).
      if (!(await until(`${c.id} the save mark`, () => ui().hud.save && ui().hud.save.opacity >= 1, 2, wall))) return fail(`${c.id}: no save mark (${JSON.stringify(ui().hud.save)})`);
      const bad = saveMarkCheck(`${c.id} B`);
      if (bad) return fail(bad);
    }
    await clearShot(`${c.id}_done`);
    if (c.saveShot) await clearShot(`${c.id}_checkpoint`);
    // The tick goes and the next step shows (wall clock: 1.3 s).
    if (!(await until(`${c.id} the next step`, () => ui().hud.tracker && ui().hud.tracker.done === false && ui().hud.tracker.step === stepBefore + 1, 4, wall))) return fail(`${c.id}: the next step never showed (${JSON.stringify(ui().hud.tracker)})`);
    D.ui('toastHold', { on: false });
    await S.waitSim(0.6);
    // P4-083: one more step that saves a checkpoint, for the save mark in the corner with the next step on the tracker.
    if (c.saveStep) {
      D.ui('toastHold', { on: true });
      await D.mission('complete', { id: c.saveStep });
      if (!(await until(`${c.id} the save mark after ${c.saveStep}`, () => ui().hud.save && ui().hud.save.opacity >= 1, 2, wall))) return fail(`${c.id}: no save mark after ${c.saveStep} (${JSON.stringify(ui().hud.save)})`);
      const bad = saveMarkCheck(`${c.id} save`);
      if (bad) return fail(bad);
      await clearShot(`${c.id}_checkpoint`);
      D.ui('toastHold', { on: false });
    }
    // The save mark fades on its own (wall clock) before the staged fail, so the retry stills show only the retry.
    if (!(await until(`${c.id} the save mark gone`, () => !ui().hud.save, 4, wall))) return fail(`${c.id}: the save mark never went (${JSON.stringify(ui().hud.save)})`);
    await S.waitSim(0.3);

    // C: a staged fail; the card on the black, then the toast.
    const cp = D.mission('state').checkpoint;
    D.ui('retryHold', { phase: 'fade' });
    D.mission('fail', { reason: 'caught' });
    if (!(await until(`${c.id} the retry card`, () => !!ui().retryCard && fadeNow() > 0.98, 3, wall))) return fail(`${c.id}: no retry card (${JSON.stringify(ui().retryCard)})`);
    s = ui();
    log.push(`${c.id} C: checkpoint ${cp} card ${JSON.stringify(s.retryCard)}`);
    if (!/^Back to (checkpoint \d+ of \d+(: [^:]+)?|the start)$/.test(String(s.retryCard.back)) || !/^Step \d+: /.test(String(s.retryCard.step))) return fail(`${c.id}: the card does not say where (${JSON.stringify(s.retryCard)})`);
    await S.until('the card faded in', () => Number(getComputedStyle(document.getElementById('retry-card')).opacity) > 0.98, 2, wall);
    await heldShot(`${c.id}_retry_card`);
    D.ui('toastHold', { on: true });
    D.ui('retryHold', { phase: null });
    if (!(await until(`${c.id} the retry toast`, () => ui().hud.toast === 'Caught' && fadeNow() <= 0.01 && D.mission('state').status === 'running', 8, wall))) return fail(`${c.id}: no retry toast (${JSON.stringify([ui().hud.toast, fadeNow()])})`);
    s = ui();
    log.push(`${c.id} C: toast ${JSON.stringify([s.hud.toast, s.hud.toastSub, s.hud.toastIcon])} save mark ${JSON.stringify(s.hud.save)}`);
    if (s.hud.save) return fail(`${c.id}: the save mark is up with the retry toast (${JSON.stringify(s.hud.save)})`);
    if (!/^Back to /.test(String(s.hud.toastSub))) return fail(`${c.id}: the toast does not say where (${JSON.stringify(s.hud.toastSub)})`);
    if (s.hud.toastIcon !== 'retry') return fail(`${c.id}: the retry toast has no icon`);
    await S.waitSim(0.3);
    await clearShot(`${c.id}_retry_toast`);
    D.ui('toastHold', { on: false });
    D.mission('abandon');
    await S.waitSim(0.3);
  }
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack : e));
} finally {
  D.ui('toastHold', { on: false });
  D.ui('retryHold', { phase: null });
}
