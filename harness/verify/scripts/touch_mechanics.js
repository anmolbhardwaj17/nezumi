// P7-342 (Anmol: "the mechanics ... can be easily played in a phone and tablet and laptop"): every core mission mechanic's key
// moment played by real touches on a phone on its side (hasTouch + isMobile, 844x390). Page side: the body of an async function.
// One script, a list of short cases (`window.__touchMech`, the scenario picks a group). Each case loads a lab region or a
// mission at a checkpoint (staging: the load, respawns on anchors, the lab's own setup such as a rival spawn or a raft staged
// at its bank), then the rat is driven ONLY by real CDP touches (window.__realInput): the floating stick on the left half and
// the on screen buttons. For each case: the button the mechanic needs is on screen (a visible control, no gesture), a tap or
// hold of it does the thing (the game's own event), and where the step names a button the hint is drawn for touch.
// docs/MOBILE_MECHANICS.md lists the cases. Shots p7_342_<case>_<w>x<h> at the key moment.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const R = (op, ...a) => window.__realInput(op, ...a);
const T = () => D.ui('state').touch;
const hud = () => D.ui('state').hud || {};
const player = () => D.state().player;
const pos = () => player().pos;
const M = () => D.mission('state');
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const r2 = (p) => (Array.isArray(p) ? p.map((n) => +n.toFixed(2)) : +p.toFixed(2));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const anchor = (name) => D.region('anchorPos', { name });
const mark = () => D.events().at(-1)?.t ?? now();
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const acts = () => (T().buttons || []).map((b) => b.action).sort();
const where = () => (player() ? `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(r2(pos()))} ${player().mode} focus ${player().focus} | buttons ${acts().join(',')}` : 'no player');
const until = (what, fn, simSec = 10, o = {}) => S.until(what, fn, simSec, { ctx: where, ...o });
/** Key names a touch hint must never show. */
const KEYISH = /\b(Space|Shift|Ctrl|LMB|RMB|Mouse|[A-Z]\b(?! [a-z]))/;

// ---- touch helpers (the stick on finger 1, buttons on finger 5).
const STICK_R = () => (58 * T().unit) / 60;
let stickOrigin = null;
const stick = async (sx, sy, k = 0.9) => {
  if (!stickOrigin) {
    stickOrigin = [W() * 0.2, H() * 0.7];
    await R('touchStart', 1, stickOrigin[0], stickOrigin[1]);
  }
  const len = Math.hypot(sx, sy) || 1;
  const r = STICK_R() * k;
  await R('touchMove', 1, stickOrigin[0] + (sx / len) * r, stickOrigin[1] - (sy / len) * r);
};
const stickUp = async () => {
  if (!stickOrigin) return;
  stickOrigin = null;
  await R('touchEnd', 1);
};
/** The stick vector toward world (x, z) with the camera's move yaw. */
const toward = (to) => {
  const p = pos();
  const dx = to[0] - p[0];
  const dz = to[2] - p[2];
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return { x: dx * r[0] + dz * r[1], y: dx * f[0] + dz * f[1], d: Math.hypot(dx, dz) };
};
/** Walks to `pt` on the touch stick: a full push far off, a shallow one (a sneak) close in. */
const touchGoto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  for (;;) {
    const v = toward(pt);
    if (v.d <= tol || (o.until && o.until())) break;
    if (now() - t0 > (o.timeout ?? 20)) {
      await stickUp();
      throw new Error(`touch goto ${JSON.stringify(r2(pt))} timed out (${where()})`);
    }
    await stick(v.x, v.y, o.k ?? (v.d < (o.slowAt ?? 0.3) ? 0.42 : 0.9));
    await S.frames(1);
  }
  if (o.stop !== false) await stickUp();
};
const btn = (action) => (T().buttons || []).find((b) => b.action === action && b.rect);
const needBtn = async (action, sec = 4) => {
  await until(`a ${action} button on screen`, () => btn(action), sec);
  const b = btn(action);
  const [x0, y0, x1, y1] = b.rect;
  if (x0 < 0 || y0 < 0 || x1 > W() || y1 > H()) throw new Error(`the ${action} button is off screen ${b.rect}`);
  if (Math.min(x1 - x0, y1 - y0) < 44) throw new Error(`the ${action} button is under 44 px (${b.rect})`);
  return b;
};
const centre = (b) => [(b.rect[0] + b.rect[2]) / 2, (b.rect[1] + b.rect[3]) / 2];
const tapBtn = async (action, frames = 4) => {
  const b = await needBtn(action);
  const [x, y] = centre(b);
  await R('touchStart', 5, x, y);
  await S.frames(frames);
  await R('touchEnd', 5);
  await S.frames(2);
  return b;
};
/** Holds `action`'s button until `fn()` is true (or `sec` of sim), then lifts. Returns fn's value. */
const holdBtnUntil = async (action, what, fn, sec = 8) => {
  const b = await needBtn(action);
  const [x, y] = centre(b);
  await R('touchStart', 5, x, y);
  try {
    return await until(what, fn, sec);
  } finally {
    await R('touchEnd', 5);
    await S.frames(2);
  }
};
const tap = async (x, y) => {
  await R('touchStart', 9, x, y);
  await S.frames(2);
  await R('touchEnd', 9);
  await S.frames(2);
};

/** Touch is the device in use and the overlay is up in play (a first tap on the right half if needed). */
const touchOn = async () => {
  if (D.ui('state').promptDevice !== 'touch' || !T().visible) await tap(W() * 0.72, H() * 0.3);
  await until('the touch overlay in play', () => T().visible && T().mode === 'play' && D.ui('state').promptDevice === 'touch', 6);
  // The full screen offer (shown once per page on the first touch): Not now, as a player would.
  const no = document.querySelector('.fs-offer-no');
  if (no && no.getBoundingClientRect().width > 0) {
    const r = no.getBoundingClientRect();
    await tap((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  }
};
/** The hint as drawn now: drawn for touch and naming no keys. */
const hintCheck = (want) => {
  const h = hud();
  const text = h.hint || (h.tracker && h.tracker.hint) || null;
  if (text && h.hintDevice && h.hintDevice !== 'touch') throw new Error(`the hint is drawn for ${h.hintDevice}: "${text}"`);
  if (text && KEYISH.test(text.replace(/\b[A-Z][a-z]+/g, ''))) throw new Error(`the hint names a key on touch: "${text}"`);
  if (want && !(text && want.test(text))) throw new Error(`the hint reads ${JSON.stringify(text)}, want ${want}`);
  return text;
};

const leaveMission = async () => {
  const st = M().status;
  if (st === 'running' || st === 'starting' || st === 'failed' || st === 'complete') D.mission('abandon');
  await S.frames(4);
};
const lab = async (region, variant = { time: 'night', weather: 'clear' }) => {
  await stickUp();
  await leaveMission();
  await D.loadRegion(region, variant);
  await until(`${region} loaded`, () => D.state().region === region && player() && player().grounded, 20, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 30000 });
  await touchOn();
};
const mission = async (id, checkpoint) => {
  await stickUp();
  await leaveMission();
  await D.startMission(id, checkpoint ? { checkpoint } : {});
  await until(`${id} running`, () => M().status === 'running' && player(), 40, { paused: true, wallMs: 90000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 30000 });
  await until('the rat in play', () => player() && (player().grounded || player().mode === 'swim'), 10);
  for (let i = 0; i < 8 && D.ui('state').cutscene; i++) {
    D.mission('skipDialogue');
    await S.frames(10);
  }
  await touchOn();
};
// P7-347: on a phone nothing in the top right may sit on anything else: the status chips, the fight strip and the boss bar clear
// of each other, of the touch buttons and the pause button, and the bar clear of the objective card.
const PHONE_AFTER = new Set(['boss_chase', 'ally', 'boss_fight', 'final_boss', 'pepper_pellet', 'shield', 'group_combat', 'takedown']);
const topRightClear = () => {
  if (!(W() <= 640 || H() <= 500)) return;
  const live = (n) => {
    const r = n.getBoundingClientRect();
    const cs = getComputedStyle(n);
    if (r.width <= 0 || r.height <= 0 || cs.visibility === 'hidden' || Number(cs.opacity) < 0.5) return null;
    return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
  };
  const parts = [];
  document.querySelectorAll('.hud-status > *').forEach((n, i) => { const r = live(n); if (r) parts.push({ name: `chip${i}`, r }); });
  for (const [name, sel] of [['strip', '.hud-fight'], ['boss', '.hud-boss'], ['card', '.hud-tracker'], ['extra', '.hud-optional']]) {
    const n = document.querySelector(sel);
    const r = n && !n.hidden ? live(n) : null;
    if (r) parts.push({ name, r });
  }
  const btns = [];
  document.querySelectorAll('.touch-btn, .touch-pause').forEach((n) => { const r = live(n); if (r) btns.push({ name: `btn:${n.dataset.action || 'pause'}`, r }); });
  const hit = (a, b) => a.r.x0 < b.r.x1 - 1 && a.r.x1 > b.r.x0 + 1 && a.r.y0 < b.r.y1 - 1 && a.r.y1 > b.r.y0 + 1;
  const bad = [];
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) if (hit(parts[i], parts[j])) bad.push(`${parts[i].name} on ${parts[j].name}`);
    for (const b of btns) if (parts[i].name !== 'card' && parts[i].name !== 'extra' && hit(parts[i], b)) bad.push(`${parts[i].name} on ${b.name}`);
  }
  if (bad.length) throw new Error(`phone top right overlap: ${bad.join(', ')}`);
};
const shot = async (name) => {
  await S.frames(2);
  topRightClear();
  await S.shot(`p7_342_${name}_${W()}x${H()}`);
  if (PHONE_AFTER.has(name) && W() <= 640 || PHONE_AFTER.has(name) && H() <= 500) await S.shot(`p7_347_${name}_${W()}x${H()}`);
};

// ---- the cases. Each returns a short fact line for the log; a throw fails it.
const CASES = {
  async gnaw() {
    await lab('gnaw_lab');
    await S.freshStart('s_rope', 0.4);
    await until('the chew prompt on the rope', () => player().focus === 'gnaw:lab_rope', 3);
    const b = await needBtn('gnaw');
    if (hud().promptDevice !== 'touch') throw new Error(`the prompt is drawn for ${hud().promptDevice}`);
    await shot('gnaw');
    const t0 = mark();
    await holdBtnUntil('gnaw', 'the rope chewed through', () => since(t0, 'gnaw:done').some((e) => e.data.id === 'lab_rope'), 12);
    return `Chew button "${b.label}" held: gnaw:done lab_rope`;
  },

  async slow_gnaw() {
    await lab('move_course');
    D.respawn('s_gnaw');
    await until('the chew prompt over the old page', () => player().focus === 'gnaw:page_a', 5);
    await needBtn('gnaw');
    const t0 = mark();
    let taps = 0;
    for (; taps < 60 && since(t0, 'gnaw:done').length === 0; taps++) {
      const b = await needBtn('gnaw', 2);
      const [x, y] = centre(b);
      await R('touchStart', 5, x, y);
      await S.frames(18);
      if (taps === 3) await shot('slow_gnaw');
      await R('touchEnd', 5);
      await S.frames(24);
    }
    const done = since(t0, 'gnaw:done')[0];
    if (!done) throw new Error(`the page did not come free in ${taps} taps`);
    if (done.data.torn) throw new Error('slow taps tore the page');
    return `${taps} slow taps of Chew: the page came free whole`;
  },

  async carry() {
    await mission('M04', 1);
    await until('the capsule step', () => M().objective && M().objective.id === 'm04_capsule', 6).catch(() => null);
    const hint = hintCheck();
    // The capsule lies by the drain (the step's target): walk to it on the stick until the pick up prompt shows.
    const cap = M().target;
    const t0 = mark();
    note(`carry: objective ${M().objective && M().objective.id}, hint "${hint}", target ${JSON.stringify(cap && r2(cap))}`);
    if (!player().focus && cap) await touchGoto(cap, { tol: 0.12, slowAt: 0.4, until: () => !!player().focus, timeout: 20 });
    await until('a pick up prompt', () => !!player().focus && hud().prompt, 4);
    const b = await needBtn('interact');
    await shot('carry');
    await tapBtn('interact');
    await until('the capsule in the mouth', () => !!player().carrying, 3);
    const pick = since(t0, 'item:pickup')[0];
    // While carrying: what the cluster offers (the drop is the same context button where the game allows it).
    await S.frames(10);
    return `"${b.label}" tapped: item:pickup ${pick && pick.data.id}; carrying ${player().carrying}; buttons then ${acts().join(',')}`;
  },

  async deliver() {
    await mission('M04', 2);
    await until('the capsule in the mouth', () => !!player().carrying, 4);
    D.respawn('tobacco_front');
    await S.frames(20);
    await until('the drop step', () => M().objective && M().objective.id === 'm04_drop', 6).catch(() => null);
    const drop = anchor('drop_tobacco_machine');
    const cup = M().target;
    note(`deliver: objective ${M().objective && M().objective.id}, carrying ${player().carrying}, cup ${JSON.stringify(cup && r2(cup))}`);
    const t0 = mark();
    // To the coin return's spot (the carried capsule's own Drop prompt shows all the way; the cup's prompt takes over there).
    await touchGoto(drop, { tol: 0.06, slowAt: 0.3, until: () => player().focus === 'drop_tobacco', timeout: 15 });
    // Face the cup: a light push toward it (the autopilot's interact steers at it the same way).
    for (let i = 0; i < 90 && player().focus !== 'drop_tobacco' && cup; i++) {
      const v = toward(cup);
      await stick(v.x, v.y, 0.2);
      await S.frames(1);
    }
    await stickUp();
    await until('the coin return prompt', () => player().focus === 'drop_tobacco' && !!hud().prompt, 4);
    const b = await needBtn('interact');
    await shot('deliver');
    await tapBtn('interact');
    await until('the capsule delivered', () => !player().carrying && (M().done || []).includes('m04_drop'), 4);
    return `"${b.label}" at the coin return: delivered (${since(t0, 'item:drop').length} item:drop)`;
  },

  async bulky_carry() {
    await mission('M33', 2);
    await until('the ledger step', () => M().objective && /ledger/.test(M().objective.id), 8);
    hintCheck();
    const target = M().target || anchor('ledger_room');
    await touchGoto(target, { tol: 0.15, slowAt: 0.4, until: () => !!player().focus && !!hud().prompt, timeout: 20 });
    await until('the ledger prompt', () => !!hud().prompt, 4);
    const b = await needBtn('interact');
    await shot('bulky_carry');
    await tapBtn('interact');
    await until('the ledger in the mouth', () => !!player().carrying, 3);
    return `"${b.label}" tapped: carrying ${player().carrying}`;
  },

  async hide() {
    // Hide needs a human in the region (P2-043): staged as touch_controls does, the ramen kitchen with the cook by the
    // fridge and the rat by the dish rack cloth.
    await lab('ramen_kitchen');
    if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'under_fridge', route: [] } })) throw new Error('could not spawn the cook');
    D.region('cameraPlace', { feet: [-1.5, 0, 1.48], yaw: 0.25, pitch: 0.22 });
    await until('the Hide prompt', () => /^hide:/.test(player().focus || ''), 4);
    const h = { id: player().focus };
    const b = await needBtn('interact');
    await tapBtn('interact');
    await until('hidden', () => player().hidden === true, 3);
    const leave = await needBtn('interact');
    await shot('hide');
    // Tucked in a beat before coming out (as touch_controls does: the tuck in plays first).
    await S.waitSim(1);
    await tapBtn('interact');
    await until('out of the hide spot', () => player().hidden !== true, 3);
    return `"${b.label}" hides at ${h.id}; "${leave.label}" comes out`;
  },

  async heist() {
    D.mission('resetSave');
    await mission('HEISTLAB');
    await until('the pad staged', () => D.region('heist').keypads[0].code !== null, 5);
    hintCheck();
    // The entry choice: walk into vent A on the stick.
    const t0 = mark();
    const mouth = anchor('vent_a');
    await touchGoto([mouth[0], 0, mouth[2] - 0.3], { tol: 0.08 });
    await touchGoto(anchor('vent_a_in'), { tol: 0.1, until: () => since(t0, 'heist:entry').length > 0 });
    const entry = await until('heist:entry', () => since(t0, 'heist:entry')[0], 4);
    // The keypad: walk onto the code's first plate and lift the thumb (stand still).
    const pad = () => D.region('heist').keypads[0];
    const key = pad().code[0];
    const plate = pad().plates.find((p) => p.key === key);
    const t1 = mark();
    await touchGoto(plate.pos, { tol: 0.035, slowAt: 0.15, timeout: 25 });
    const dig = await until(`the pad to take ${key}`, () => since(t1).find((e) => e.type === 'keypad:digit' || e.type === 'keypad:wrong'), 3);
    await shot('keypad');
    if (dig.type !== 'keypad:digit') throw new Error(`the plate gave ${dig.type} ${JSON.stringify(dig.data)}`);
    // The drawer: the Pull button at the desk.
    const desk = anchor('desk');
    await touchGoto([desk[0], 0, desk[2] - 0.4], { tol: 0.08 });
    await touchGoto(desk, { tol: 0.05, until: () => player().focus === 'drawer:desk' });
    await until('the drawer prompt', () => player().focus === 'drawer:desk', 3);
    const t2 = mark();
    const b = await tapBtn('interact');
    await until('drawer:pull', () => since(t2, 'drawer:pull').length > 0, 2);
    return `entry ${entry.data.id} by the stick; plate ${key} by standing still: keypad:digit; drawer by "${b.label}"`;
  },

  async magnet() {
    await lab('magnet_lab');
    D.region('gadget', { owned: ['thread_line', 'bottlecap_shield', 'magnet_charm'], equipped: 'magnet_charm', upgrades: { magnet_strong: 0 } });
    D.region('magnet', { reset: true });
    await S.freshStart('pull_keys', 0.5);
    const fy = D.region('anchorYaw', { name: 'pull_keys' });
    if (player().focus !== 'magnet:keys' && typeof fy === 'number') {
      for (let i = 0; i < 90 && player().focus !== 'magnet:keys'; i++) {
        const yaw = D.region('cameraYaw');
        const dx = Math.sin(fy);
        const dz = Math.cos(fy);
        await stick(dx * -Math.cos(yaw) + dz * Math.sin(yaw), dx * Math.sin(yaw) + dz * Math.cos(yaw), 0.2);
        await S.frames(1);
      }
      await stickUp();
    }
    await until('the Pull keys prompt', () => player().focus === 'magnet:keys', 3);
    const b = await needBtn('gadget');
    await shot('magnet');
    const t0 = mark();
    await tapBtn('gadget');
    const pull = await until('magnet:pull', () => since(t0, 'magnet:pull')[0], 2);
    return `"${b.label}" (the gadget button) tapped: magnet:pull ${pull.data.id} via ${pull.data.via}`;
  },

  async ally() {
    await mission('ALLYLAB');
    await until('Ginko with her commands', () => btn('ally_hold') && btn('ally_distract'), 6);
    hintCheck();
    await shot('ally');
    const t0 = mark();
    const h = await tapBtn('ally_hold');
    const c1 = await until('ally:command hold', () => since(t0, 'ally:command').find((e) => e.data.cmd === 'hold'), 2);
    const t1 = mark();
    await tapBtn('ally_hold');
    const c2 = await until('ally:command hold again', () => since(t1, 'ally:command').find((e) => e.data.cmd === 'hold'), 2);
    return `"${h.label}" tapped: order ${c1.data.order}, then ${c2.data.order}; Distract on screen`;
  },

  async mass_escort() {
    await lab('prisoner_lab');
    D.respawn('start');
    await S.waitSim(0.4);
    D.region('prisoners', { op: 'spawn', caged: true });
    D.region('prisoners', { op: 'free' });
    await S.waitSim(1.6);
    await needBtn('squeak');
    await shot('mass_escort');
    const t0 = mark();
    await tapBtn('squeak');
    const c = await until('prisoners:called', () => since(t0, 'prisoners:called')[0], 3);
    return `Squeak tapped: ${c.data.ids.length} prisoners called`;
  },

  async takedown() {
    await lab('camp_lab');
    D.respawn('s_takedown');
    await S.waitSim(0.5);
    const p0 = pos();
    D.region('rivals', { op: 'spawn', rats: [{ id: 'stand', at: [p0[0] + 0.55, p0[1], p0[2] + 0.06], yaw: Math.PI / 2, group: 'camp', post: true }] });
    // Sneak on (the toggle: it shows lit), then creep up behind him on the stick.
    await tapBtn('sneak');
    await until('the Sneak toggle on', () => btn('sneak') && btn('sneak').on === true, 2);
    // The prompt shows from 0.8 m; the bite springs from 0.5 m (TAKEDOWN.range): creep in to 0.42 m first.
    const grunt = [p0[0] + 0.55, p0[1], p0[2] + 0.06];
    await touchGoto([p0[0] + 0.2, p0[1], p0[2] + 0.06], { tol: 0.05, k: 0.4, until: () => flat(pos(), grunt) <= 0.42 });
    await until('the Takedown prompt', () => player().focus === 'takedown:stand', 4);
    const b = await needBtn('attack');
    await shot('takedown');
    const t0 = mark();
    await tapBtn('attack');
    await until('takedown:done', () => since(t0, 'takedown:done').length > 0, 4);
    D.region('camp', { op: 'remove' });
    D.region('rivals', { op: 'remove' });
    if (btn('sneak') && btn('sneak').on) await tapBtn('sneak');
    return `Sneak toggle, then "${b.label}" (context) tapped: takedown:done`;
  },

  async shield() {
    await lab('combat_lab');
    D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });
    D.region('rivals', { op: 'remove' });
    await S.freshStart('start', 0.5);
    D.region('health', { refill: true });
    D.region('rivals', { op: 'spawn', rats: [{ id: 'g1', anchor: 'grunt_n', aware: true }] });
    await needBtn('block', 6);
    const b = await needBtn('block');
    // Hold Block: the guard comes up while the finger is on it (shot with it up), and drops after the lift.
    const [x, y] = centre(b);
    await R('touchStart', 5, x, y);
    let up = null;
    try {
      up = await until('the guard up', () => player().shield && player().shield.up, 2).catch(() => null);
      if (up) await shot('shield');
    } finally {
      await R('touchEnd', 5);
      await S.frames(2);
    }
    if (!up) throw new Error(`holding Block did not raise the guard: ${JSON.stringify(player().shield)}`);
    await until('the guard down after the lift', () => !player().shield.up, 2);
    D.region('rivals', { op: 'remove' });
    return `Block held: the guard up (${acts().join(',')})`;
  },

  async group_combat() {
    await lab('combat_lab');
    D.region('gadget', { owned: ['thread_line'], equipped: 'thread_line' });
    D.region('rivals', { op: 'remove' });
    await S.freshStart('start', 0.5);
    D.region('health', { refill: true });
    D.region('rivals', { op: 'spawn', rats: [{ id: 'a1', anchor: 'grunt_n', aware: true }, { id: 'a2', anchor: 'grunt_nw', aware: true }] });
    await needBtn('attack', 6);
    await needBtn('dodge');
    await shot('group_combat');
    const t0 = mark();
    await tapBtn('dodge');
    const dg = await until('a dodge', () => since(t0, 'player:combat').find((e) => e.data.act === 'dodge' && e.data.phase === 'start'), 2);
    await S.waitSim(0.5);
    const t1 = mark();
    await tapBtn('attack');
    const bt = await until('a bite or lunge', () => since(t1, 'player:combat').find((e) => (e.data.act === 'bite' || e.data.act === 'lunge') && e.data.phase === 'start'), 2);
    D.region('rivals', { op: 'remove' });
    return `Dodge tapped: ${dg.data.act}; Bite tapped: ${bt.data.act}`;
  },

  async pepper_pellet() {
    await lab('shiro_lab', { time: 'night', weather: 'clear' });
    D.region('throw', { op: 'stage', item: 'pepper_pellet', left: 2 });
    await S.waitSim(0.3);
    const b = await needBtn('throw', 4);
    await shot('pepper_pellet');
    const t0 = mark();
    await tapBtn('throw');
    const e = await until('a toss', () => since(t0, 'throw:event').find((x) => x.data.phase === 'toss'), 2);
    return `"${b.label}" tapped: throw:event toss ${e.data.item}, ${e.data.left} left`;
  },

  async swim_current() {
    await lab('flow_lab');
    await S.freshStart('cross_start', 0.3);
    const p0 = pos();
    const t0 = mark();
    // The stick north across the 0.4 m/s current: in the water, carried east, out on the far bank.
    let swam = false;
    for (let i = 0; i < 60 * 14; i++) {
      const v = toward([pos()[0], 0, pos()[2] + 1]);
      await stick(v.x, v.y, 0.9);
      await S.frames(1);
      if (player().mode === 'swim') {
        if (!swam) await shot('swim_current');
        swam = true;
      }
      if (swam && player().mode === 'ground' && pos()[2] > p0[2] + 0.8) break;
    }
    await stickUp();
    if (!swam) throw new Error(`never swam (${where()})`);
    const drift = pos()[0] - p0[0];
    const flow = since(t0, 'flow:enter').map((e) => e.data.id);
    if (player().mode !== 'ground') throw new Error(`not out on the far bank (${where()})`);
    return `stick only: swam across, carried ${drift.toFixed(2)} m downstream (flow ${flow.join(',')}), climbed out`;
  },

  async floating_platform() {
    await lab('flow_lab');
    D.region('rafts', { op: 'stage', id: 'ferry', end: 'a', dir: 1, dwell: 6, reset: true });
    await S.freshStart('ferry_board', 0.3);
    const t0 = mark();
    const north = () => toward([pos()[0], 0, pos()[2] + 1]);
    for (let i = 0; i < 5; i++) {
      const v = north();
      await stick(v.x, v.y, 0.9);
      await S.frames(1);
    }
    await shot('floating_platform');
    const b = await needBtn('jump');
    const [x, y] = centre(b);
    await R('touchStart', 5, x, y);
    for (let i = 0; i < 5; i++) {
      const v = north();
      await stick(v.x, v.y, 0.9);
      await S.frames(1);
    }
    await R('touchEnd', 5);
    let boarded = null;
    for (let i = 0; i < 90 && !boarded; i++) {
      const v = north();
      await stick(v.x, v.y, 0.9);
      await S.frames(1);
      boarded = since(t0, 'raft:board').find((e) => e.data.id === 'ferry') || null;
    }
    await stickUp();
    if (!boarded) throw new Error(`no raft:board (${where()})`);
    return 'Jump tapped with the stick pushed: raft:board ferry';
  },

  async gas_cycle() {
    await lab('gas_cycle_lab');
    D.region('health', { refill: true });
    D.respawn('a_west');
    await S.frames(12);
    await until('on the ground', () => player().grounded && player().mode === 'ground', 5);
    const box = (D.region('gasCycle').chambers || []).find((c) => c.id === 'chamber_a');
    const t0 = mark();
    D.region('gasCycle', { seek: 'safe', id: 'chamber_a', at: 0 });
    const start = now();
    let shotDone = false;
    for (;;) {
      const p = pos();
      if (p[0] > box.max[0] + 0.25) break;
      if (now() - start > 12) throw new Error(`the crossing took over 12 s (${where()})`);
      const v = toward([p[0] + 1, 0, (box.min[2] + box.max[2]) / 2]);
      // Past the rim: the touch sprint.
      await stick(v.x, v.y, 1.3);
      await S.frames(1);
      if (!shotDone && p[0] > box.min[0] + 0.5) {
        shotDone = true;
        await shot('gas_cycle');
      }
    }
    await stickUp();
    const hurt = since(t0, 'player:hurt').filter((e) => e.data && e.data.source === 'gas');
    if (hurt.length) throw new Error(`gas hurt on a safe phase sprint: ${hurt.length}`);
    return `stick past its rim (sprint) through the safe phase: crossed in ${(now() - start).toFixed(1)} s, no gas hurt`;
  },

  async crow_dodge() {
    await mission('M22', 2);
    await until('the bottle cap step', () => M().objective && /cap/.test(M().objective.id), 8);
    const hint = hintCheck(/dodge|Dodge/);
    const b = await needBtn('dodge', 4);
    await shot('crow_dodge');
    const t0 = mark();
    await tapBtn('dodge');
    await until('a dodge', () => since(t0, 'player:combat').find((e) => e.data.act === 'dodge' && e.data.phase === 'start'), 2);
    return `outside a fight the step's hint "${hint}" brings the "${b.label}" button; tapped: a dodge`;
  },

  async boss_chase() {
    await mission('M30', 1);
    await until('the tanks step', () => M().objective && /tank/.test(M().objective.id), 8);
    const hint = hintCheck();
    const b = await needBtn('dodge', 4);
    await shot('boss_chase');
    const t0 = mark();
    await tapBtn('dodge');
    await until('a dodge', () => since(t0, 'player:combat').find((e) => e.data.act === 'dodge' && e.data.phase === 'start'), 2);
    return `hint "${hint}"; "${b.label}" tapped: a dodge`;
  },

  async boss_fight() {
    await mission('M40', 1);
    await until('the first phase', () => M().objective && /phase1/.test(M().objective.id), 10);
    const hint = hintCheck();
    await needBtn('dodge', 6);
    await needBtn('attack', 2);
    await shot('boss_fight');
    const t0 = mark();
    await tapBtn('dodge');
    await until('a dodge', () => since(t0, 'player:combat').find((e) => e.data.act === 'dodge' && e.data.phase === 'start'), 2);
    return `hint "${hint}"; Dodge and Bite on screen, Dodge tapped`;
  },

  async final_boss() {
    await mission('M49', 1);
    await until('the first phase', () => M().objective && /phase1/.test(M().objective.id), 10);
    const hint = hintCheck();
    await needBtn('dodge', 6);
    const sq = await needBtn('squeak', 4).catch(() => null);
    await shot('final_boss');
    const t0 = mark();
    if (sq) {
      await tapBtn('squeak');
      await until('a squeak', () => since(t0, 'noise:emit').find((e) => e.data.kind === 'squeak'), 2);
    }
    const t1 = mark();
    await tapBtn('dodge');
    await until('a dodge', () => since(t1, 'player:combat').find((e) => e.data.act === 'dodge' && e.data.phase === 'start'), 2);
    return `hint "${hint}"; ${sq ? 'Squeak tapped (a squeak), ' : 'no Squeak (cooling), '}Dodge tapped`;
  },

  async cooking() {
    await leaveMission();
    await D.loadRegion('den', { time: 'night', weather: 'clear' });
    await until('the rat on the ground', () => player() && player().grounded, 10, { paused: true, wallMs: 60000 });
    await touchOn();
    const ck = () => D.ui('cooking');
    const opened = D.ui('cookingDemo', { dish: 'cheese_rind_ramen', seed: 4 });
    if (!opened || !opened.open) throw new Error('cookingDemo did not open');
    const howto = () => (document.querySelector('.cook-howto') || document.querySelector('.cook-stepline') || {}).textContent || '';
    const stage = () => document.querySelector('.cook-stage-slot');
    let judged = [];
    let shotDone = false;
    let pressedFor = null;
    for (let f = 0; f < 60 * 40; f++) {
      const s = ck();
      if (!s.open) break;
      if (s.phase === 'play' && s.step.kind === 'chop') {
        if (!shotDone) {
          shotDone = true;
          const text = howto();
          note(`cooking: how to "${text.trim()}"`);
          if (!/Tap/.test(text)) throw new Error(`the chop how to is not the touch one: "${text}"`);
          await shot('cooking');
        }
        const st = s.step;
        const m = st.markers.find((x) => x.result === null);
        const half = s.dt / 2 + 1e-6;
        if (m && m.t - st.t <= half && pressedFor !== m) {
          pressedFor = m;
          const r = stage().getBoundingClientRect();
          await R('touchStart', 6, (r.left + r.right) / 2, (r.top + r.bottom) / 2);
          await S.frames(1);
          await R('touchEnd', 6);
          continue;
        }
        judged = st.markers.map((x) => x.result);
        if (judged.every((x) => x !== null)) break;
      } else if (s.phase === 'play') break;
      await S.frames(1);
    }
    const good = judged.filter((x) => x === 'perfect' || x === 'good').length;
    if (judged.length === 0 || good < judged.length - 1) throw new Error(`chop by taps: ${JSON.stringify(judged)}`);
    return `chop by taps on the stage: ${good} of ${judged.length} good or perfect (window +/-0.11 s, the same on every device)`;
  },
};

const results = {};
const list = window.__touchMech || Object.keys(CASES);
let failed = null;
for (const name of list) {
  const fn = CASES[name];
  if (!fn) {
    results[name] = { ok: false, reason: 'no such case' };
    failed = failed || name;
    continue;
  }
  try {
    const fact = await fn();
    results[name] = { ok: true, fact };
    note(`${name}: ok, ${fact}`);
  } catch (e) {
    await stickUp().catch(() => {});
    results[name] = { ok: false, reason: String(e && e.message ? e.message : e) };
    note(`${name}: FAIL ${results[name].reason}`);
    failed = failed || name;
  }
}
const bad = Object.entries(results).filter(([, r]) => !r.ok);
return { ok: bad.length === 0, reason: bad.length ? bad.map(([n, r]) => `${n}: ${r.reason}`).join(' | ') : undefined, results, log, viewport: [W(), H()] };
