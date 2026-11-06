// P6-019 perf of the mass escort on Medium: drawStats with Haru alone, then with eight prisoners on their spots and Haru in view,
// every rat on screen. The line adds at most 16 draw calls and 120k triangles (GAME.md "Chapter 5 systems", Mass escort).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason, extra) => ({ ok: false, reason, log, ...extra });
const sum = (s) => ({ calls: Object.values(s.passes).reduce((x, p) => x + p.calls, 0), triangles: Object.values(s.passes).reduce((x, p) => x + p.triangles, 0) });
try {
  await S.until('ground', () => D.state().player?.grounded === true, 16);
  D.respawn('start');
  D.hud(false);
  await S.waitSim(0.5);
  const cam = { pos: [3.2, 1.3, -1.5], target: [1.4, 0.05, 0.1] };
  D.setCamera(cam);
  await S.frames(4);
  const base = await D.region('drawStats');
  D.region('prisoners', { op: 'spawn' });
  await S.waitSim(0.6);
  D.setCamera(cam);
  await S.frames(4);
  const line = await D.region('drawStats');
  await S.shot('prisoner_perf_view');
  const B = sum(base);
  const L = sum(line);
  const res = { page: location.search, base: B, withLine: L, added: { calls: L.calls - B.calls, triangles: L.triangles - B.triangles } };
  const rats = line.rows.filter((r) => /prisoner/.test(r.label) || /rat:/.test(r.label)).map((r) => `${r.label} ${r.calls}/${r.triangles}`).slice(0, 24);
  note(`drawStats ${JSON.stringify(res)}`);
  note(`rows ${rats.join('; ')}`);
  D.region('prisoners', { op: 'remove' });
  D.hud(true);
  if (res.added.calls < 16 * 0.5) return fail(`the line drew only ${res.added.calls} more calls: not all in view?`);
  if (res.added.calls > 16 || res.added.triangles > 120000) return fail(`the line adds ${res.added.calls} calls, ${res.added.triangles} triangles`);
  if (L.calls > 250 || L.triangles > 600000) return fail(`over the Medium budget: ${JSON.stringify(L)}`);
  return { ok: true, res, log };
} catch (e) {
  return fail(String(e?.stack ?? e));
}
