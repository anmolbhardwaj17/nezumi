// P5-016 the magnet charm in magnet_lab (GAME.md "Chapter 4 systems", Magnet charm). Page side: the body of an async function;
// the scenario runs in lockstep. Haru is driven ONLY through debug.input (the stick, gadget, interact). Staging: the gadget
// save (the magnet in the slot; Stronger pull off, then built for part 3), the lab reset (region('magnet', {reset})), respawns.
//   1. Keys across the trench: from the start walk to the trench's south lip facing the shelf; the Pull keys prompt; gadget:
//      magnet:pull (via clear), the start clink (noise 2.0 m where the keys lay), the keys land in the mouth (magnet:land
//      mouth, item:pickup, the land clink 2.0 m). A second press with the mouth full: player:blocked carrying.
//   2. Coins to their marked tray: the coins fly to the yellow taped tray (magnet:land drop), not the mouth.
//   3. Range: on the same line 3.4 m from the keys the press pulls nothing (player:blocked out_of_range, no magnet:pull).
//      Denki's Stronger pull built (save stage): the same press from the same spot pulls them (magnet:pull, range 4.5).
//   4. The locker's grille: in front of it, a capsule tube (8 mm) comes out through the 1 cm bars (magnet:pull via grille,
//      lands in the mouth); the second tube too; then only the big ring of keys (2.5 cm) is left and the press is refused
//      (player:blocked blocked).
// summary quotes every event per part.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mag = () => D.region('magnet');
const anchor = (name) => D.region('anchorPos', { name });
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (p) => p.map((n) => +n.toFixed(2));
const r3 = (n) => Math.round(n * 1000) / 1000;
const evs = (t0, type) => D.events().filter((e) => e.t > t0 && (!type || e.type === type));
const quote = (t0) =>
  evs(t0)
    .filter((e) => /^magnet:/.test(e.type) || e.type === 'item:pickup' || (e.type === 'player:blocked' && e.data && e.data.verb === 'magnet') || (e.type === 'noise:emit' && e.data && e.data.surface === 'metal' && e.data.kind === 'interact'))
    .map((e) => `${(e.t - t0).toFixed(2)} ${e.type} ${JSON.stringify(e.data)}`);
const why = () => `rat ${JSON.stringify(r2(pos()))} ${player().mode} focus ${player().focus} carrying ${player().carrying}`;
const until = (what, fn, simSec = 10, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const summary = {};

const stick = (dx, dz, mag2 = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag2, ((dx * f[0] + dz * f[1]) / l) * mag2]);
};
/** Walks to `pt` steering every frame. */
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.06;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = flat(p, pt);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto ${r2(pt)} timed out at ${r2(p)} (${why()})`);
    stick(pt[0] - p[0], pt[2] - p[2], d < 0.3 ? 0.4 : 1);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
};
/** Walks up to a stand spot along a line from `back` m behind it (so Haru faces the way the anchor faces), then stands still. */
const standAt = async (name, back = 0.6) => {
  const a = anchor(name);
  const yaw = D.region('anchorYaw', { name });
  const fy = typeof yaw === 'number' ? yaw : 0;
  await goto([a[0] - Math.sin(fy) * back, 0, a[2] - Math.cos(fy) * back], { tol: 0.08 });
  await goto(a, { tol: 0.04 });
  // A rat that came round a corner may still be turning: a light push along the spot's heading until he faces it (a few mm).
  const t0 = now();
  for (;;) {
    const e = Math.atan2(Math.sin(player().yaw - fy), Math.cos(player().yaw - fy));
    if (Math.abs(e) < 0.06 || now() - t0 > 1.5) break;
    stick(Math.sin(fy), Math.cos(fy), 0.12);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.4);
  note(`stood at ${name}: ${JSON.stringify(r2(pos()))} yaw ${r3(player().yaw)} (spot ${r3(fy)}), aim ${JSON.stringify(mag().aim)}; free ${JSON.stringify(mag().pullables.filter((p) => p.free).map((p) => [p.id, r2(p.at)]))}`);
};
const pressGadget = async () => {
  await S.press('gadget');
};
/** Presses gadget and waits for the pull to land (or for the refusal): returns the events since the press. */
const pull = async (label, expect) => {
  const t0 = now();
  await pressGadget();
  if (expect === 'pull') await until(`${label}: magnet:land`, () => evs(t0, 'magnet:land')[0], 2);
  else await until(`${label}: player:blocked`, () => evs(t0, 'player:blocked').find((e) => e.data.verb === 'magnet'), 1);
  await S.waitSim(0.15);
  const q = quote(t0);
  note(`${label}: ${q.join(' | ')}`);
  return { t0, q, pull: evs(t0, 'magnet:pull')[0] || null, land: evs(t0, 'magnet:land')[0] || null, blocked: evs(t0, 'player:blocked').find((e) => e.data.verb === 'magnet') || null, clinks: evs(t0, 'magnet:clink'), noises: evs(t0, 'noise:emit').filter((e) => e.data.surface === 'metal' && e.data.kind === 'interact') };
};
const checkClinks = (r, label) => {
  if (r.clinks.length !== 2 || r.clinks[0].data.phase !== 'start' || r.clinks[1].data.phase !== 'land') throw new Error(`${label}: clinks ${JSON.stringify(r.clinks.map((e) => e.data))}`);
  if (r.noises.length !== 2 || r.noises.some((n) => Math.abs(n.data.radius - 2.0) > 1e-6)) throw new Error(`${label}: noises ${JSON.stringify(r.noises.map((e) => e.data))}`);
  const flight = r3(r.clinks[1].t - r.clinks[0].t);
  if (Math.abs(flight - 0.6) > 0.04) throw new Error(`${label}: the flight took ${flight} s`);
  return flight;
};
const dropIt = async () => {
  if (!player().carrying) return;
  await S.press('interact');
  await until('the mouth empty', () => !player().carrying, 1);
};

try {
  D.input('move', [0, 0]);
  D.region('gadget', { owned: ['thread_line', 'bottlecap_shield', 'magnet_charm'], equipped: 'magnet_charm', upgrades: { magnet_strong: 0 } });
  D.region('magnet', { reset: true });
  await S.freshStart('start', 0.5);
  const m0 = mag();
  note(`magnet ${JSON.stringify({ equipped: m0.equipped, range: m0.range, charm: m0.charm })}`);
  if (!m0.equipped || m0.range !== 3 || !m0.charm.worn) throw new Error(`the magnet is not in the slot: ${JSON.stringify(m0)}`);

  // ---- 1. The keys across the trench.
  await standAt('pull_keys');
  await until('the Pull keys prompt', () => player().focus === 'magnet:keys', 2);
  const prompt = (D.ui('state').hud.prompt || '').trim();
  note(`prompt "${prompt}" focus ${player().focus}`);
  const keys = await pull('keys', 'pull');
  if (!keys.pull || keys.pull.data.id !== 'keys' || keys.pull.data.via !== 'clear') throw new Error(`keys pull ${JSON.stringify(keys.pull && keys.pull.data)}`);
  if (!keys.land || keys.land.data.to !== 'mouth' || player().carrying !== 'keys') throw new Error(`keys landed ${JSON.stringify(keys.land && keys.land.data)}, carrying ${player().carrying}`);
  const trench = anchor('pull_keys');
  const flightKeys = checkClinks(keys, 'keys');
  const full = await pull('mouth full', 'blocked');
  if (full.blocked.data.reason !== 'carrying' || full.pull) throw new Error(`a full mouth pulled: ${JSON.stringify(full.q)}`);
  summary.keys = { prompt, events: keys.q, flight: flightKeys, dist: keys.pull.data.dist, mouthFull: full.q };
  await dropIt();

  // ---- 2. The coins to their tray.
  D.region('magnet', { reset: true });
  await standAt('pull_coins', 0.7);
  await until('the Pull coins prompt', () => player().focus === 'magnet:coins', 2);
  const coins = await pull('coins', 'pull');
  if (!coins.land || coins.land.data.to !== 'drop' || player().carrying) throw new Error(`coins landed ${JSON.stringify(coins.land && coins.land.data)}, carrying ${player().carrying}`);
  const tray = anchor('tray');
  const lay = mag().pullables.find((p) => p.id === 'coins');
  await S.waitSim(0.5);
  const lay2 = mag().pullables.find((p) => p.id === 'coins');
  const off = flat(lay2.at, tray);
  note(`coins on the tray: ${JSON.stringify(lay2.at)} (${r3(off)} m from its middle; just landed ${JSON.stringify(lay.at)})`);
  if (off > 0.06 || lay2.at[1] < 0.005) throw new Error(`the coins are not on the tray: ${JSON.stringify(lay2)}`);
  checkClinks(coins, 'coins');
  summary.coins = { events: coins.q, onTray: r3(off) };

  // ---- 3. Range: 3.4 m out of reach at 3 m, in reach with Stronger pull.
  D.region('magnet', { reset: true });
  await standAt('pull_far', 0.45);
  const keysAt = mag().pullables.find((p) => p.id === 'keys').at;
  const p3 = pos();
  const yaw = player().yaw;
  const mouth = [p3[0] + Math.sin(yaw) * 0.12, p3[1] + 0.05, p3[2] + Math.cos(yaw) * 0.12];
  const dist = r3(Math.hypot(keysAt[0] - mouth[0], keysAt[1] - mouth[1], keysAt[2] - mouth[2]));
  note(`at ${JSON.stringify(r2(p3))}: mouth to keys ${dist} m, focus ${player().focus}`);
  if (dist < 3.3 || dist > 3.5) throw new Error(`stood ${dist} m from the keys, not 3.4`);
  if (player().focus === 'magnet:keys') throw new Error('the Pull prompt shows out of range');
  const far = await pull('3.4 m, 3 m range', 'blocked');
  if (far.blocked.data.reason !== 'out_of_range' || far.pull) throw new Error(`3.4 m at 3 m range: ${JSON.stringify(far.q)}`);
  D.region('gadget', { upgrades: { magnet_strong: 1 } });
  await S.waitSim(0.1);
  if (mag().range !== 4.5) throw new Error(`Stronger pull gave range ${mag().range}`);
  await until('the Pull keys prompt with Stronger pull', () => player().focus === 'magnet:keys', 1);
  const strong = await pull('3.4 m, Stronger pull', 'pull');
  if (!strong.pull || strong.pull.data.id !== 'keys' || strong.pull.data.range !== 4.5 || Math.abs(strong.pull.data.dist - 3.4) > 0.1) throw new Error(`the strong pull ${JSON.stringify(strong.pull && strong.pull.data)}`);
  if (player().carrying !== 'keys') throw new Error(`after the strong pull carrying ${player().carrying}`);
  checkClinks(strong, 'strong');
  summary.range = { dist, at3m: far.q, strong: strong.q };
  await dropIt();
  D.region('gadget', { upgrades: { magnet_strong: 0 } });

  // ---- 4. The locker's grille.
  D.region('magnet', { reset: true });
  await standAt('pull_locker', 0.6);
  await until('the Pull capsule tube prompt', () => /^magnet:tube_/.test(player().focus || ''), 2);
  const tube = await pull('tube through the grille', 'pull');
  if (!tube.pull || !/^tube_/.test(tube.pull.data.id) || tube.pull.data.via !== 'grille' || tube.pull.data.kind !== 'capsule') throw new Error(`tube pull ${JSON.stringify(tube.pull && tube.pull.data)}`);
  if (!/^tube_/.test(player().carrying || '')) throw new Error(`after the tube carrying ${player().carrying}`);
  checkClinks(tube, 'tube');
  await dropIt();
  // Back off a step so the dropped tube is not under the nose, then the second tube.
  await standAt('pull_locker', 0.6);
  const tube2 = await pull('second tube', 'pull');
  if (!tube2.pull || !/^tube_/.test(tube2.pull.data.id) || tube2.pull.data.id === tube.pull.data.id || tube2.pull.data.via !== 'grille') throw new Error(`second tube ${JSON.stringify(tube2.q)}`);
  await dropIt();
  // The big ring of keys alone behind the grille: the press is refused (it does not fit the 1 cm gaps).
  await standAt('pull_locker', 0.6);
  const ringLeft = mag().pullables.find((p) => p.id === 'key_bunch');
  if (!ringLeft.free) throw new Error('the ring of keys moved');
  const ring = await pull('big ring', 'blocked');
  if (ring.blocked.data.reason !== 'blocked' || ring.pull) throw new Error(`the ring: ${JSON.stringify(ring.q)}`);
  summary.grille = { tube: tube.q, tube2: tube2.q, ring: ring.q };
  void trench;
  return { ok: true, log, summary };
} catch (e) {
  D.input('move', [0, 0]);
  return { ok: false, reason: String((e && e.message) || e), log, summary };
}
