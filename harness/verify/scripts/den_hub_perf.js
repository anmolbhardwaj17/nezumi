// P2-026 attempt 2: the den hub on the High preset at DPR 2 stays under the High budget (500 draw calls, 1.0 M triangles,
// TECH.md "Performance budgets"). Attempt 1 drew 1.40 M triangles at hub_at_tetsu: the clan was drawn again in each
// planar puddle reflection. Views: the hub spawn view, and Haru at hub_at_tetsu with the follow camera turned four ways
// (the worst one is kept for the scenario's own 5 s perf window), Tetsu's talk two-shot and three room corners. Staging by debug. Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const den = () => D.ui('den');
const CALLS = 500;
const TRIS = 1000000;
const over = (p) => p.drawCalls >= CALLS || p.triangles >= TRIS;
const fmt = (p) => `${p.drawCalls} calls, ${Math.round(p.triangles / 1000)}k tris`;

try {
  if (window.devicePixelRatio !== 2) return fail(`devicePixelRatio is ${window.devicePixelRatio}`);
  D.mission('resetSave');
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && D.ui('state').screen === 'play' && !D.ui('state').loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.waitSim(0.5);
  const views = [];
  const spawn = await D.perf(800);
  note(`hub_spawn view: ${fmt(spawn)}`);
  views.push({ name: 'hub_spawn', p: spawn });

  // As the shots and the verifier put Haru there: a respawn on the anchor with its own camera.
  D.respawn('hub_at_tetsu');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.frames(4);
  const respawn = await D.perf(600);
  note(`hub_at_tetsu respawn view: ${fmt(respawn)}`);
  views.push({ name: 'hub_at_tetsu_respawn', p: respawn });

  // Tetsu's talk two-shot (the den_hub_rank view).
  await S.until('the Talk to Tetsu prompt', () => (D.ui('state').hud.prompt || '').includes('Talk to Tetsu'), 3);
  await S.press('interact');
  await S.until('the talk two-shot', () => den().talkCamera && den().talkCamera.who === 'tetsu', 4);
  await S.waitSim(0.8);
  const talk = await D.perf(600);
  note(`Tetsu talk two-shot: ${fmt(talk)}`);
  views.push({ name: 'tetsu_talk', p: talk });
  await S.until('Tetsu to finish', () => den().talkCamera === null, 12);

  const at = D.region('anchorPos', { name: 'hub_at_tetsu' });
  if (!at) return fail('no hub_at_tetsu anchor');
  // Low pitch too: the camera sees more of the floor puddles (each planar puddle in view renders the scene again).
  for (const [name, yaw, pitch] of [['north', 0, 0.3], ['east', Math.PI / 2, 0.3], ['south', Math.PI, 0.3], ['west', -Math.PI / 2, 0.3], ['west_low', -Math.PI / 2, 0.08], ['north_low', 0, 0.08]]) {
    D.region('cameraPlace', { feet: at, yaw, pitch });
    await S.frames(4);
    const p = await D.perf(600);
    note(`hub_at_tetsu facing ${name}: ${fmt(p)}`);
    views.push({ name: `hub_at_tetsu_${name}`, p, yaw, pitch });
  }
  // Room corners where both floor puddles and the whole clan are in view (a sweep of the room: 1.06 M before the puddles
  // took turns).
  for (const [name, feet, yaw] of [['ne_corner', [4.6, 0, 1.5], (5 * Math.PI) / 4], ['nw_corner', [-1.5, 0, 1.5], (3 * Math.PI) / 4], ['se_corner', [4.4, 0, -1.4], (7 * Math.PI) / 4]]) {
    D.region('cameraPlace', { feet, yaw, pitch: 0.3 });
    await S.frames(4);
    const p = await D.perf(600);
    note(`${name}: ${fmt(p)}`);
    views.push({ name, p });
  }
  const bad = views.filter((v) => over(v.p));
  if (bad.length) return fail(`over the High budget: ${bad.map((v) => `${v.name} ${fmt(v.p)}`).join('; ')}`);
  // Leave the camera on the heaviest view at the tetsu spot for the scenario's perf window.
  const worst = views.filter((v) => v.yaw !== undefined).sort((a, b) => b.p.triangles - a.p.triangles)[0];
  D.region('cameraPlace', { feet: at, yaw: worst.yaw, pitch: worst.pitch });
  await S.frames(4);
  note(`perf window view: ${worst.name}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
