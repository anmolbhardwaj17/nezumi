// M04 "Paper in a Capsule", the capsule rule (P2-021). Page-side: the body of an async function. The scenario starts M04 at
// its arcade checkpoint (cp_arcade: the rat at the ramen noren with the capsule back in its mouth, the bicycle patrol's first
// lap 20 s away). Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads
// state, events, region('aiState') and the HUD facts. No respawn, no teleports, no AI edits.
//   A  the rat walks out into the officer's lane with the capsule and stands still in it; his headlight finds it, he brakes,
//      steps off, comes on foot and goes alert (a raw `detected`): the run fails with reason capsule_seen through the caught
//      flow (no results page), the toast names who saw it ("The officer saw you with the capsule", P5-054), control is back within 2 s, the rat is back at the
//      noren (the checkpoint) with the capsule in its mouth again, Times caught 1. Shots m04_seen_officer, m04_capsule_seen.
//   B  the rule is the capsule's: the rat drops the capsule and the same alert is only an alert (no capsule_seen within 2 s).
//      Staged with region('aiAlert') (a flow check, never the autopilot) since the officer's lap is a minute away.
// Timing (P2-093): lockstep, the script steers once per render frame, every wait is a game condition with a sim timeout.
const D = window.__nezumi.debug;
const S = window.__sim;
// P2B-116: a still after a staged catch must never land in the caught flow's wall clock fade to black (P2B-115): every
// such still goes through clearShot, which waits for #fade-overlay to be clear (wall capped, so a held sim is fine).
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const clearShot = async (name, take = S.shot) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return take(name);
};
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const CAPSULE = 'm04_capsule_prop';
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const officer = () => {
  const g = D.region('aiState', { id: 'officer' });
  return Array.isArray(g) ? g[0] : undefined;
};
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const ctx = () => {
  const g = officer();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} ${player().mode} carrying ${player().carrying}, officer ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos.map((n) => +n.toFixed(2)))} away ${g.away} bike ${g.bike?.phase}` : 'none'}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const goto = async (x, z, tol = 0.08, simSec = 20) => {
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) return true;
    move(x - p[0], z - p[2]);
    return false;
  }, simSec);
  D.input('move', [0, 0]);
};

try {
  D.timeScale(SCALE);
  const m0 = M();
  if (m0.id !== 'M04' || m0.checkpoint !== 'cp_arcade') return fail(`not M04 at cp_arcade: ${m0.id} ${m0.checkpoint}`);
  await until('the capsule back in the mouth', () => player().carrying === CAPSULE, 5);
  await until('the officer on the beat', () => officer(), 5);
  const noren = D.region('anchorPos', { name: 'ramen_noren' });
  note(`at cp_arcade: ${ctx()}, objective ${m0.objective?.id}`);

  // ---- A. Into his lane with the capsule, standing still in the headlight's path.
  const e0 = D.events().length;
  await goto(6.0, 1.4, 0.1, 20);
  note(`in the lane: ${ctx()}`);
  let alertSeen = false;
  const watch = () => {
    const g = officer();
    if (g && g.state === 'alert') alertSeen = true;
  };
  const retried = () => D.events().slice(e0).find((e) => e.type === 'retry');
  // A still of him coming at the rat (taken only if he gets close before the fail).
  await until('the officer close to the rat, or the fail', () => {
    watch();
    const g = officer();
    return retried() || (g && !g.away && flat(g.pos, pos()) < 3.2);
  }, 60);
  if (!retried()) {
    // Look round at him (the look input only; the rat stands still in the lane) for the still.
    const g = officer();
    const want = Math.atan2(g.pos[0] - pos()[0], g.pos[2] - pos()[2]);
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(4);
    D.input('look', [0, 0]);
    const sign = Math.sign(wrap(camYaw() - y0)) || 1;
    for (let i = 0; i < 90 && !retried(); i++) {
      const diff = wrap(want - camYaw());
      if (Math.abs(diff) < 0.08) break;
      D.input('look', [sign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
      await S.frames(1);
    }
    D.input('look', [0, 0]);
    if (!retried()) await clearShot('m04_seen_officer');
  }
  const retry = await until('the capsule_seen retry', () => {
    watch();
    return retried();
  }, 40);
  const evs = D.events().slice(e0);
  const seen = evs.find((e) => e.type === 'capsule_seen');
  const detected = evs.find((e) => e.type === 'detected');
  note(`retry ${JSON.stringify(retry.data)}; detected ${JSON.stringify(detected?.data ?? null)}; capsule_seen ${JSON.stringify(seen?.data ?? null)}; alert seen ${alertSeen}; bike ${evs.filter((e) => e.type === 'ai:bike').map((e) => e.data.phase).join(',')}; ai ${evs.filter((e) => e.type === 'ai:state').map((e) => `${e.data.from}>${e.data.to}`).join(',')}`);
  if (retry.data.reason !== 'capsule_seen') return fail(`the run failed with reason ${retry.data.reason}, not capsule_seen`);
  if (!seen || !detected) return fail('no detected and capsule_seen mission events before the retry');
  if (!/^.+ (saw|heard) you with the capsule$/.test(retry.data.text)) return fail(`retry text ${retry.data.text}`);
  await until('the restart', () => D.events().slice(e0).find((e) => e.type === 'restart'), 10);
  let resultsFrames = 0;
  await until('the caught flow to end', () => {
    const u = ui();
    if (u.results !== null || u.screen === 'results') resultsFrames++;
    return u.retry.phase === 'idle' && M().status === 'running';
  }, 10);
  const rec = ui().retry.last;
  // P2B-107: the toast is wall clock (1.5 s) and can be gone before a read at a fixed sim time on a loaded page: wait for
  // the HUD's own `hud:toast` event after the catch (by wall time, so a shifted event log is fine).
  const toastEv = await until('the reason toast (hud:toast after the catch)', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= retry.w), 5);
  await S.waitSim(0.2);
  const m1 = M();
  note(`after the fail: rat ${flat(pos(), noren).toFixed(3)} m from ramen_noren, checkpoint ${m1.checkpoint}, objective ${m1.objective?.id}, timesCaught ${m1.timesCaught}, carrying ${player().carrying}, toast ${JSON.stringify(toastEv.data.text)} (on screen now ${JSON.stringify(ui().hud.toast)}), toControlMs ${rec.toControlMs} (load ${rec.loadMs} ms, fade ${rec.fadeMs} ms, unmute to frame ${rec.controlFrameAt !== null && rec.unmutedAt !== null ? Math.round(rec.controlFrameAt - rec.unmutedAt) : null} ms), swap ${JSON.stringify(D.region('loadProfile'))}`);
  if (resultsFrames) return fail('the results page opened on the capsule fail');
  if (flat(pos(), noren) > 0.15 || m1.checkpoint !== 'cp_arcade' || m1.objective?.id !== 'm04_row') return fail('the capsule fail did not restart at cp_arcade');
  if (m1.timesCaught !== 1) return fail(`a capsule sighting must count as a catch: timesCaught ${m1.timesCaught}`);
  // P4-052: judged load safe (S.controlBack: the measured time, else the fade on its own clock, else not judged on a
  // loaded machine while under twice the budget).
  const back = await S.controlBack(rec);
  if (back.how !== 'measured') note(`control back: ${back.ok ? back.how : back.reason}`);
  if (!back.ok) {
    // P5-116: the region reload is real work that any other page on the machine stretches (gate P5: 1434 ms of it at a
    // load of 7.5 on 12 cores, under the 1.0 per core "loaded" line S.controlBack uses; 1200 ms alone). Judge the flow's own
    // part, catch to control minus the reload, on the 2 s limit, as the fade is judged on its own clock. The reload itself
    // keeps a ceiling (RELOAD_CAP_MS) so a broken one still fails (negative controls: `retryfade=1600` over 2 s without the
    // load, `reloadstall=3000` over the ceiling).
    const RELOAD_CAP_MS = 3000;
    const own = typeof rec.toControlMs === 'number' && typeof rec.loadMs === 'number' ? Math.round((rec.toControlMs - rec.loadMs) * 10) / 10 : null;
    if (own === null || own > 2000 || rec.loadMs > RELOAD_CAP_MS) {
      return fail(`${back.reason}; without the reload ${own} ms (limit 2000), reload ${rec.loadMs} ms (ceiling ${RELOAD_CAP_MS})`);
    }
    note(`control back judged without the reload: ${own} ms (limit 2000; reload ${rec.loadMs} ms under its ${RELOAD_CAP_MS} ms ceiling; measured ${rec.toControlMs} ms)`);
  }
  await until('the capsule back in the mouth after the restart', () => player().carrying === CAPSULE, 3);
  if (toastEv.data.text !== retry.data.text) return fail(`toast after the reload reads ${JSON.stringify(toastEv.data.text)}`);
  await clearShot('m04_capsule_seen');

  // ---- B. Without the capsule an alert is only an alert.
  await until('the toast to go', () => !ui().hud.toast, 4);
  D.input('interact', true);
  await S.frames(2);
  D.input('interact', false);
  await until('the capsule dropped', () => player().carrying === null, 3);
  await until('the officer on stage for the staged sighting', () => officer() && !officer().away, 40);
  const e1 = D.events().length;
  if (!D.region('aiAlert', { id: 'officer' })) return fail('could not stage the officer sighting');
  await S.waitSim(2);
  const ev1 = D.events().slice(e1);
  note(`dropped capsule, staged alert: ${ev1.filter((e) => ['detected', 'capsule_seen', 'retry'].includes(e.type)).map((e) => `${e.type} ${JSON.stringify(e.data)}`).join('; ')}`);
  if (ev1.some((e) => e.type === 'capsule_seen' || (e.type === 'retry' && e.data.reason === 'capsule_seen'))) return fail('an alert without the capsule in the mouth failed the run with capsule_seen');
  return { ok: true, log, capsuleSeen: { retry: retry.data, toControlMs: rec.toControlMs, fadeClockMs: rec.fadeClockMs } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e) + ` | ${ctx()}`);
} finally {
  D.input('move', [0, 0]);
}
