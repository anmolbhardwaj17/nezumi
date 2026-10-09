// P2-112: starting M02 from the title (Continue, after a page reload: "retry after a reload") shows the loading screen with
// the mission title and a Chapter 1 tip from src/data/tips.json (handed in as window.__scriptData); a second load in a row
// (Restart checkpoint from the pause menu) shows a different tip; no load gets more than 0.6 s added by the screen. The save
// is set up by the scenario (lastMission M02, Chapter 1 card seen) before the reload. Input only from the title on.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const uiIdle = S.uiIdle || (async () => {
  const busy = () => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity));
  await S.until('the UI animations to finish', () => busy().length === 0, 1, { paused: true, wallMs: 8000 });
  await S.frames(1);
});
const tips = (window.__scriptData && window.__scriptData.tips) || [];
const ch1 = new Map(tips.filter((t) => t.chapter === 1).map((t) => [t.id, t.text]));
try {
  if (ui().screen !== 'title') return fail(`expected the title, got ${ui().screen}`);
  await uiIdle();
  if (ui().title.focus !== 'continue') return fail(`title focus ${ui().title.focus}, expected continue (save has M02)`);
  // Keep the finished load's screen up for the shot (debug hold, not counted as added time), then Continue.
  D.ui('loadingHold', { on: true });
  await S.key('Enter');
  await S.until('the loading screen', () => ui().loading.visible, 5, { paused: true, wallMs: 20000 });
  const first = ui().loading;
  note(`loading screen: "${first.title}" kicker "${first.kicker}" tip ${first.tipId} "${first.tip}" image ${first.image} (${first.art})`);
  if (first.title !== 'Kitchen After Close') return fail(`title "${first.title}"`);
  if (first.chapter !== 1) return fail(`chapter ${first.chapter}`);
  if (!ch1.has(first.tipId) || ch1.get(first.tipId) !== first.tip) return fail(`tip ${first.tipId} "${first.tip}" is not a Chapter 1 tip of tips.json`);
  await S.until('the region ready under the screen', () => ui().loading.stage === 'ready', 30, { paused: true, wallMs: 60000 });
  await uiIdle();
  await window.__shot('loading_screen_1280x720');
  const box = document.querySelector('.loading-caption').getBoundingClientRect();
  if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) return fail(`caption off screen ${JSON.stringify(box)}`);
  D.ui('loadingHold', { on: false });
  await S.until('M02 running with the screen gone', () => ms().status === 'running' && ms().id === 'M02' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const a = ui().loadingLast;
  note(`load 1: ${JSON.stringify(a)}`);
  if (!a.shown) return fail('the M02 load did not show the screen');
  // A second load in a row: Restart checkpoint from the pause menu.
  await S.waitSim(0.5);
  await S.key('Escape');
  await S.until('the pause menu', () => ui().screen === 'pause', 3, { paused: true });
  await uiIdle();
  for (let i = 0; i < 8 && ui().pause.focus !== 'restart'; i++) await S.key('ArrowDown');
  if (ui().pause.focus !== 'restart') return fail(`pause focus ${ui().pause.focus}`);
  const n0 = ui().loadingLog.length;
  await S.key('Enter');
  await S.until('the restart load', () => ui().loadingLog.length > n0 && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const b = ui().loadingLast;
  note(`load 2: ${JSON.stringify(b)}`);
  if (!b.shown) return fail(`the restart load (${b.loadMs} ms) did not show the screen`);
  if (b.tipId === a.tipId) return fail(`the same tip twice in a row: ${a.tipId}`);
  if (!ch1.has(b.tipId)) return fail(`tip ${b.tipId} is not a Chapter 1 tip`);
  for (const r of ui().loadingLog) if (r.addedMs > 600) return fail(`a load got ${r.addedMs} ms added (limit 600): ${JSON.stringify(r)}`);
  note(`added ms per load: ${ui().loadingLog.map((r) => `${r.region} load ${r.loadMs} + ${r.addedMs}`).join(', ')}`);
  return { ok: true, log, summary: { loads: ui().loadingLog.map((r) => ({ region: r.region, shown: r.shown, loadMs: r.loadMs, addedMs: r.addedMs, tipId: r.tipId })) } };
} catch (e) {
  D.ui('loadingHold', { on: false });
  return fail(String(e && e.message ? e.message : e));
}
