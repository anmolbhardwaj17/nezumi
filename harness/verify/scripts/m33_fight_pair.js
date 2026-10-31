// P5-014 M33 "Gonzo's Ledger": fighting is not required but possible with Denki's shield. Page side: the body of an async
// function; the scenario runs in lockstep. Rules (VERIFY.md autopilot): Haru moves only through debug.input; the staging is
// the debug start at cp_gate (the mission lends the shield: it is in the gadget slot, never staged) and the camp rats other
// than lane E's patrol pair taken out (the watch post sentry, lane W's pair, Gori), so the fight is the pair alone.
//   1. Through the junk gate by input; then a sprint at lane E's pair: they go alert and hunt (the mission's `detected`,
//      Ginko's M33_250), the fight starts.
//   2. The blocker bot (shield_lab's): it raises the shield when a rat close enough to strike has flashed red for a human's
//      reaction time (0.2 s) and keeps it up through the strike; otherwise it closes in and taps attack. It never dodges. The
//      control strip shows the Block row while the fight is on (shot m33_fight_block, the guard up).
//   3. Both grunts beaten (none left fighting): the pips left quoted (at least 1), blocks, perfect blocks, hits.
// FAILS when the pair never fights, the strip has no Block row, Haru is knocked out or ends under 1 pip, or the fight is not
// won in 90 s.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const why = () => `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(player() && r2(pos()))} ${player() && player().mode}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const since = (t, type) => D.events().filter((e) => e.t > t && e.type === type);
const mevents = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type);
const rivals = () => D.region('rivals') || { rats: [] };
const PAIR = ['fort_e_a', 'fort_e_b'];
const OTHERS = ['fort_watch', 'fort_w_a', 'fort_w_b', 'fort_gori'];
const BOT = { react: 0.2, tap: 0.12, near: 0.5, limit: 90, reach: 1.4 };
const stickTo = (to, k = 1) => {
  const p = pos();
  const yaw = D.region('cameraYaw');
  const dx = to[0] - p[0];
  const dz = to[2] - p[2];
  const l = Math.hypot(dx, dz) || 1;
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * k, ((dx * f[0] + dz * f[1]) / l) * k];
};
const clear = () => {
  D.input('move', [0, 0]);
  for (const k of ['attack', 'dodge', 'block', 'sprint', 'sneak']) D.input(k, false);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M33', { checkpoint: 1 });
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  await until('the camp spawned', () => rivals().rats.some((r) => r.id === 'fort_e_a'), 5);
  D.region('movePreset', { name: 'weighty' });
  for (const id of OTHERS) D.region('rivals', { op: 'remove', id });
  D.region('aiCones', { on: false });
  const sh0 = player().shield || {};
  summary.slot = { equipped: sh0.equipped, window: sh0.window };
  note(`shield in the slot: ${JSON.stringify(summary.slot)}; rivals ${rivals().rats.map((r) => r.id).join(',')}`);
  if (!sh0.equipped) return fail('the mission did not put the shield in the gadget slot');
  const t0 = now() - 1e-6;

  // ---- 1. Through the gate, then a sprint at the pair.
  for (let i = 0; i < 240 && Math.hypot(pos()[0] + 0.55, pos()[2] + 16.36) > 0.04; i++) {
    D.input('move', stickTo([-0.55, 0, -16.36], 0.6));
    await S.frames(1);
  }
  for (let i = 0; i < 900 && !(player().mode === 'ground' && pos()[2] < -16.78); i++) {
    D.input('move', stickTo([-0.55, 0, -17.2], 0.6));
    await S.frames(1);
  }
  clear();
  const tf = now() - 1e-6;
  const hunting = () => since(tf, 'fight:start').length > 0 || rivals().rats.some((r) => PAIR.includes(r.id) && (r.mode === 'hunt' || r.phase !== 'idle'));
  for (let i = 0; i < 600 && !hunting(); i++) {
    const lead = rivals().rats.find((r) => r.id === 'fort_e_a');
    D.input('sprint', true);
    D.input('move', lead && flat(lead.pos, pos()) > 0.6 ? stickTo(lead.pos) : [0, 0]);
    await S.frames(1);
  }
  clear();
  if (!hunting()) return fail('the pair never went for Haru after a sprint at them');
  note(`the pair hunts: ${rivals().rats.map((r) => `${r.id} ${r.mode}/${r.phase}`).join(', ')}; detected ${mevents(t0, 'detected').length}`);

  // ---- 2. The blocker bot.
  const ts = now();
  const seen = new Map();
  let lastTap = -9;
  let tapDown = false;
  let blockFor = null;
  let pipsLow = 99;
  let out = null;
  let blockShot = false;
  let stripRows = null;
  for (;;) {
    const p = player();
    const rs = rivals().rats.filter((r) => PAIR.includes(r.id));
    const live = rs.filter((r) => r.alive && r.mode !== 'flee' && r.mode !== 'gone');
    const t = now();
    if (p.health) pipsLow = Math.min(pipsLow, p.health.pips);
    if (live.length === 0 || since(tf, 'fight:end').some((e) => e.data.outcome === 'won')) {
      out = 'won';
      break;
    }
    if (p.knockedOut || since(tf, 'player:knockout').length > 0 || M().status !== 'running') {
      out = 'knocked out';
      break;
    }
    if (t - ts > BOT.limit) {
      out = `still fighting after ${BOT.limit} s`;
      break;
    }
    for (const r of rs) {
      if (r.phase === 'windup' && r.flash && r.flash.kind === 'telegraph') {
        if (!seen.has(r.id)) seen.set(r.id, t);
      } else if (r.phase !== 'strike') seen.delete(r.id);
    }
    if (blockFor) {
      const r = rs.find((x) => x.id === blockFor);
      if (!r || !r.alive || (r.phase !== 'windup' && r.phase !== 'strike')) blockFor = null;
    }
    if (!blockFor) {
      const flashing = live.filter((r) => seen.has(r.id) && t - seen.get(r.id) >= BOT.react && flat(r.pos, p.pos) < BOT.reach);
      if (flashing.length > 0) blockFor = flashing[0].id;
    }
    if (blockFor) {
      const r = rs.find((x) => x.id === blockFor);
      D.input('attack', false);
      tapDown = false;
      D.input('block', true);
      const off = Math.abs(wrap(Math.atan2(r.pos[0] - p.pos[0], r.pos[2] - p.pos[2]) - p.yaw));
      D.input('move', off > 0.45 ? stickTo(r.pos, 0.3) : [0, 0]);
      const fh = (D.ui('state').hud || {}).fight || {};
      if (!blockShot && p.shield && p.shield.up && fh.strip) {
        blockShot = true;
        stripRows = fh.strip;
        await S.shot('m33_fight_block');
      }
    } else {
      D.input('block', false);
      const near = [...live].sort((a, b) => flat(a.pos, p.pos) - flat(b.pos, p.pos))[0];
      D.input('move', near && flat(near.pos, p.pos) > BOT.near ? stickTo(near.pos) : [0, 0]);
      if (tapDown) {
        D.input('attack', false);
        tapDown = false;
      } else if (t - lastTap >= BOT.tap) {
        D.input('attack', true);
        tapDown = true;
        lastTap = t;
      }
    }
    await S.frames(1);
  }
  clear();
  await S.waitSim(0.6);
  const p = player();
  const ev = (type) => since(tf, type);
  const shield = ev('player:shield');
  summary.fight = {
    outcome: out,
    sim: +(now() - ts).toFixed(2),
    pips: out === 'knocked out' ? 0 : p.health ? p.health.pips : null,
    max: p.health ? p.health.max : null,
    pipsLow: pipsLow === 99 ? null : pipsLow,
    blocks: shield.filter((e) => e.data.phase === 'block').length,
    perfects: shield.filter((e) => e.data.phase === 'perfect').length,
    hits: ev('fight:hit').filter((e) => e.data.by === 'haru' && e.data.landed).length,
    hurt: ev('player:hurt').map((e) => e.data.source),
    end: ev('fight:end').map((e) => e.data.outcome),
    rats: rivals().rats.filter((r) => PAIR.includes(r.id)).map((r) => `${r.id} ${r.mode} alive ${r.alive} health ${r.health}`),
    strip: stripRows,
    detected: mevents(t0, 'detected').length,
    lines: since(t0, 'dialogue:line').map((e) => e.data.line),
  };
  note(`fight ${JSON.stringify(summary.fight)}`);
  await S.shot('m33_fight_after');
  if (!blockShot) return fail('the shield never went up with the control strip on (no Block row shot)');
  if (!((stripRows && stripRows.rows) || []).some((r) => r.id === 'block')) return fail(`the control strip has no Block row: ${JSON.stringify(stripRows)}`);
  if (out !== 'won') return fail(`the fight ended ${out}`);
  if ((summary.fight.pips ?? 0) < 1) return fail(`won on ${summary.fight.pips} pips`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
