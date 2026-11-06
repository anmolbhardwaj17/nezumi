// P6-026 M46: a walk along a container top in a gust throws Haru off and the optional fails. From cp_docks; staging: the rat on row 1's top
// (past the shed's lee, by its north rim), the gust clock just before a blow, debris off. Then real input: he walks east along the rim.
// `player:blown_off` what 'ledge', Haru's line M46_090, the HUD's optional row goes `lost` and the run's kept fact holds it.
// The same walk on a sneak in the same gust stays on the top (the teach step's promise). FAILS on any of those. Quotes the events.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const summary = {};
const M = () => D.mission('state');
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log, summary });
const pos = () => D.state().player.pos;
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const y = camYaw();
  const f = [Math.sin(y), Math.cos(y)];
  const r = [-Math.cos(y), Math.sin(y)];
  const l = Math.hypot(dx, dz) || 1;
  D.input('move', [(dx * r[0] + dz * r[1]) / l, (dx * f[0] + dz * f[1]) / l]);
};
const FEET = [33.0, 2.6, 21.85];
const top = () => pos()[1] > 2.5;
const since = (t, type) => D.events().filter((e) => e.t > t && e.type === type);
const walk = async (sneak, sim) => {
  const t0 = S.clock().t;
  D.input('sneak', sneak);
  while (S.clock().t - t0 < sim && top()) {
    move(1, 0);
    await S.frames(1);
  }
  D.input('sneak', false);
  D.input('move', [0, 0]);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.region('gusts', { debris: false });
  D.region('aiCones', { on: false });
  if (M().id !== 'M46') return fail('not M46');
  await S.until('the shelter step', () => M().objective?.id === 'm46_shelter', 8);
  // ---- The same gust on a sneak: he stays up.
  D.region('cameraPlace', { feet: FEET, yaw: Math.PI / 2, pitch: 0.2 });
  await S.waitSim(0.4);
  const t1 = S.clock().t;
  D.region('gusts', { seek: 'gust', offset: -0.2 });
  await walk(true, 2.6);
  summary.sneak = { blown: since(t1, 'player:blown_off').length, y: pos()[1], z: pos()[2] };
  note(`sneak ${JSON.stringify(summary.sneak)}`);
  if (summary.sneak.blown > 0 || !top()) return fail(`a sneak was thrown: ${JSON.stringify(summary.sneak)}`);
  if (D.ui('state').hud.optional?.state !== 'open') return fail('the optional is not open before the throw');
  // ---- A walk in the gust.
  D.region('cameraPlace', { feet: FEET, yaw: Math.PI / 2, pitch: 0.2 });
  await S.waitSim(0.4);
  const t2 = S.clock().t;
  D.region('gusts', { seek: 'gust', offset: -0.2 });
  await walk(false, 4);
  await S.waitSim(0.6);
  const blown = since(t2, 'player:blown_off');
  summary.walk = blown.map((e) => ({ t: +e.t.toFixed(2), what: e.data.what, zone: e.data.zone, pos: e.data.pos }));
  note(`walk ${JSON.stringify(summary.walk)}`);
  if (!blown.some((e) => e.data.what === 'ledge')) return fail('a walk in a gust was not thrown off the top');
  await S.until('the line', () => D.events().some((e) => e.type === 'dialogue:line' && e.data.line === 'M46_090'), 4).catch(() => null);
  summary.line = D.events().some((e) => e.type === 'dialogue:line' && e.data.line === 'M46_090');
  await S.shot('m46_blown_after');
  const row = D.ui('state').hud.optional;
  summary.row = row;
  note(`row ${JSON.stringify(row)}`);
  if (!summary.line) return fail('no M46_090');
  if (row?.state !== 'lost') return fail(`the optional did not fail: ${JSON.stringify(row)}`);
  D.input('move', [0, 0]);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e.message || e));
}
