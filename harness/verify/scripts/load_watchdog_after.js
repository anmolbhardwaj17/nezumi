// P4-070, after load_watchdog.js pressed Retry: the page reloaded and went straight back where it was going (M02, from the
// save, not the title), M01 is still completed, and nothing is stuck. Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = JSON.parse(sessionStorage.getItem('p4070.lw.log') || '[]');
sessionStorage.removeItem('p4070.lw.log');
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
try {
  const t = D.ui('loadTrouble');
  note(`resumed from ${JSON.stringify(t.resumedFrom)}`);
  if (!t.resumedFrom || t.resumedFrom.why !== 'retry' || t.resumedFrom.target.kind !== 'mission' || t.resumedFrom.target.id !== 'M02' || t.resumedFrom.stage !== 'region' || t.resumedFrom.kind !== 'stall') return fail('the page did not reload from Retry with M02 as the target');
  const w0 = performance.now();
  await S.until('M02 playable', () => ms().status === 'running' && ms().id === 'M02' && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 90000 });
  const l = ui().loadingLast;
  note(`M02 running ${Math.round(performance.now() - w0)} ms after the page was ready; its load ${l && l.loadMs} ms, stages ${l && JSON.stringify(l.stages)}`);
  const sv = D.mission('save');
  note(`save: M01 ${JSON.stringify(sv.missions.M01)}, cheese ${sv.cheese}, lastMission ${sv.lastMission}`);
  if (sv.missions.M01?.completed !== true) return fail('M01 was lost');
  if (D.ui('loadTrouble').troubles.length) return fail(`troubles after the retry: ${JSON.stringify(D.ui('loadTrouble').troubles)}`);
  await S.waitSim(0.5);
  await window.__shot('load_watchdog_retried');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
