// P7-348 the Takedown prompt and the press share one range (TAKEDOWN.range, 0.8 m). Page side: the body of an async function.
// A post grunt faces away from Haru's sneak at 0.45, 0.6 and 0.79 m behind it: the Takedown prompt shows and one press springs
// the takedown (player:combat takedown start cost 0 and hit, takedown:done), never a plain bite. At 0.85 m there is no prompt and
// a press is the plain bite (player:combat bite) that starts a fight, as before. Input only; staging is the respawn and the spawn.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const metrics = { cases: [] };
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const combat = () => (D.region('combat') || {}).player || {};
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const evs = (t, re) => D.events().filter((e) => e.t > t && re.test(e.type));
const fail = (reason) => ({ ok: false, reason, log, metrics, summary: { cases: metrics.cases } });
const clear = () => {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('attack', false);
};
const tap = async () => {
  D.input('attack', true);
  await S.frames(2);
  D.input('attack', false);
};

try {
  if (D.state().region !== 'camp_lab') return fail(`expected camp_lab, got ${D.state().region}`);
  clear();
  D.region('movePreset', { name: 'weighty' });
  for (const d of [0.45, 0.6, 0.79, 0.85]) {
    clear();
    D.region('camp', { op: 'remove' });
    D.respawn('s_takedown');
    await S.waitSim(0.5);
    D.input('sneak', true);
    await S.waitSim(0.3);
    const p0 = player().pos;
    D.region('rivals', { op: 'spawn', rats: [{ id: 'stand', at: [p0[0] + d, p0[1], p0[2]], yaw: Math.PI / 2, group: 'camp', post: true }] });
    await S.waitSim(0.3);
    const rat = (D.region('camp') || { rats: [] }).rats.find((r) => r.id === 'stand');
    if (!rat) return fail(`${d} m: the grunt did not spawn`);
    const dist = flat(player().pos, rat.pos);
    const prompt = combat().prompt;
    const mark = now() - 1e-6;
    await tap();
    await S.waitSim(1.0);
    const start = evs(mark, /^player:combat$/).find((e) => e.data.phase === 'start');
    const hit = evs(mark, /^player:combat$/).find((e) => e.data.act === 'takedown' && e.data.phase === 'hit');
    const done = evs(mark, /^takedown:done$/).length;
    const fought = evs(mark, /^fight:start$/).length;
    const row = { d, dist: +dist.toFixed(3), state: rat.state, prompt, start: start && start.data.act, hit: !!hit, done, fought };
    metrics.cases.push(row);
    note(JSON.stringify(row));
    if (rat.state !== 'unaware' && rat.state !== 'suspicious') return fail(`${d} m: the grunt is ${rat.state} before the press`);
    if (d < 0.8) {
      if (prompt !== 'stand') return fail(`${d} m (${dist.toFixed(2)}): no Takedown prompt (prompt ${prompt})`);
      if (!start || start.data.act !== 'takedown') return fail(`${d} m: the press started ${start ? start.data.act : 'nothing'}, not the takedown`);
      if (!hit || done < 1) return fail(`${d} m: the takedown did not land (hit ${!!hit}, done ${done})`);
      if (fought > 0) return fail(`${d} m: the press started a fight`);
    } else {
      if (prompt !== null) return fail(`${d} m: a prompt showed (${prompt}) past the range`);
      if (!start || start.data.act !== 'bite') return fail(`${d} m: the press started ${start ? start.data.act : 'nothing'}, want a plain bite`);
      if (done > 0) return fail(`${d} m: a takedown landed past the range`);
    }
  }
  return { ok: true, log, metrics, summary: { cases: metrics.cases } };
} finally {
  clear();
  D.region('camp', { op: 'remove' });
}
