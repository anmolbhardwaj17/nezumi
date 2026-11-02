// P5-024 M38 "Bathhouse Truce": the hired market cat in the trap (missions.json M38 moved in from M21: a fish scrap turns it).
// Page side: the body of an async function; the scenario runs in lockstep. Rules (VERIFY.md autopilot): Haru moves only through
// debug.input (move, look, throw); the staging is the debug start at cp_trap (the trap's state: the two door grunts in their
// stare down, the cat springing from behind the tank to its post at the door, Ginko by the boiler told to wait).
//   A. No scrap: Haru walks for the door past the cat's post: it hears or sees him and pounces (ai:marketcat tell, leap, land
//      hit), mission:event caught by market_cat, the caught flow (the toast, back at cp_trap).
//   B. After the restart: the throw chip shows two fish scraps (handed over at the trap); Haru turns the view toward the crate
//      past the cat and looks up until the marker lies 3 m or more out (look input only), one press: throw:event scrap and
//      lure [market_cat], ai:marketcat lure and eat, the mission's cat_turned and the cat step done (Ginko's M38_390), its post
//      moved to the firebox (cat:turn), and no pounce, chase or leap after (the fight that follows is m38_shield_fight's).
// Shots m38_cat_post (the cat at its post, A's start), m38_cat_eat (it eats, B).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log });
const r2 = (n) => Math.round(n * 100) / 100;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const M = () => D.mission('state');
const ui = () => D.ui('state');
const player = () => D.state().player;
const pos = () => player().pos;
const mc = () => (D.region('marketCat').cats || []).find((c) => c.id === 'market_cat');
const th = () => D.region('throw');
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mcEv = (t, kind) => since(t, 'ai:marketcat').filter((e) => !kind || e.data.type === kind);
const states = (t) => mcEv(t, 'state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
const mev = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type);
const camYaw = () => D.region('cameraYaw');
const why = () => {
  const c = mc();
  return `rat ${JSON.stringify(pos().map(r2))} ${player().mode}, cat ${c ? `${c.state} at ${JSON.stringify(c.pos)} seen ${c.seen}` : 'none'}, mission ${M().status} ${M().objective && M().objective.id}`;
};
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const move = (dx, dz, k = 1) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx / len) * right[0] + (dz / len) * right[1]) * k, ((dx / len) * fwd[0] + (dz / len) * fwd[1]) * k]);
};
const stop = () => D.input('move', [0, 0]);
const goto = async (x, z, o = {}) => {
  const t0 = now();
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= (o.tol ?? 0.1)) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    if (o.watch && o.watch()) break;
    move(x - p[0], z - p[2], o.k ?? 1);
    await S.frames(1);
  }
  stop();
};
/** Turns the view (the look stick, never the rat) to `yaw`. */
let lookSign = 0;
const lookYaw = async (yaw) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [0.6, 0]);
    await S.frames(4);
    D.input('look', [0, 0]);
    await S.frames(2);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const d = wrap(yaw - camYaw());
    if (Math.abs(d) < 0.04) break;
    D.input('look', [lookSign * Math.max(-1, Math.min(1, d * 2.5)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(2);
};
const start = async (tag) => {
  await until(`${tag}: running at the trap`, () => M().status === 'running' && player() && M().objective && M().objective.id === 'm38_cat', 30, { paused: true, wallMs: 60000 });
  await until(`${tag}: the loading screen gone`, () => !ui().loading.visible, 10, { paused: true, wallMs: 20000 });
  await until(`${tag}: the cat at its post`, () => mc() && mc().state === 'guard', 10);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M38', { checkpoint: 2 });
  await start('A');
  const post = mc().pos;
  const g0 = D.region('ally');
  note(`A: the cat guards at ${JSON.stringify(post)} yaw ${r2(mc().yaw)}; Ginko ${g0 && g0.ally} at ${JSON.stringify(g0 && g0.pos.map(r2))}; grunts ${(D.region('rivals').rats || []).map((r) => `${r.id} ${r.mode} at ${JSON.stringify(r.pos.map(r2))}`).join(', ')}`);
  await S.shot('m38_cat_post');

  // ---- A: no scrap. For the door past the cat's post.
  const eA = mark();
  try {
    await goto(12.4, 5.6, { tol: 0.12, timeout: 12, watch: () => M().status !== 'running' || mcEv(eA, 'tell').length > 0 });
  } catch (e) {
    note(`A: ${e.message}`);
  }
  stop();
  await until('A: a pounce lands on Haru', () => mcEv(eA, 'land').some((e) => e.data.data.hit) || mev(eA, 'caught').length > 0, 10);
  const caught = mev(eA, 'caught')[0];
  note(`A: states ${states(eA).join(', ')}; tells ${mcEv(eA, 'tell').length}, leaps ${mcEv(eA, 'leap').length}, lands ${JSON.stringify(mcEv(eA, 'land').map((e) => e.data.data))}; mission:event caught ${JSON.stringify(caught && caught.data)}`);
  if (!caught || caught.data.data.by !== 'market_cat') return fail('A: no mission:event caught by market_cat');
  await until('A: the caught flow back at cp_trap', () => since(eA, 'restart').length > 0 && M().status === 'running' && ui().retry.phase === 'idle', 25, { wallMs: 60000 });
  const retry = since(eA, 'retry')[0];
  const toast = D.events().find((e) => e.type === 'hud:toast' && retry && e.w >= retry.w);
  note(`A: the caught flow: retry ${JSON.stringify(retry && retry.data)}, toast "${toast && toast.data.text}"`);
  S.progress('A caught');

  // ---- B: the scrap.
  await start('B');
  const t0 = th();
  note(`B: the throw chip ${JSON.stringify(ui().hud.throwChip)}; pouch ${JSON.stringify({ item: t0.item, left: t0.left })}`);
  if (t0.item !== 'fish_scrap' || t0.left !== 2) return fail(`B: two fish scraps should be ready after the trap (${JSON.stringify({ item: t0.item, left: t0.left })})`);
  const CRATE = [14.0, 0, 7.2];
  const p0 = pos();
  await lookYaw(Math.atan2(CRATE[0] - p0[0], CRATE[2] - p0[2]));
  // Look up a little at a time until the marker lies 3 m or more out.
  for (let i = 0; i < 120; i++) {
    const a = th().aim;
    if (a && flat(a.land, pos()) >= 3.0) break;
    D.input('look', [0, -0.6]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(2);
  const aim = th().aim;
  note(`B: the marker at ${JSON.stringify(aim && aim.land.map(r2))}, ${aim ? r2(flat(aim.land, pos())) : '?'} m out`);
  if (!aim || flat(aim.land, pos()) < 2.5) return fail(`B: the look up did not take the marker 2.5 m out (${JSON.stringify(aim)})`);
  const eB = mark();
  D.input('throw', true);
  await S.frames(2);
  D.input('throw', false);
  await until('B: the scrap lies', () => since(eB, 'throw:event').some((e) => e.data.phase === 'scrap'), 4);
  const sc = since(eB, 'throw:event').find((e) => e.data.phase === 'scrap');
  await until('B: the scrap turns the cat', () => since(eB, 'throw:event').some((e) => e.data.phase === 'lure'), 3);
  const lu = since(eB, 'throw:event').find((e) => e.data.phase === 'lure');
  note(`B: throw:event scrap at ${JSON.stringify(sc.data.at.map(r2))}; lure ${JSON.stringify(lu.data.cats)}`);
  if (!lu.data.cats.includes('market_cat')) return fail('B: the scrap did not turn the market cat');
  await until('B: the cat eats', () => mcEv(eB, 'eat').length > 0, 8);
  await until('B: the cat step done', () => M().done.includes('m38_cat'), 2);
  const turned = mev(eB, 'cat_turned')[0];
  const line = since(eB, 'dialogue:line').find((e) => e.data.line === 'M38_390');
  note(`B: ai:marketcat eat ${JSON.stringify(mcEv(eB, 'eat')[0].data.data)}; mission:event cat_turned ${!!turned}; M38_390 ${line ? 'played' : 'not yet'}; objective now ${M().objective && M().objective.id}; the cat's post now ${JSON.stringify(mc().post)} yaw ${mc().postYaw}; cat:turn ${JSON.stringify(since(eB, 'cat:turn').map((e) => e.data))}`);
  await S.waitSim(0.5);
  await S.shot('m38_cat_eat');
  // The grunts come once it is turned (the fight and the cat lying by the firebox are m38_shield_fight's): here only the cat.
  // Haru steps back toward the boiler, out of the grunts' first rush, while it eats.
  await S.waitSim(2.0);
  const c2 = mc();
  note(`B: 2 s on the cat is ${c2.state} at ${JSON.stringify(c2.pos)} (Haru ${r2(c2.ratOff ?? -1)} rad off its facing); states ${states(eB).join(', ')}`);
  const sB = states(eB);
  if (sB.some((s) => s.includes('>pounce') || s.includes('>chase'))) return fail(`B: the cat went after Haru (${sB.join(', ')})`);
  if (mcEv(eB, 'leap').length > 0) return fail('B: the cat leapt');
  if (!turned) return fail('B: no cat_turned');
  return { ok: true, log, summary: log.slice(-4).join(' | ') };
} catch (e) {
  return fail(`${e && e.message ? e.message : e}`);
} finally {
  stop();
  D.input('look', [0, 0]);
}
