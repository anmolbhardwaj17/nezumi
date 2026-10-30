// M02 "Kitchen After Close", caught (P2-015). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is
// driven ONLY through window.__nezumi.debug.input; the script reads state, events, region('aiState') and the HUD facts.
// No respawn, no teleports, no AI edits. The caught flow (P2-113) is held half way to black once for a still (debug
// ui('retryHold'), reported apart from the timings; m02_caught_flow times an unheld flow).
//   A  the real bot plays M02 up to the hide beat (two scraps in the drain, checkpoint cp_scraps saved, the lid falls)
//   B  the rat walks into the cook's view: his eye fills, he goes alert (eye shot), runs up, the stomp lands: caught
//   C  the caught flow (no results screen): the fade (shot caught_flow_fade), back on the drain (the checkpoint) with the two
//      scraps still delivered (objective done, only the rind left on the floor, the chashu and the noodle clump are not put
//      back), a toast naming the cook (P5-054: "The cook saw you", shot m02_caught) and a new cook (the hide beat starts over: the lid falls again)
// Timing (P2-093): the scenario runs in lockstep (the bot's ticks are whole frames too), the script steers once per render
// frame and every wait is a game condition with a timeout in sim seconds (window.__sim). Shots hold the sim on one step.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const missionState = () => D.mission('state');
const ui = () => D.ui('state');
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const cookCtx = () => {
  const g = guard();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, cook ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos)}` : 'none'}`;
};
/** Waits on a condition polled per frame; `simSec` of sim (o.paused: the sim stands still, only the wall cap counts). */
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx: cookCtx, ...o });
const key = S.key;
// The scraps lying around (the kitchen's spice jars are props too).
const props = () => (D.region('playerInfo').props || []).map((p) => p.id).filter((id) => id.startsWith('scrap_'));
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  // ---- A. The bot plays the mission up to the hide beat.
  const res = await D.autopilot('M02', { timeScale: SCALE, timeoutMs: 400000, stopAtObjective: 'm02_hide' });
  note(`bot: ${JSON.stringify(res)}`);
  if (!res.ok) return fail(`the bot did not reach the hide beat: ${res.reason}`);
  D.timeScale(SCALE);
  const m0 = missionState();
  if (m0.status !== 'running' || m0.objective?.id !== 'm02_hide') return fail(`not on the hide beat: ${m0.status} ${m0.objective?.id}`);
  if (m0.checkpoint !== 'cp_scraps') return fail(`checkpoint is ${m0.checkpoint}, not cp_scraps`);
  const spot = D.region('anchorPos', { name: 'floor_drain' });
  const drops = D.events().filter((e) => e.type === 'item:deliver').length;
  note(`hide beat: checkpoint ${m0.checkpoint}, done ${JSON.stringify(m0.done)}, deliveries seen ${drops}, props left ${JSON.stringify(props())}`);

  // ---- B. Into his view: stand where his search looks first, then sprint at him.
  const g0 = guard();
  if (!g0) return fail('no cook');
  // The lid falls when the cook stands still at the far west end of his lane (up to 30 s): wait at speed.
  D.timeScale(4);
  await until('the cook to search', () => guard().state === 'search', 120);
  D.timeScale(1);
  const eB = D.events().at(-1)?.t ?? 0;
  let sprint = false;
  const t0 = S.clock().t;
  let eyeShot = false;
  while (S.clock().t - t0 < 60) {
    const g = guard();
    if (g.state === 'alert') break;
    if (g.state === 'suspicious' || g.state === 'investigate' || g.sees) sprint = true;
    if (!eyeShot && g.meter > 0.3 && typeof window.__shot === 'function') {
      eyeShot = true;
      await S.shot('m02_caught_eye');
    }
    // Toward the cook (he searches near the range and the drain), in the open. Stop 0.9 m short of him: since P2-057 a
    // gallop skids about 0.13 m, and a poll late under load let the rat slide into his 0.35 m grab range (a grab catch,
    // not the stomp this step checks). From there he runs up and stomps.
    const gap = Math.hypot(g.pos[0] - pos()[0], g.pos[2] - pos()[2]);
    D.input('sprint', sprint && gap > 0.9);
    if (gap > 0.9) move(g.pos[0] - pos()[0], g.pos[2] - pos()[2]);
    else move(0, 0);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  D.input('sprint', false);
  if (guard().state !== 'alert') return fail(`the cook never went alert (state ${guard().state}, meter ${guard().meter})`);
  const eyes = ui().hud.eyes;
  note(`alert: meter ${guard().meter}; eyes ${JSON.stringify(eyes)}`);
  // Stand still: he runs up, winds up and the foot lands. The flow stops at the end of its hold (P5-054: the catch cam on
  // screen, shot m02_catch_cam), then half way to black for the fade still.
  D.ui('retryHold', { phase: 'hold' });
  D.timeScale(SCALE);
  let windup = false;
  const failEvent = await until('the mission to fail', () => {
    const g = guard();
    if (g.attack === 'windup') windup = true;
    return D.events().find((e) => e.type === 'fail' && e.t > eB);
  }, 80);
  note(`fail ${JSON.stringify(failEvent.data)}, windup seen ${windup}`);
  if (failEvent.data.reason !== 'caught') return fail(`failed for ${JSON.stringify(failEvent.data)}, not caught`);
  // From the recorded events (P2-070): a sampled frame at this speed can step past the 0.6 s wind-up.
  const windupEv = D.events().find((e) => e.type === 'ai:attack' && e.data.phase === 'windup' && e.t > eB && e.t <= failEvent.t);
  if (!windupEv) return fail(`no stomp wind-up event before the catch (windup polled ${windup})`);
  // ---- C. The caught flow: never the results screen; the fade still, then back at the checkpoint.
  const retryEv = D.events().find((e) => e.type === 'retry' && e.t > eB);
  if (!retryEv || retryEv.data.reason !== 'caught' || !/^(The cook (saw|heard) you|Too loud on [a-z ]+\. The cook heard you)$/.test(retryEv.data.text)) return fail(`no caught retry event: ${JSON.stringify(retryEv)}`);
  // P5-054: the catch cam: the view cut to the cook and the rat, the red tint, held at the end of the hold for the still.
  await until('the catch cam held', () => ui().retry.phase === 'hold' && ui().retry.holdAt === 'hold', 4, { paused: true });
  const cc = D.region('catchCam');
  note(`catch cam: ${JSON.stringify(cc)}, tint ${document.querySelector('.catch-tint.on') ? 'on' : 'off'}`);
  if (!cc || cc.ok !== true || cc.active !== true || cc.by !== 'cook') return fail(`no catch cam on the cook: ${JSON.stringify(cc)}`);
  if (!document.querySelector('.catch-tint.on')) return fail('no red tint over the catch cam');
  await S.uiIdle('the catch cam to settle');
  await S.shot('m02_catch_cam');
  const cc2 = D.region('catchCam');
  if (!(cc2.worstNdc.rat <= 0.85 && cc2.worstNdc.captor <= 0.85) || cc2.lost !== 0) return fail(`the cook or the rat left the catch cam's frame: ${JSON.stringify(cc2)}`);
  D.ui('retryHold', { phase: null });
  D.ui('retryHold', { phase: 'midfade' });
  // P2-177: the still is taken with the overlay held at exactly 0.5 (the midfade hold), never on the way there or past it.
  // It is half as bright as the scene behind it by design, so scenarios.json exempts this one frame from the light check
  // (`darkOkShots`); the overlay value is what this beat proves, and it is asserted here before and after the shot.
  const halfway = () => ui().retry.phase === 'fade' && ui().retry.holdAt === 'midfade' && Math.abs(ui().fade - 0.5) < 0.01;
  await until('the fade held half way to black', halfway, 4, { paused: true });
  if (ui().screen === 'results' || ui().results) return fail('the results screen opened');
  await S.uiIdle('the half fade to settle');
  await S.shot('caught_flow_fade');
  note(`fade still: overlay ${ui().fade}, flow ${JSON.stringify(ui().retry)}`);
  if (!halfway()) return fail(`the fade still was not held at 0.5: overlay ${ui().fade}, flow ${JSON.stringify(ui().retry)}`);
  D.ui('retryHold', { phase: null });
  await until('play after the caught flow', () => ui().retry.phase === 'idle' && missionState().status === 'running', 30, { paused: true });
  if (ui().screen !== 'play') return fail(`screen after the flow: ${ui().screen}`);
  await until('the rat on the ground', () => player() && player().grounded, 20);
  await S.waitSim(1.0);
  // P2B-107: the toast is wall clock (1.5 s) and can be gone before a read at a fixed sim time on a loaded page: wait for
  // the HUD's own `hud:toast` event after the catch (by wall time, so a shifted event log is fine).
  const toastEv = await until('the reason toast (hud:toast after the catch)', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= retryEv.w), 5);
  if (toastEv.data.text !== retryEv.data.text) return fail(`the toast reads ${JSON.stringify(toastEv.data.text)}`);
  await S.shot('m02_caught');
  const m1 = missionState();
  const p1 = pos();
  note(`after retry: rat ${p1.map((n) => +n.toFixed(2))}, checkpoint ${m1.checkpoint}, done ${JSON.stringify(m1.done)}, objective ${m1.objective?.id}, props ${JSON.stringify(props())}, cook ${guard()?.state}`);
  if (dist2(p1, spot) > 0.5) return fail(`retry did not put the rat on the drain checkpoint (rat ${p1}, drain ${spot})`);
  if (m1.checkpoint !== 'cp_scraps') return fail(`checkpoint after retry is ${m1.checkpoint}`);
  if (!m1.done.includes('m02_scraps')) return fail(`the two scraps are not kept: ${JSON.stringify(m1.done)}`);
  if (m1.objective?.id !== 'm02_lid') return fail(`the objective after retry is ${m1.objective?.id}`);
  const left = props();
  if (!(left.length === 1 && left[0] === 'scrap_rind')) return fail(`the scraps lying around after retry are ${JSON.stringify(left)}, not only the rind`);
  const g1 = guard();
  // A new cook (age counts from his spawn) who is not holding a catch; the lid beat starts again.
  if (!g1 || g1.caught || g1.age > 6 || g1.attack !== 'none') return fail(`the cook was not reset: ${JSON.stringify(g1)}`);
  if (m1.timesCaught !== 1) return fail(`times caught ${m1.timesCaught}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.ui('retryHold', { phase: null });
  D.timeScale(1);
}
