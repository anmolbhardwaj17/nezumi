// P4-029 M24 "Thirty Years of Rain": the old cook sees the kitten, and the den scene's skip still teaches Inari Broth.
// Page-side: the body of an async function. Haru's loadout is on the save (a gadget, a pouch, two cosmetics). M24 starts at
// cp_kitten (the alley, the kitten fed: it hops out of its basket on the stoop and follows young Tetsu). Rules (VERIFY.md
// autopilot): young Tetsu is driven ONLY through debug.input; staging is only the save, the checkpoint start, forcing the lead
// and the sleep beats done (the bot run's job), skipping the end narration line by line and the scene's skip held like a
// player.
//   1 Young Tetsu (no gadget, no throw chip, nothing worn, the sepia flashback look) with the kitten out of its basket.
//   2 He sprints up the alley to the stairs: the kitten, left more than 3 m behind, mews and sits in the open. The lead beat
//     is forced done (staging) and the old cook steps out of the back door (cook_near); young Tetsu hides under the stairs.
//   3 The cook walks down the alley, sees it (ai:curious) and it bolts to its basket (kitten:state bolt, seen by cook;
//     mission:event kitten_seen). Young Tetsu stays hidden and is not caught. Shot m24_kitten_seen_bolt. Attempt 2: the
//     kitten seen or heard is no detection (0 detections, no "The cook saw!"); young Tetsu's M24_195 plays instead.
//   4 The cook goes back in (cook_gone); young Tetsu fetches the kitten from the floor under the basket; the hide beat ends
//     and the mission goes on (m24_sleep, running).
//   5 Staging: the sleep beat forced done, the end narration skipped (the optional's "never knew" is not in it); the den
//     scene M24_broth plays in the present den with Haru as the player (shot m24_kitten_seen_broth), skipped by holding
//     confirm. The mission completes; the results show the optional not done and Inari Broth unlocked; the save read back
//     has inari_broth in its dishes and M24 done, Haru's loadout untouched.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(1)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log, kitten: D.region('kitten') });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const kit = () => D.region('kitten');
const cook = () => (D.region('aiState', { id: 'cook' }) ?? [])[0] ?? null;
const cut = () => D.ui('state').cutscene;
const now = () => S.clock().t;
const camYaw = () => D.region('cameraYaw');
const evAfter = (t) => D.events().filter((e) => e.t > t);
const missionEv = (t, type) => evAfter(t).filter((e) => e.type === 'mission:event' && e.data && e.data.type === type);
const ctx = () => !player() ? `${M().status} (no player)` : `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} ${player().mode} hidden ${player().hidden} | kitten ${kit() ? `${kit().state} ${JSON.stringify(kit().pos)}` : 'none'} | cook ${cook() ? `${cook().state} ${JSON.stringify(cook().pos.map((n) => +n.toFixed(2)))}` : 'none'}`;
// A dialogue:line event's line id (the event carries it as a string).
const lineId = (e) => (e.data && (typeof e.data.line === 'string' ? e.data.line : e.data.line && e.data.line.id)) || null;
// Every dialogue line said since `since` (the event log is a ring of 600: collected on every wait, not read once at the end).
let since = Infinity;
const heard = new Set();
const collect = () => {
  for (const e of D.events()) if (e.type === 'dialogue:line' && e.t > since && lineId(e)) heard.add(lineId(e));
};
const until = (what, fn, simSec = 20, o = {}) => S.until(what, () => (collect(), fn()), simSec, { ctx, ...o });
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const near = (k, p, d) => !!k && Math.hypot(k.pos[0] - p[0], k.pos[2] - p[2]) <= d;
const goto = async (x, z, o = {}) => {
  const t0 = now();
  D.input('sprint', !!o.sprint);
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= (o.tol ?? 0.08) || (o.until && o.until())) break;
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`goto (${x}, ${z}) timed out (${ctx()})`);
    // A lead waits for the kitten (it keeps up only with a walk).
    if (o.lead && ['follow', 'sit'].includes(kit() && kit().state) && !near(kit(), p, 0.9)) D.input('move', [0, 0]);
    else move(x - p[0], z - p[2]);
    collect();
    await S.frames(1);
  }
  D.input('sprint', false);
  D.input('move', [0, 0]);
};
const SAVE = { owned: ['sunglasses', 'chain'], equipped: { eyes: 'sunglasses', neck: 'chain' }, gadgets: { owned: ['thread_line', 'pepper_pellet'], equipped: 'thread_line', pouch: 'pepper_pellet' } };

try {
  D.ui('den', { save: SAVE });
  await D.startMission('M24', { checkpoint: 2 });
  const m0 = M();
  if (m0.id !== 'M24' || m0.checkpoint !== 'cp_kitten') return fail(`not M24 at cp_kitten: ${m0.id} ${m0.checkpoint}`);
  const s0 = D.mission('save');
  if ((s0.dishes ?? []).includes('inari_broth') || (s0.missions && s0.missions.M24 && s0.missions.M24.completed)) return fail('the save already has M24 or the Inari Broth before the run');
  await until('young Tetsu on the stoop', () => player() && player().grounded && D.state().region === 'back_alley', 20);
  // 1 The flashback rat and his empty loadout; the HUD has no gadget or throw chip.
  const lo = D.region('playerLoadout');
  const hud = D.ui('state').hud;
  note(`player ${player().variant}; loadout ${JSON.stringify(lo)}; HUD gadget ${hud.gadget} throw ${hud.throwChip} locked ${hud.loadoutLocked}`);
  if (player().variant !== 'young_tetsu' || !lo.locked || lo.gadget !== null) return fail(`not young Tetsu with a locked loadout: ${player().variant} ${JSON.stringify(lo)}`);
  if (hud.gadget || hud.throwChip) return fail(`a gadget or throw chip shows on young Tetsu: ${JSON.stringify({ gadget: hud.gadget, throw: hud.throwChip })}`);
  if (D.region('flashbackLook').sepia !== true && !(D.region('flashbackLook').era === 'past')) return fail(`not the flashback look: ${JSON.stringify(D.region('flashbackLook'))}`);
  await until('the kitten out of its basket and following', () => ['follow', 'sit'].includes(kit() && kit().state), 12);
  const t0 = now();
  since = t0;
  // 2 Off the stoop and a sprint up the alley to the stairs: the kitten (a walk at most) is left more than 3 m behind, mews
  // and sits in the open. The lead beat is forced done (staging: the bot run leads it at a walk), so the cook comes out.
  await goto(5.21, -0.75, { lead: true });
  await goto(9.2, 0.15, { sprint: true, tol: 0.15 });
  await goto(11.6, 0.4, { sprint: true, tol: 0.15 });
  await until('the kitten left behind', () => kit().state === 'left', 6);
  note(`kitten left behind at ${JSON.stringify(kit().pos)} (mews ${kit().mews})`);
  D.mission('complete', { id: 'm24_follow' });
  await until('the hide objective', () => M().objective && M().objective.id === 'm24_hide', 6);
  await until('the cook out of the back door', () => missionEv(t0, 'cook_near').length > 0 && cook() !== null, 6);
  note(`cook out at ${JSON.stringify(cook().pos)}; kitten ${kit().state} at ${JSON.stringify(kit().pos)}`);
  // In under the landing to the hide spot under the stairs, alone (a story line holds the prompt: pressed until in).
  await goto(11.95, 1.08, { tol: 0.1 });
  for (let i = 0; i < 6 && player().hidden !== true; i++) {
    await until('the Hide prompt under the stairs', () => player().focus === 'hide:hide_under_stairs', 15);
    await S.press('interact', 5);
    for (let f = 0; f < 60 && player().hidden !== true; f++) await S.frames(1);
  }
  if (player().hidden !== true) return fail(`could not hide under the stairs (${ctx()})`);
  const k1 = kit();
  note(`hidden under the stairs; kitten ${k1.state} at ${JSON.stringify(k1.pos)} hidden ${k1.hidden}`);
  if (k1.hidden || k1.state === 'hide') return fail('the kitten hid with Tetsu (it should be left in the open)');
  // 3 The cook sees it: it bolts to its basket; Tetsu stays hidden.
  await until('the kitten seen and running', () => kit() && (kit().state === 'bolt' || kit().state === 'basket'), 40);
  const bolt = evAfter(t0).find((e) => e.type === 'kitten:state' && e.data.to === 'bolt');
  const curious = evAfter(t0).find((e) => e.type === 'ai:curious' && e.data.id === 'cook');
  note(`bolt ${JSON.stringify(bolt && bolt.data)}; curious ${JSON.stringify(curious && curious.data)}`);
  if (!bolt || !/seen by cook/.test(bolt.data.reason)) return fail(`no bolt seen by the cook: ${JSON.stringify(bolt && bolt.data)}`);
  if (!curious || curious.data.target !== 'kit_shiro') return fail('no ai:curious from the cook at the kitten');
  if (missionEv(t0, 'kitten_seen').length !== 1) return fail('no kitten_seen mission event');
  D.hud(false);
  await S.frames(2);
  await S.shot('m24_kitten_seen_bolt');
  D.hud(true);
  await until('the kitten in its basket', () => kit().state === 'basket', 20);
  if (!player().hidden || player().detected) return fail(`young Tetsu was found: hidden ${player().hidden} detected ${player().detected}`);
  // 4 The cook goes back in; out of hiding, the kitten fetched from under its basket; the mission goes on.
  await until('the cook back in', () => missionEv(t0, 'cook_gone').length > 0, 60);
  await S.press('interact', 5);
  await until('out of hiding', () => player().hidden !== true, 4);
  await goto(12.05, 0.45, { tol: 0.12 });
  await goto(9.2, 0.15, { tol: 0.12 });
  await goto(5.46, -0.62);
  await goto(5.46, -0.88, { tol: 0.05, until: () => ['out', 'follow', 'sit'].includes(kit().state) });
  await until('the kitten fetched and following', () => ['follow', 'sit'].includes(kit().state), 10);
  await until('the hide beat done', () => M().objective && M().objective.id === 'm24_sleep', 10);
  const cookStates = evAfter(t0).filter((e) => e.type === 'ai:state' && e.data.id === 'cook').map((e) => `${e.t.toFixed(1)} ${e.data.from}>${e.data.to} (${e.data.reason})`);
  note(`mission ${M().status} on ${M().objective.id}; detections ${M().detections ?? '-'}; cook states ${cookStates.join(', ')}; detected events ${missionEv(t0, 'detected').map((e) => e.t.toFixed(1)).join(',')}`);
  if (missionEv(t0, 'caught').length || evAfter(t0).some((e) => e.type === 'mission:event' && e.data && e.data.type === 'restart')) return fail('young Tetsu was caught');
  // P4-029 attempt 2: the kitten seen (and heard: its bell and mew as it bolts) is not young Tetsu detected. No detection, no
  // alert on him, and his own kitten seen line plays, never "The cook saw!".
  collect();
  const said1 = [...heard];
  note(`lines after the bolt: ${said1.join(',')}`);
  if ((M().detections ?? 0) !== 0 || missionEv(t0, 'detected').length) return fail(`the kitten seen counted as a detection: detections ${M().detections}, detected events ${missionEv(t0, 'detected').length} (${cookStates.join(', ')})`);
  if (said1.includes('M24_190')) return fail('"The cook saw! Hide, hide!" played for the kitten seen');
  if (!said1.includes('M24_195')) return fail(`young Tetsu's kitten seen line (M24_195) did not play: ${said1.join(',')}`);
  if (M().status !== 'running') return fail(`the mission did not go on: ${M().status}`);
  // 5 Staging: the sleep beat done (the bot run walks it), the narration skipped line by line, then the den scene.
  D.mission('complete', { id: 'm24_sleep' });
  await until('the den scene', () => {
    if (!cut().playing) D.mission('skipDialogue');
    return cut().playing && cut().id === 'M24_broth';
  }, 40);
  collect();
  const linesSaid = [...heard];
  if (linesSaid.includes('M24_230')) return fail('"The cook never knew" played though the cook saw the kitten');
  if (M().objective.id !== 'm24_broth') return fail(`the den scene plays on ${M().objective.id}, not m24_broth`);
  await until('the den loaded', () => D.state().region === 'den' && cut().shot === 'M24_broth_s1', 20);
  await S.waitSim(1.5);
  const inScene = { player: player() && player().variant, look: D.region('flashbackLook'), cast: cut().cast.rats.map((r) => r.who) };
  note(`in the den scene: ${JSON.stringify(inScene)}`);
  if (inScene.player !== 'haru') return fail(`the player in the den scene is ${inScene.player}, not Haru`);
  if (inScene.look.era !== 'present') return fail(`the den scene is not the present: ${JSON.stringify(inScene.look)}`);
  if (missionEv(t0, 'broth_scene').length !== 1) return fail('no broth_scene event');
  await S.shot('m24_kitten_seen_broth');
  D.input('ui_confirm', false);
  await S.frames(2);
  D.input('ui_confirm', true);
  await until('the skip', () => !cut().playing, 10);
  D.input('ui_confirm', false);
  const end = evAfter(t0).filter((e) => e.type === 'cutscene:end');
  if (!end.length || end.at(-1).data.id !== 'M24_broth' || end.at(-1).data.skipped !== true) return fail(`the den scene did not end skipped: ${JSON.stringify(end.map((e) => e.data))}`);
  await until('the mission complete', () => M().status === 'complete', 10);
  await until('the results', () => D.ui('state').screen === 'results', 10, { paused: true, wallMs: 10000 });
  const res = M().results ?? {};
  const s1 = D.mission('save');
  const got = { m24: s1.missions && s1.missions.M24, inari: (s1.dishes ?? []).includes('inari_broth'), unlocked: res.unlocked, optional: res.optional, loadout: { equipped: s1.cosmetics && s1.cosmetics.equipped, gadget: s1.gadgets && s1.gadgets.equipped, pouch: s1.gadgets && s1.gadgets.pouch } };
  note(`save after: ${JSON.stringify(got)}`);
  if (!got.m24 || got.m24.completed !== true) return fail(`the save has no M24 completion: ${JSON.stringify(got.m24)}`);
  if (got.m24.bestDetections !== 0) return fail(`the save counts detections for the kitten seen: ${JSON.stringify(got.m24)}`);
  if (!got.inari) return fail('skipping the den scene did not teach the Inari Broth (inari_broth)');
  if (!(res.unlocked ?? []).some((n) => /inari/i.test(n))) return fail(`the results do not list the Inari Broth: ${JSON.stringify(res.unlocked)}`);
  note(`results optional: ${JSON.stringify(res.optional)}`);
  if (!res.optional || res.optional.id !== 'kitten_unseen' || res.optional.done !== false) return fail(`the results' optional is not "not done": ${JSON.stringify(res.optional)}`);
  if ((got.m24.optionalDone ?? []).includes('kitten_unseen')) return fail('the save marks the optional done though the cook saw the kitten');
  if (got.loadout.gadget !== 'thread_line' || got.loadout.pouch !== 'pepper_pellet' || !got.loadout.equipped || got.loadout.equipped.eyes !== 'sunglasses') return fail(`Haru's loadout in the save changed: ${JSON.stringify(got.loadout)}`);
  await S.shot('m24_kitten_seen_results');
  return { ok: true, log, summary: { got, results: res } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('ui_confirm', false);
  D.input('sprint', false);
  D.input('move', [0, 0]);
}
