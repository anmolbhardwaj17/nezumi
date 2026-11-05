// P6-012 M41 "Sirens" checks (page side: the body of an async function; lockstep). The scenario starts M41 at cp_kitchen (the
// kitchen's floor drain, under the raid: three exterminators on the east half). The rat is driven ONLY through
// window.__nezumi.debug.input (move, interact); the script reads state, events, region('escort'), region('raid'),
// region('aiState') and the mission state. Staging only: region('aiSpawn') posts one more raid exterminator (the raid's own kind,
// a chest torch, at the raid's raid_kit_wall anchor by the west wall) for the sighting check. Two modes (window.__m41Lab):
//   kobu_seen (m41_kobu_seen)  the checkpoint's load puts the scroll in the mouth and Kobu behind; the posted man faces the
//                             pair 2 m off with his torch; Haru walks toward him so Kobu follows into the beam: the man goes alert
//                             (ai:state to alert), the run raises escort_spotted with id kobu and the script's kobu_spotted, and
//                             the optional "Kobu is never spotted" reads lost (the HUD row state), and stays lost after the
//                             catch's restart at the checkpoint (the kept fact). Events quoted.
//   scroll (m41_scroll)        interact with nothing in reach drops the scroll (item:drop oath_scroll, the script's
//                             scroll_dropped and Ginko's M41_250 "The scroll is on the floor"); it lies on the tile (the raid's
//                             scroll prop, not carried, a curious sight for the men); interact at it takes it again (item:pickup
//                             oath_scroll, carrying again, the HUD chip back). Stills m41_scroll_down, m41_scroll_up.
const D = window.__nezumi.debug;
const S = window.__sim;
const MODE = String(window.__m41Lab || 'scroll');
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r2 = (n) => Math.round(n * 100) / 100;
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const missionEv = (t, type) => since(t, 'mission:event').filter((e) => e.data?.type === type);
const mark = () => D.events().at(-1)?.t ?? 0;
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const ctx = () => `rat ${JSON.stringify(pos().map(r2))} ${player().mode} carrying ${player().carrying} | kobu ${JSON.stringify(D.region('escort') && { state: D.region('escort').state, gap: D.region('escort').gap })} | ${M().status} ${M().objective?.id}`;
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const press = async (a) => {
  D.input(a, true);
  await S.frames(2);
  D.input(a, false);
  await S.frames(2);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) break;
    if (o.stopIf && o.stopIf()) break;
    if (S.clock().t - t0 > (o.timeout ?? 15)) throw new Error(`goto (${x}, ${z}) timed out: ${ctx()}`);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
};

const m0 = M();
if (m0.id !== 'M41' || m0.checkpoint !== 'cp_kitchen') return fail(`not M41 at cp_kitchen: ${m0.id} ${m0.checkpoint}`);
await until('the scroll in the mouth and Kobu behind', () => player()?.carrying === 'oath_scroll' && !!D.region('escort'), 10, { wallMs: 30000 });
note(`load: carrying ${player().carrying}, Kobu ${D.region('escort').state} gap ${D.region('escort').gap}, raid men ${JSON.stringify(D.region('raid').humans)}`);

if (MODE === 'kobu_seen') {
  // Kobu walks up behind Haru (he follows her trail), then one more raid exterminator by the west wall, torch on them.
  await goto(-1.2, 0.45, { tol: 0.08 });
  await until('Kobu close behind', () => D.region('escort').gap < 0.7 && D.region('escort').state !== 'blocked', 6);
  const spec = { id: 'm41_lab_ext', archetype: 'exterminator', at: 'raid_kit_wall', flashlight: true, route: [{ anchor: 'raid_kit_wall', wait: 300, yaw: 0.62 }] };
  if (!D.region('aiSpawn', { spec })) return fail('the lab man did not spawn');
  const t0 = mark();
  const opt0 = M().optional;
  note(`optional before: ${JSON.stringify(opt0)}`);
  if (opt0?.state !== 'open') return fail(`the optional is not open at the start: ${JSON.stringify(opt0)}`);
  // Haru walks toward him (Kobu follows into the beam) and stops 1.5 m off, in his torch.
  await goto(-1.5, 0.12, { tol: 0.08, timeout: 10, stopIf: () => missionEv(t0, 'escort_spotted').length > 0 });
  const man = () => (D.region('aiState', { id: 'm41_lab_ext' }) || [])[0];
  let lastNote = -9;
  await until('escort_spotted (Kobu seen)', () => {
    const g = man();
    if (g && S.clock().t - lastNote > 2) {
      lastNote = S.clock().t;
      note(`man ${g.state} meter ${g.meter} sees ${g.sees} blind ${g.blind} focus ${g.focus} escort ${JSON.stringify(g.escort)} at ${JSON.stringify(g.pos.map(r2))} gaze ${r2(g.yaw)}`);
    }
    return missionEv(t0, 'escort_spotted').length > 0;
  }, 20);
  const spot = missionEv(t0, 'escort_spotted')[0];
  const alert = since(t0, 'ai:state').find((e) => e.data?.to === 'alert');
  const kobuSpotted = missionEv(t0, 'kobu_spotted')[0];
  note(`events: ${JSON.stringify(alert && { t: r2(alert.t), ...alert.data })}; ${JSON.stringify({ t: r2(spot.t), ...spot.data })}; ${JSON.stringify(kobuSpotted && { t: r2(kobuSpotted.t), ...kobuSpotted.data })}`);
  if (!alert) return fail('no guard went alert');
  if (spot.data?.data?.id !== 'kobu') return fail(`escort_spotted names ${spot.data?.data?.id}, not kobu`);
  if (!kobuSpotted) return fail('the script raised no kobu_spotted');
  await until('the optional lost', () => M().optional?.state === 'lost', 3);
  note(`optional after: ${JSON.stringify(M().optional)}`);
  // The catch (or the man's chase) restarts the run at the checkpoint: the optional stays lost (a kept fact).
  const r0 = M().retries ?? 0;
  try {
    await until('the catch and the restart', () => (M().retries ?? 0) > r0 || M().status === 'retrying', 25, { wallMs: 60000 });
    await until('running again at the checkpoint', () => M().status === 'running' && D.state().player?.grounded === true, 30, { wallMs: 60000 });
    note(`after the restart: ${M().checkpoint}, optional ${JSON.stringify(M().optional)}, retries ${M().retries}`);
  } catch (e) {
    note(`no catch within 25 s (${String(e).slice(0, 120)}): optional ${JSON.stringify(M().optional)}`);
  }
  if (M().optional?.state !== 'lost') return fail(`the optional is ${M().optional?.state} after the restart (kept fact lost)`);
  return { ok: true, log, summary: { alert: alert.data, spotted: spot.data, optional: M().optional } };
}

// ---- scroll: drop it and take it again ----------------------------------------------------------------------------------------
await goto(-1.25, 0.4, { tol: 0.08 });
await S.waitSim(0.6);
const t0 = mark();
await press('interact');
await until('item:drop of the scroll', () => since(t0, 'item:drop').some((e) => e.data?.id === 'oath_scroll'), 3);
const drop = since(t0, 'item:drop').find((e) => e.data?.id === 'oath_scroll');
await until('the scroll on the floor', () => player().carrying === null, 2);
await until('the script\'s scroll_dropped', () => missionEv(t0, 'scroll_dropped').length > 0, 2);
await until('Ginko\'s M41_250', () => since(t0, 'dialogue:line').some((e) => e.data?.line === 'M41_250'), 6);
const raid = D.region('raid');
note(`dropped: ${JSON.stringify({ t: r2(drop.t), ...drop.data })}; scroll_dropped ${JSON.stringify(missionEv(t0, 'scroll_dropped')[0]?.data)}; M41_250 shown; raid scroll ${raid.scroll}; carrying ${player().carrying}`);
if (raid.scroll !== 'oath_scroll') return fail(`the lying scroll is not the raid's scroll prop (${raid.scroll})`);
D.ui('setting', { path: 'access.subtitles', value: true });
await S.shot('m41_scroll_down');
// Take it again: walk to where it lies (a step back the way it fell) and interact at it.
const at = drop.data.pos;
const t1 = mark();
for (let i = 0; i < 3 && player().carrying !== 'oath_scroll'; i++) {
  await goto(at[0], at[2] + 0.12, { tol: 0.06, timeout: 6 });
  await S.waitSim(0.3);
  await press('interact');
  await S.waitSim(0.5);
}
const pick = since(t1, 'item:pickup').find((e) => e.data?.id === 'oath_scroll');
note(`picked up: ${JSON.stringify(pick && { t: r2(pick.t), ...pick.data })}; carrying ${player().carrying}; hud ${JSON.stringify(D.ui('state').hud?.carry ?? null)}`);
if (!pick || player().carrying !== 'oath_scroll') return fail('the scroll was not taken again');
await S.shot('m41_scroll_up');
return { ok: true, log, summary: { drop: drop.data, pickup: pick.data } };
