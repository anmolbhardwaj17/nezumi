// M16 "White Vans" (P3-031): a pup led into gas runs back to its nest. Page-side: the body of an async function. The scenario
// starts M16 at cp_nests (up the alley by the nest crate, the four pups in their nests, the two exterminators at the van at the mouth,
// their loop begun with the stop there). Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the
// script reads state, events, region('aiState') and region('pupLine'). One staging call: a gas cloud sprayed through the real
// spawn API (region('hazards', {spawn})) on the floor between the nests (the men stand at the van, east).
//   Haru squeaks by the nest crate: the pups within 6 m come (nest > follow). He walks west into the
//   cloud and out of its far side, holding his breath; the pups behind him walk into it: each gets the gas contact and runs
//   back to its own nest along the way it came (follow > flee > nest), stops at the nest and sits there (HUD "in a nest").
//   Past the cloud Haru stops and the camera turns to look back at it (the look input) for the shot.
//   A squeak at the crate gathers the crate's pup again. Shots m16_gas_pup_cloud (the line going in), m16_gas_pup_home.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log, pups: D.region('pupLine') });
const M = () => D.mission('state');
const line = () => D.region('pupLine');
const pupsBy = () => Object.fromEntries((line()?.pups ?? []).map((p) => [p.id, p]));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const men = () => (D.region('aiState') || []).filter((g) => g.id.startsWith('pest_'));
const ctx = () => `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} ${player().mode} breath ${player().stamina?.toFixed?.(2)} | ${men().map((g) => `${g.id} ${g.state} ${g.pos[0].toFixed(1)},${g.pos[2].toFixed(1)}`).join('; ')} | pups ${(line()?.pups ?? []).map((p) => `${p.id} ${p.state} ${p.pos[0].toFixed(2)},${p.pos[2].toFixed(2)}`).join('; ')}`;
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const goto = async (x, z, tol = 0.08, simSec = 20) => {
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    move(x - p[0], z - p[2]);
    return false;
  }, simSec);
  D.input('move', [0, 0]);
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let lookSign = 0;
/** Turns the follow camera with the look input until it faces `target` (yaw), as a player looks back. */
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.08) break;
    D.input('look', [lookSign * Math.max(-3, Math.min(3, diff * 4)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
};
const squeak = async () => {
  await until('the squeak ready', () => (player().squeakCooldown ?? 0) <= 0, 6);
  D.input('squeak', true);
  await S.frames(3);
  D.input('squeak', false);
};
const NESTS = { pup1: [10.95, 0.012, 1.27], pup2: [8.93, 0.012, -1.3], pup3: [14.35, 0.026, -1.31], pup4: [3.4, 0.012, -1.3] };
const CLOUD = [12.1, 0.25, -0.1];

try {
  D.timeScale(2);
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M16' || m0.checkpoint !== 'cp_nests') return fail(`not M16 at cp_nests: ${m0.id} ${m0.checkpoint}`);
  await until('the pups in their nests', () => line()?.counts?.home === 4, 5);
  // A restart at cp_nests puts the men at the van at the mouth (their stop there first): both more than 6 m off (a squeak is
  // heard about 4 m off) and facing the street.
  await until('the men at the van', () => men().length === 2 && men().every((g) => flat(g.pos, pos()) > 6 && g.pos[0] > pos()[0]), 20);
  await goto(14.4, -0.25, 0.08, 10);
  await squeak();
  await until('two pups with Haru', () => (line()?.counts?.line ?? 0) >= 2, 10);
  const called = Object.values(pupsBy()).filter((p) => p.state === 'follow').map((p) => p.id);
  note(`called ${called.join(',')}: ${ctx()}`);
  if (!called.includes('pup3')) return fail(`the crate's pup did not come: ${called}`);
  // The cloud on the floor east of the nests (one staging call through the spawn API, as a sprayer's puff).
  const h = D.region('hazards', { spawn: { pos: CLOUD, radius: 0.8, life: 20 } });
  note(`cloud ${h?.spawned} at ${CLOUD}`);
  await S.waitSim(0.5);
  // West through it and out the far side (the men stand at the van, east); the line walks in behind him.
  const t0 = S.clock().t;
  await goto(13.3, -0.1, 0.12, 15);
  await goto(9.6, -0.1, 0.12, 15);
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);
  const contact = await until('a pup in the gas', () => since().find((e) => e.type === 'gas:contact' && called.includes(e.data?.actorId)), 10);
  const id = contact.data.actorId;
  // Haru stops past the cloud and looks back at it (east): the line in the haze, the gassed pup running home.
  D.input('move', [0, 0]);
  await turnTo(Math.PI / 2);
  await S.shot('m16_gas_pup_cloud');
  note(`gas contact ${JSON.stringify(contact.data)}: ${ctx()}`);
  await until(`${id} back in its nest`, () => pupsBy()[id]?.state === 'nest', 30);
  const p = pupsBy()[id];
  const d = flat(p.pos, NESTS[id]);
  note(`${id} home ${JSON.stringify(p.pos)} (${d.toFixed(3)} m from its nest): ${ctx()}`);
  if (d > 0.1) return fail(`${id} stopped ${d.toFixed(2)} m from its nest`);
  const flow = since().filter((e) => e.type === 'pups:state' && e.data?.id === id).map((e) => `${e.data.from}>${e.data.to}`);
  if (!flow.includes('follow>flee') && !flow.includes('sit>flee')) return fail(`no flee for ${id}: ${flow}`);
  if (!flow.includes('flee>nest')) return fail(`no flee>nest for ${id}: ${flow}`);
  const hud = D.ui('state').hud.pups;
  if (!hud || !(hud.nest >= 1)) return fail(`the HUD chip does not count a pup in a nest: ${JSON.stringify(hud)}`);
  if (since().some((e) => e.type === 'escort:grabbed' || e.type === 'pup_lost_van')) return fail('a pup was lost, not run home');
  await S.shot('m16_gas_pup_home');
  return { ok: true, log, summary: { pup: id, flow, nestGap: +d.toFixed(3), hud } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('move', [0, 0]);
  D.input('squeak', false);
  D.timeScale(1);
}
