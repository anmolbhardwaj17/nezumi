// P6-006 the hidden cheese glint. LAB (stealth_lab): the rat walks in on cheese_2 along a clear line from 4 m (no glint: the
// sprite is not drawn), the glint comes on at 3 m (rule state from debug.mission('glints'): dist, clear, on, drawn), and at
// 2.5 m it is drawn (one sprite, one main pass call, no other pass row). Then the rat stands 2.5 m from the same wedge
// behind the pocket's partition: no glint. Shots cheese_glint_4m, cheese_glint_2_5m, cheese_glint_wall.
// Haru moves only through debug.input; staging is placement (cameraPlace).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const glint = () => D.mission('glints').find((g) => g.id === 'cheese_2');
const show = (g) => `dist ${g.dist.toFixed(2)} clear ${g.clear} on ${g.on} amount ${g.amount.toFixed(2)} drawn ${g.drawn}`;
const place = async (feet, yaw) => {
  D.region('cameraPlace', { feet, yaw, pitch: 0.22 });
  await S.waitSim(0.6);
};
try {
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  const c = glint();
  if (!c) return fail(`no cheese_2: ${JSON.stringify(D.mission('glints'))}`);

  // 4 m north of the wedge on a line under the table, facing it.
  const start = [c.pos[0], c.pos[1], c.pos[2] + 4];
  await place(start, Math.PI);
  const far = glint();
  note(`4 m: ${show(far)}`);
  if (Math.abs(far.dist - 4) > 0.1 || far.on || far.drawn) return fail(`at 4 m: ${show(far)}`);
  await S.uiIdle('the HUD to settle');
  await S.shot('cheese_glint_4m');
  const offStats = await D.region('drawStats');

  // Walk in: the glint turns on as the line comes into range.
  D.input('move', [0, 1]);
  const on = await S.until('the glint on', () => (glint().on ? glint() : null), 8);
  note(`on at: ${show(on)}`);
  // The line is cast 5 times a second, so a running rat is up to 0.2 s of its speed inside the 3 m when the glint comes on.
  if (on.dist > 3.02 || on.dist < 2.4) return fail(`came on at ${on.dist}`);
  await S.until('2.5 m from the wedge', () => glint().dist <= 2.5, 8);
  D.input('move', [0, 0]);
  await S.waitSim(0.5);
  const near = glint();
  note(`2.5 m: ${show(near)}`);
  if (!near.on || !near.drawn || near.amount < 0.99) return fail(`near: ${show(near)}`);
  await S.uiIdle('the HUD to settle');
  await S.shot('cheese_glint_2_5m');
  const stats = await D.region('drawStats');
  const rows = stats.rows.filter((r) => r.label.includes('cheese_glint'));
  const mainCalls = rows.filter((r) => r.pass === 'main').reduce((m, r) => m + r.calls, 0);
  note(`draws: main off ${offStats.passes.main?.calls} on ${stats.passes.main?.calls}, glint rows ${JSON.stringify(rows.map((r) => `${r.pass}:${r.calls}`))}`);
  if (mainCalls !== 1 || rows.some((r) => r.pass !== 'main')) return fail(`the glint drew ${JSON.stringify(rows)}`);

  // Behind the pocket's partition: 2.3 m from the wedge and no line to it.
  await place([2.1, c.pos[1], c.pos[2] - 0.2], -Math.PI / 2);
  await S.waitSim(0.4);
  const wall = glint();
  note(`behind the wall: ${show(wall)}`);
  if (wall.dist > 3 || wall.clear || wall.on || wall.drawn) return fail(`behind the wall: ${show(wall)}`);
  await S.uiIdle('the HUD to settle');
  await S.shot('cheese_glint_wall');

  // Back out in the open at the same range: the same spot on the wedge's other side shows it again (the wall was the reason).
  await place([c.pos[0] + 0.1, c.pos[1], c.pos[2] + 2.3], Math.PI);
  await S.waitSim(0.5);
  const back = glint();
  note(`clear again: ${show(back)}`);
  if (!back.on || !back.drawn) return fail(`clear again: ${show(back)}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
} finally {
  D.input('move', [0, 0]);
}
