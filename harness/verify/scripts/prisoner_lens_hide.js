// P6-054 a line rat against the lens is not drawn (`LENS_HIDE`; page side: the body of an async function, lockstep). Eight rats are spawned
// standing near Haru; a manual camera is put on one rat, at set distances from its body. Far: drawn (the rule hides nothing past `show`).
// Near: hidden; back out past the band: drawn again; the one rat only (the rest of the line stays drawn). `lensHidden` reads the model's
// own `visible`, the flag the renderer uses; the stills prisoner_lens_far, _out, _in and _back show it.
// Negative control NEZUMI_QUERY=lensneg=1: `region('lensHideOff')`, the rat stays drawn at the lens: the check must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]lensneg=1/.test(location.search);
const log = [];
window.__scriptLog = log;
const line = () => D.region('prisoners');
const player = () => D.state().player;
if (NEG) D.region('lensHideOff', { on: true });
const p0 = player().pos;
const rats = Array.from({ length: 8 }, (_, k) => ({ id: `prisoner_${k + 1}`, at: [p0[0] + 0.6 + (k % 4) * 0.3, p0[1], p0[2] + 0.6 + Math.floor(k / 4) * 0.3], yaw: 0 }));
D.region('prisoners', { op: 'spawn', rats });
await S.frames(30);
const info = (id) => line().pups.find((p) => p.id === id);
const target = info('prisoner_1');
const body = [target.pos[0], target.pos[1] + 0.05, target.pos[2]];
const at = async (dist) => {
  // Level, from the side, looking at the rat's body.
  D.setCamera({ pos: [body[0] - dist, body[1] + 0.02, body[2]], target: body });
  await S.frames(3);
  return { hidden: info('prisoner_1').lensHidden, others: line().pups.filter((p) => p.id !== 'prisoner_1' && p.lensHidden).length };
};
const problems = [];
const rows = [];
const check = async (dist, want, name) => {
  const r = await at(dist);
  rows.push(`${dist} m: hidden ${r.hidden}, other rats hidden ${r.others}`);
  if (r.hidden !== want) problems.push(`at ${dist} m the rat ${want ? 'is still drawn' : 'is hidden'}`);
  if (r.others) problems.push(`at ${dist} m ${r.others} other rats are hidden`);
  if (name) await S.shot(name);
};
await check(0.6, false, 'prisoner_lens_far');
await check(0.24, false, 'prisoner_lens_out');
await check(0.2, false);
await check(0.12, true, 'prisoner_lens_in');
await check(0.05, true);
await check(0.175, true);
await check(0.21, false, 'prisoner_lens_back');
for (const r of rows) log.push(r);
if (NEG) D.region('lensHideOff', { on: false });
if (problems.length) return { ok: false, reason: `lens hide${NEG ? ' (negative control)' : ''}: ${problems.join('; ')}`, log };
if (NEG) return { ok: false, reason: 'negative control: the rat stayed hidden with the rule off', log };
return { ok: true, log, summary: { rows } };
