// P2-026 part 2, after a page reload (den_hub_flow.js finished M01 and went to the den). Input only for every proof:
// - the title's Continue returns to the den hub (the save is between missions);
// - Haru walks to Ginko by the hatch (move input steered at her every frame) and Talk opens the briefing card: the next job
//   M02 with its missions.json summary, its first objective and Ginko's first line word for word (P2-116 rule);
// - Mission select lists only finished missions (M01), and Replay starts M01;
// - back in the den (debug staging), Start begins M02 at the kitchen pipe (den.a_pipe_foot, a step from den.kitchen_pipe).
// Shots den_hub_ginko and den_hub_briefing (1280 x 720). Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const ms = () => D.mission('state');
const data = window.__scriptData || {};
const m02 = (data.missions || []).find((m) => m.id === 'M02');

// Move input is camera relative: each frame turns the world direction to the target into stick axes.
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
/**
 * Walks Haru toward clan member `who` (steering every frame at a point `side` m to her right, so he does not stand square
 * in front of her face) until the Talk prompt for them is up.
 */
const walkTo = async (who, name, side = 0.15) => {
  const spot = den().clan.find((c) => c.id === who);
  const t0 = S.clock().t;
  try {
    while (S.clock().t - t0 < 12) {
      const p = D.state().player.pos;
      const d = Math.hypot(spot.pos[0] - p[0], spot.pos[2] - p[2]);
      const dx = spot.pos[0] - p[0];
      const dz = spot.pos[2] + side - p[2];
      const prompt = ui().hud.prompt || '';
      if (prompt.includes(`Talk to ${name}`) && d < spot.radius) return d;
      move(dx, dz);
      await S.frames(1);
    }
  } finally {
    D.input('move', null);
  }
  return null;
};
const cardText = () => den().card.text;

try {
  // ---- Continue after the reload goes to the den hub.
  if (ui().screen !== 'title') return fail(`expected the title after the reload, got ${ui().screen}`);
  await S.uiIdle('the title to draw in');
  if (ui().title.focus !== 'continue') return fail(`title focus ${ui().title.focus}, expected continue`);
  await S.key('Enter');
  await S.until('the den hub after Continue', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  note(`Continue: region ${D.state().region}, hub ${den().active}, mission ${ms().status}`);
  if (ms().status === 'running') return fail('Continue started a mission instead of the den hub');

  // ---- Walk to Ginko with input only.
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  const d = await walkTo('ginko', 'Ginko');
  if (d === null) return fail(`Haru never got the Talk to Ginko prompt: at ${D.state().player.pos}, prompt ${ui().hud.prompt}`);
  await S.waitSim(0.4);
  note(`at Ginko: ${d.toFixed(2)} m, prompt "${ui().hud.prompt}"`);
  await S.shot('den_hub_ginko');
  await S.press('interact');
  await S.until('the briefing card', () => den().card.visible, 3, { paused: true });
  await S.uiIdle('the card to draw in');
  const card = den().card;
  note(`card: ${JSON.stringify(card.items)} text "${card.text}"`);
  if (!ui().paused) return fail('the game runs under the briefing card');
  if (card.title !== 'Kitchen After Close') return fail(`card title ${card.title}`);
  if (m02 && !cardText().includes(m02.summary)) return fail('the card does not show the missions.json summary of M02');
  const next = den().next;
  if (!next.firstObjective || !cardText().includes(next.firstObjective)) return fail(`the card does not show the first objective "${next.firstObjective}"`);
  if (next.ginko !== 'Hotaru Ramen is closed. The cook is not.' || !cardText().includes(next.ginko)) return fail(`Ginko's first line on the card: ${next.ginko}`);
  if (card.focus !== 'start') return fail(`Start is not focused: ${card.focus}`);
  // The two-shot keeps the pup nests out of its foreground (attempt 1: a nest filled the shot).
  const tc = den().talkCamera;
  note(`briefing two-shot ${JSON.stringify(tc)}`);
  if (!tc || tc.kind !== 'card' || tc.who !== 'ginko') return fail(`no briefing two-shot: ${JSON.stringify(tc)}`);
  if (tc.clutter !== 0) return fail(`a nest or pup is in the foreground of the briefing two-shot (${tc.clutter} points)`);
  // P2-148: the shot stays clear for any stop within 0.1 m of Haru's feet, so a stop a few cm off never flips it.
  if (!tc.robust) return fail(`the briefing two-shot is clear only at Haru's exact stop point (candidate ${tc.index}, stable ${tc.stable}, feet ${tc.feet})`);
  await window.__shot('den_hub_briefing');

  // ---- Mission select: only finished missions; replay M01.
  await S.key('ArrowDown');
  if (den().card.focus !== 'select') return fail(`focus ${den().card.focus}, expected select`);
  await S.key('Enter');
  await S.until('the mission select page', () => den().card.page === 'mission_select', 2, { paused: true });
  const rows = den().card.items.filter((it) => it.id.startsWith('replay_')).map((it) => it.id);
  note(`mission select: ${JSON.stringify(den().card.items)}`);
  if (JSON.stringify(rows) !== '["replay_M01"]') return fail(`mission select rows ${JSON.stringify(rows)}`);
  // Escape goes back a page (never opens the pause menu over the card), then into the list again.
  await S.key('Escape');
  await S.until('the briefing page again', () => den().card.page === 'briefing', 2, { paused: true });
  if (ui().screen === 'pause') return fail('Escape on the card opened the pause menu');
  if (den().card.focus !== 'select') await S.key('ArrowDown');
  await S.key('Enter');
  await S.until('the mission select page', () => den().card.page === 'mission_select', 2, { paused: true });
  if (den().card.focus !== 'replay_M01') return fail(`focus ${den().card.focus}`);
  const t0 = S.clock().t;
  await S.key('Enter');
  await S.until('M01 to start from Mission select', () => D.events().some((e) => e.type === 'start' && e.t >= t0 && e.data && e.data.id === 'M01'), 30, { paused: true, wallMs: 60000 });
  await S.until('M01 running', () => ms().status === 'running' && ms().id === 'M01' && ui().screen === 'play', 30, { wallMs: 60000 });
  note(`replay: ${ms().id} running, hub active ${den().active}`);
  if (den().active) return fail('the hub stayed active under the replay');
  // The hub's Talk prompt must not leak into the mission (attempt 1: "E TALK TO GINKO" stayed for all of M01).
  await S.waitSim(0.5);
  note(`M01 replay prompt: ${JSON.stringify(ui().hud.prompt)}`);
  if (ui().hud.prompt !== null) return fail(`a prompt is up at the start of the M01 replay: ${ui().hud.prompt}`);

  // ---- Back to the den (debug staging), then Start M02 with input only.
  D.mission('abandon');
  await D.ui('den', { enter: true });
  await S.until('the den hub again', () => den().active && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  if (await walkTo('ginko', 'Ginko') === null) return fail('no Talk to Ginko prompt the second time');
  await S.press('interact');
  await S.until('the briefing card', () => den().card.visible, 3, { paused: true });
  if (den().card.focus !== 'start') return fail(`focus ${den().card.focus}`);
  const t1 = S.clock().t;
  await S.key('Enter');
  await S.until('M02 to start', () => D.events().some((e) => e.type === 'start' && e.t >= t1 && e.data && e.data.id === 'M02'), 30, { paused: true, wallMs: 60000 });
  await S.until('M02 running', () => ms().status === 'running' && ms().id === 'M02' && ui().screen === 'play' && !ui().loading.visible, 30, { wallMs: 60000 });
  const p = D.state().player.pos;
  const pipe = D.region('anchorPos', { name: 'kitchen_pipe' });
  const foot = D.region('anchorPos', { name: 'a_pipe_foot' });
  const dPipe = Math.hypot(p[0] - pipe[0], p[2] - pipe[2]);
  const dFoot = Math.hypot(p[0] - foot[0], p[2] - foot[2]);
  note(`M02 start: region ${D.state().region}, feet ${p.map((v) => v.toFixed(2))}, ${dPipe.toFixed(2)} m from kitchen_pipe, ${dFoot.toFixed(2)} m from a_pipe_foot, objective "${ms().objective && ms().objective.text}"`);
  if (D.state().region !== 'den') return fail(`M02 started in ${D.state().region}`);
  if (dFoot > 0.12 || dPipe > 0.85) return fail('M02 did not start at the kitchen pipe');
  if (!ms().objective || ms().objective.text !== next.firstObjective) return fail(`M02's first objective "${ms().objective && ms().objective.text}" differs from the card "${next.firstObjective}"`);
  if (den().active) return fail('the hub stayed active in M02');
  await S.waitSim(0.5);
  note(`M02 start prompt: ${JSON.stringify(ui().hud.prompt)}`);
  if (ui().hud.prompt !== null) return fail(`a prompt is up at the start of M02: ${ui().hud.prompt}`);
  return { ok: true, log };
} catch (e) {
  D.input('move', null);
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
