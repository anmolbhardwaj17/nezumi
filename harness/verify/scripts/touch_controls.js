// P7-007: touch controls on a tablet (scenario touch_controls: hasTouch + isMobile, 1024x768). Page-side script.
// Every input of the M01 opening is a real touch (CDP Input.dispatchTouchEvent through window.__realInput): a tap switches the
// prompts to touch and shows the overlay, a drag on the right half turns the camera, the floating stick on the left half walks
// Haru to the chopstick ladder and up it to the shrine (beats 1 and 2 done). No debug.input anywhere in the run.
// Then the context buttons are checked at three spots: open floor (jump, sneak, squeak, rear up only), on the ladder (Jump
// reads Leap off, no squeak or rear up) and at the cans' hide spot (a Hide button; tapped, Haru hides and it reads Leave).
// The pause button opens the pause menu, a tap on Resume closes it, and a key press hides the overlay.
// P7-295: beat 1 sprints part of the way (the stick past 1.25 of its radius), beat 2 must climb the ladder by the stick push
// (the gem never reads Hidden there and the hiding badge stays off), a long subtitle line at 1024x768 keeps 16 px or more
// clear of every button, and one fight in combat_lab is fought with touches only (stick, Dodge, Attack) until the grunt is
// beaten. Shots touch_overlay_long_line, touch_overlay_fight.
// Layout: at 1024x768 and (window.__touchViewports) every other size asked, the buttons, the stick and the pause button stay
// inside the safe window, apart from each other and off the HUD panels. Shots touch_overlay_<w>x<h>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const R = (op, ...a) => window.__realInput(op, ...a);
const T = () => D.ui('state').touch;
const P = () => D.state().player;
const M = () => D.mission('state');
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const acts = () => T().buttons.map((b) => b.action).sort();
const rectOf = (sel) => {
  const n = document.querySelector(sel);
  if (!n) return null;
  const r = n.getBoundingClientRect();
  return r.width > 0 ? r : null;
};
const tap = async (x, y, id = 9) => {
  await R('touchStart', id, x, y);
  await S.frames(2);
  await R('touchEnd', id);
  await S.frames(2);
};
const tapRect = async (r, id = 9) => tap((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, id);

/** The stick: finger 1 down on the left half, moved to give the stick vector (sx right, sy forward) at length k of its radius. */
const STICK_R = () => (58 * T().unit) / 60;
let stickOrigin = null;
const stick = async (sx, sy, k = 1.05) => {
  if (!stickOrigin) {
    stickOrigin = [W() * 0.22, H() * 0.66];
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
/** The stick vector that walks toward world (x, z) with the camera's move yaw (as the autopilot's goto). */
const toward = (to) => {
  const p = P().pos;
  const dx = to[0] - p[0];
  const dz = to[2] - p[2];
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return { x: dx * r[0] + dz * r[1], y: dx * f[0] + dz * f[1], d: Math.hypot(dx, dz) };
};

/** Layout check of the overlay against the window, the safe area and the HUD panels. */
const layoutProblems = () => {
  const t = T();
  const out = [];
  const boxes = t.buttons.map((b) => ({ name: b.action, r: b.rect })).filter((b) => b.r);
  if (t.pause) boxes.push({ name: 'pause', r: t.pause });
  const stickR = rectOf('.touch-stick');
  if (stickR) boxes.push({ name: 'stick', r: [stickR.left, stickR.top, stickR.right, stickR.bottom] });
  for (const b of boxes) {
    const [x0, y0, x1, y1] = b.r;
    if (x0 < 0 || y0 < 0 || x1 > W() || y1 > H()) out.push(`${b.name} off screen ${b.r}`);
    if (b.name !== 'stick' && Math.min(x1 - x0, y1 - y0) < 44) out.push(`${b.name} under 44 px (${Math.round(x1 - x0)}x${Math.round(y1 - y0)})`);
  }
  const hit = (a, b, m = 0) => a[0] < b[2] - m && a[2] > b[0] + m && a[1] < b[3] - m && a[3] > b[1] + m;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i].r, boxes[j].r)) out.push(`${boxes[i].name} overlaps ${boxes[j].name}`);
  // The HUD panels that stay put (the world prompt, marker and eyes move with the scene and keep off panels themselves).
  const fixed = /tracker|optional|status|chip|gem|health|hidden|save|toast|gauge|stamina|fight/i;
  const hud = (D.ui('hudOverlap').items || []).filter((i) => fixed.test(i.name) && !/prompt|marker|eye|pop/i.test(i.name));
  const sub = rectOf('.subtitle-box:not([hidden])');
  if (sub) hud.push({ name: 'subtitles', rect: [sub.left, sub.top, sub.right, sub.bottom] });
  for (const b of boxes) for (const h of hud) if (hit(b.r, h.rect, 1)) out.push(`${b.name} overlaps HUD ${h.name} ${h.rect}`);
  return out;
};

try {
  // The title on a touch device: a tap (on the art, not a row) switches the prompts; the key hint says to tap a row and the
  // one line tip names landscape and full screen.
  if (D.ui('state').screen === 'title' && !window.__touchLayoutOnly) {
    await tap(W() * 0.82, H() * 0.5);
    await S.until('touch prompts on the title', () => D.ui('state').promptDevice === 'touch', 3, { paused: true, wallMs: 6000 });
    const keys = (document.querySelector('.title-screen .menu-keys') || {}).textContent || '';
    const line = document.querySelector('.title-screen .menu-note-line');
    const tip = line && !line.hidden && /sideways/.test(line.textContent || '') ? line.textContent : null;
    note(`title: keys "${keys.trim()}", tip ${JSON.stringify(tip && tip.trim().slice(0, 90))}`);
    if (!/Tap a row/.test(keys)) return fail(`the title key hint is not the touch one: "${keys}"`);
    if (!tip) return fail('no landscape and full screen tip on the title');
    await window.__shot('touch_title');
    const no = rectOf('.fs-offer-no');
    if (no) await tap((no.left + no.right) / 2, (no.top + no.bottom) / 2);
  }
  await D.startMission('M01');
  await S.until('Haru on the ground in M01', () => P() && P().grounded && M().status === 'running' && D.ui('state').screen === 'play', 40, { wallMs: 90000 });
  await S.waitSim(0.6);
  if (T().visible && !window.__touchLayoutOnly && D.ui('state').promptDevice !== 'touch') return fail('the touch overlay shows before any touch (keyboard is the device)');

  // A first tap on the right half: touch is the device, the overlay comes up, the full screen offer may show.
  await tap(W() * 0.7, H() * 0.35);
  await S.until('the overlay after the first touch', () => T().visible && D.ui('state').promptDevice === 'touch', 3);
  note(`after first tap: promptDevice ${D.ui('state').promptDevice}, offer ${JSON.stringify(T().offer)}`);
  if (T().offer.visible) {
    const off = rectOf('.fs-offer');
    const offR = [off.left, off.top, off.right, off.bottom];
    const clash = (D.ui('hudOverlap').items || []).filter((i) => /tracker|optional|status/i.test(i.name)).map((i) => ({ name: i.name, rect: i.rect }));
    if (T().pause) clash.push({ name: 'pause', rect: T().pause });
    const hits = clash.filter((c) => offR[0] < c.rect[2] && offR[2] > c.rect[0] && offR[1] < c.rect[3] && offR[3] > c.rect[1]);
    if (hits.length) return fail(`the full screen offer overlaps ${hits.map((h) => h.name).join(', ')}`);
    await window.__shot('touch_fullscreen_offer');
    const no = rectOf('.fs-offer-no');
    if (!no) return fail('the offer shows but its Not now button has no box');
    await tap((no.left + no.right) / 2, (no.top + no.bottom) / 2);
    await S.until('the offer gone after Not now', () => !T().offer.visible, 2);
  }
  // The objective hint draws touch glyphs now.
  const hintDev = D.ui('state').hud.hintDevice;
  note(`hint device ${hintDev}`);
  if (hintDev && hintDev !== 'touch') return fail(`the objective hint is drawn for ${hintDev}, not touch`);

  // Spot 1, open floor: only what can be done here.
  const spot1 = acts();
  note(`spot 1 (open floor): ${spot1.join(', ')}`);
  if (spot1.join(',') !== 'jump,rear,sneak,squeak') return fail(`spot 1 buttons ${spot1.join(',')} (want jump, rear, sneak, squeak)`);
  let lp = layoutProblems();
  if (lp.length) return fail(`layout at ${W()}x${H()}: ${lp.join('; ')}`);
  await window.__shot(`touch_overlay_${W()}x${H()}`);
  if (window.__touchLayoutOnly) return { ok: true, log };

  // Look: a drag on the right half turns the camera.
  const yaw0 = D.region('cameraYaw');
  await R('touchStart', 2, W() * 0.62, H() * 0.45);
  for (let i = 1; i <= 8; i++) {
    await R('touchMove', 2, W() * 0.62 + i * 24, H() * 0.45);
    await S.frames(1);
  }
  await R('touchEnd', 2);
  await S.frames(3);
  const turned = Math.abs(D.region('cameraYaw') - yaw0);
  note(`drag 192 px: camera yaw moved ${turned.toFixed(2)} rad`);
  if (turned < 0.3) return fail(`a 192 px drag turned the camera only ${turned.toFixed(2)} rad`);

  // Beat 1: walk to the ladder with the stick.
  const t0 = D.clock().t;
  let objId = M().objective && M().objective.id;
  note(`objective ${objId}: ${M().objective && M().objective.text}`);
  let sawStick = false;
  // P7-306: the push the stick had on its last frame off the ladder. The game latches that direction as up when the rat grabs
  // the ladder (P2-171); beat 1's loops record it, since a loaded machine can carry the rat onto the ladder inside beat 1.
  let lastPush = [0, 1];
  // P7-295: the first stretch is a sprint: the stick pushed to 1.45 of its radius (past the 1.25 sprint ring) toward the
  // ladder. P7-306: the loop counts FRAMES (24 frames, or until 1.2 m from the ladder, or beat 1 done), not sim seconds: a
  // loaded machine ran fewer than 3 frames in 0.6 s of sim and read no sprint. sawStick is set here too, so a beat 1 that
  // finishes inside this loop still counts as a stick push; the walk below then only runs if the beat is not done yet.
  const sprint = { t: 0, stamina: 1, speed: 0, flag: 0 };
  const ts = D.clock().t;
  for (let n = 0; n < 24 && !M().done.includes('m01_move') && P().mode !== 'climb'; n++) {
    const tg = M().target;
    if (!tg) return fail('no objective target in beat 1');
    const v = toward(tg);
    if (v.d < 1.2) break;
    lastPush = [v.x, v.y];
    await stick(v.x, v.y, 1.45);
    if (T().stick.down && Math.hypot(T().stick.x, T().stick.y) > 0.3) sawStick = true;
    const tA = D.clock().t;
    const pA = P().pos;
    await S.frames(1);
    if (T().stick.sprint) sprint.flag++;
    sprint.stamina = Math.min(sprint.stamina, P().stamina);
    const dt = D.clock().t - tA;
    if (dt > 0) sprint.speed = Math.max(sprint.speed, Math.hypot(P().pos[0] - pA[0], P().pos[2] - pA[2]) / dt);
  }
  sprint.t = D.clock().t - ts;
  while (!M().done.includes('m01_move')) {
    if (D.clock().t - t0 > 40) return fail(`beat 1 not done after 40 s of sim (rat ${JSON.stringify(P().pos)}, target ${JSON.stringify(M().target)})`);
    const tg = M().target;
    if (!tg) return fail('no objective target in beat 1');
    const v = toward(tg);
    if (P().mode !== 'climb') lastPush = [v.x, v.y];
    await stick(v.x, v.y, v.d < 0.5 ? 0.7 : 1.05);
    if (T().stick.down && Math.hypot(T().stick.x, T().stick.y) > 0.3) sawStick = true;
    await S.frames(2);
  }
  if (!sawStick) return fail('the stick never read a push');
  note(`sprint: ${sprint.t.toFixed(2)} s of sim with the stick at 1.45 R, sprint read on ${sprint.flag} frames, stamina down to ${sprint.stamina.toFixed(2)}, top speed ${sprint.speed.toFixed(2)} m/s`);
  if (sprint.flag < 3) return fail(`the stick never read a sprint push (${sprint.flag} frames)`);
  if (sprint.stamina > 0.97) return fail(`a sprint push did not sprint: stamina stayed ${sprint.stamina.toFixed(2)}`);
  note(`beat 1 done at ${(D.clock().t - t0).toFixed(1)} s, rat ${JSON.stringify(P().pos.map((v) => +v.toFixed(2)))}`);

  // Beat 2: up the chopstick ladder (walk into it) to the shrine. Spot 2 is read on the ladder.
  let spot2 = null;
  const t1 = D.clock().t;
  while (!M().done.includes('m01_climb')) {
    if (D.clock().t - t1 > 40) return fail(`beat 2 not done after 40 s of sim (rat ${JSON.stringify(P().pos)} ${P().mode}, target ${JSON.stringify(M().target)})`);
    const tg = M().target;
    const v = toward(tg);
    // On the ladder the stick keeps the push it grabbed with (the game latches that direction as up, P2-171).
    if (P().mode !== 'climb') lastPush = [v.x, v.y];
    await stick(lastPush[0], lastPush[1], 1.05);
    if (P().mode === 'climb' && !spot2) {
      await S.frames(2);
      spot2 = T().buttons.map((b) => `${b.action}:${b.label}`);
      const hud = D.ui('state').hud;
      note(`spot 2 (climbing): ${spot2.join(', ')}; gem "${hud.lightLabel}" (light ${Number(hud.light).toFixed(2)}), hiding badge ${hud.hidden}`);
      // P7-295: the gem names the light (Dark, Dim, Lit, Bright), never a hiding state, and the hiding badge is off on a ladder.
      if (/hidden/i.test(hud.lightLabel || '')) return fail(`on the ladder the gem reads "${hud.lightLabel}"`);
      if (hud.hidden) return fail('on the ladder the hiding badge shows');
      await window.__shot('touch_overlay_climb');
    }
    await S.frames(2);
  }
  await stickUp();
  note(`beat 2 done at ${(D.clock().t - t1).toFixed(1)} s, rat ${JSON.stringify(P().pos.map((v) => +v.toFixed(2)))}, on ${M().objective && M().objective.id}`);
  // P7-295: the climb is the stick push into the ladder (no jump was pressed): it must have climbed.
  if (!spot2) return fail('beat 2 done without a climb frame: the stick push never climbed the ladder');
  else {
    if (!spot2.includes('jump:Leap off')) return fail(`spot 2: Jump does not read Leap off (${spot2.join(', ')})`);
    if (spot2.some((s) => /^(squeak|rear):/.test(s))) return fail(`spot 2: squeak or rear up shows on the ladder (${spot2.join(', ')})`);
  }

  // A cutscene: the overlay shows only Skip; holding it (a real touch) skips the cutscene.
  if (D.ui('cutscene', { id: 'TEST_cut' }) !== true) return fail('ui(cutscene) refused TEST_cut');
  await S.until('the cutscene with the Skip button', () => D.ui('state').cutscene.playing && T().visible && T().mode === 'cutscene' && T().skip, 6);
  if (T().buttons.length || T().pause) return fail(`in a cutscene other controls show: ${JSON.stringify(T().buttons.map((b) => b.action))} pause ${!!T().pause}`);
  const sk = T().skip;
  await R('touchStart', 5, (sk[0] + sk[2]) / 2, (sk[1] + sk[3]) / 2);
  await S.until('the hold ring filling', () => D.ui('state').cutscene.skipProgress >= 0.4 || !D.ui('state').cutscene.playing, 5);
  if (D.ui('state').cutscene.playing) await window.__shot('touch_overlay_cutscene');
  await S.until('the skip', () => !D.ui('state').cutscene.playing, 10);
  await R('touchEnd', 5);
  await S.until('play with the overlay back', () => T().visible && T().mode === 'play', 4);
  note('cutscene: only Skip showed; holding it skipped TEST_cut');

  // Spot 3: a hide spot. Hide needs an AI human in the region (P2-043), so it is staged as ui_prompts does: the ramen kitchen,
  // a cook standing by the fridge, the rat placed by the dish rack cloth.
  await D.loadRegion('ramen_kitchen', { time: 'night', weather: 'clear' });
  await S.until('the rat in the kitchen', () => D.state().region === 'ramen_kitchen' && P() && P().grounded && !D.ui('state').loading.visible, 30, { wallMs: 90000 });
  if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'under_fridge', route: [] } })) return fail('could not spawn the cook');
  D.region('cameraPlace', { feet: [-1.5, 0, 1.48], yaw: 0.25, pitch: 0.22 });
  await S.until('the Hide button', () => T().buttons.some((b) => b.slot === 'context'), 4);
  const ctx = T().buttons.find((b) => b.slot === 'context');
  note(`spot 3 (dish rack, a cook in the room): ${acts().join(', ')}; context ${ctx.action} "${ctx.label}"`);
  if (ctx.action !== 'interact' || ctx.label !== 'Hide') return fail(`spot 3 context button is ${ctx.action} "${ctx.label}", want interact Hide`);
  if (D.ui('state').hud.promptGlyph !== undefined && D.ui('state').hud.promptDevice !== 'touch') return fail(`the Hide prompt is drawn for ${D.ui('state').hud.promptDevice}`);
  lp = layoutProblems();
  if (lp.length) return fail(`layout with a context button: ${lp.join('; ')}`);
  await window.__shot('touch_overlay_hide');
  await tapRect(ctx.rect);
  await S.until('Haru hidden', () => P().hidden === true, 3);
  await S.frames(3);
  const hid = T().buttons.map((b) => `${b.action}:${b.label}`);
  note(`hidden: ${hid.join(', ')}`);
  if (hid.some((s) => /^(squeak|rear):/.test(s))) return fail(`hidden: squeak or rear up still shows (${hid.join(', ')})`);
  if (!hid.includes('interact:Leave')) return fail(`hidden: no Leave button (${hid.join(', ')})`);
  await S.waitSim(1);
  await tapRect(T().buttons.find((b) => b.action === 'interact').rect);
  await S.until('Haru out of hiding', () => P().hidden !== true, 3);

  // Pause button: the pause menu, a tap on Resume.
  await tapRect(T().pause);
  await S.until('the pause menu', () => D.ui('state').screen === 'pause' && !T().visible, 3, { paused: true });
  const resume = rectOf('.menu-shell [data-id="resume"]') || rectOf('[data-id="resume"]');
  if (!resume) return fail('no Resume row in the pause menu');
  await tap((resume.left + resume.right) / 2, (resume.top + resume.bottom) / 2);
  await S.until('play again with the overlay', () => D.ui('state').screen === 'play' && T().visible, 3, { paused: true, wallMs: 8000 });
  note('pause button: menu up, Resume tapped, overlay back');

  // P7-295: a long subtitle line at this size (Ginko's 100 character bagman line) stays clear of every button by 16 px or more.
  if (!window.__touchLayoutOnly) {
    D.ui('say', { id: 'M11_bagman' });
    await S.until('the long subtitle line', () => {
      const sb = document.querySelector('.subtitle-box:not([hidden]) .sub-text');
      return sb && (sb.textContent || '').length > 90;
    }, 6, { wallMs: 10000 });
    await S.frames(4);
    const sub = rectOf('.subtitle-box:not([hidden])');
    const sr = [sub.left, sub.top, sub.right, sub.bottom];
    const near = [];
    const boxes = T().buttons.map((b) => ({ name: b.action, r: b.rect }));
    const st = rectOf('.touch-stick');
    if (st) boxes.push({ name: 'stick', r: [st.left, st.top, st.right, st.bottom] });
    for (const b of boxes) {
      const dx = Math.max(b.r[0] - sr[2], sr[0] - b.r[2], 0);
      const dy = Math.max(b.r[1] - sr[3], sr[1] - b.r[3], 0);
      const gap = Math.hypot(dx, dy);
      near.push(`${b.name} ${gap.toFixed(0)} px`);
      if (gap < 16) return fail(`the long subtitle line is only ${gap.toFixed(1)} px from ${b.name} at ${W()}x${H()} (box ${sr.map(Math.round)}, button ${b.r.map(Math.round)})`);
    }
    note(`long line at ${W()}x${H()}: box ${sr.map(Math.round)} (${Math.round(sr[3] - sr[1])} px tall); gaps ${near.join(', ')}`);
    await window.__shot('touch_overlay_long_line');
    D.ui('say', { stop: true });
    await S.frames(3);
  }

  // P7-295: one fight with touches only (combat_lab, one grunt spawned aware): the stick faces it, Dodge rolls out of its
  // windups (pressed just before the strike), Attack bites when it is open and lunges after a roll, until it is beaten.
  if (!window.__touchLayoutOnly) {
    await stickUp();
    await D.loadRegion('combat_lab', { time: 'night', weather: 'clear' });
    await S.until('Haru in combat_lab', () => D.state().region === 'combat_lab' && P() && P().grounded && !D.ui('state').loading.visible, 30, { wallMs: 90000 });
    D.region('movePreset', { name: 'weighty' });
    D.region('health', { refill: true });
    D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_1', anchor: 'grunt_n', aware: true }] });
    await S.until('the fight buttons', () => T().buttons.some((b) => b.action === 'attack') && T().buttons.some((b) => b.action === 'dodge'), 15);
    const fightActs = acts();
    note(`fight buttons: ${fightActs.join(', ')}`);
    const press = async (action, id) => {
      const b = T().buttons.find((x) => x.action === action);
      if (!b) return false;
      await R('touchStart', id, (b.rect[0] + b.rect[2]) / 2, (b.rect[1] + b.rect[3]) / 2);
      await S.frames(1);
      await R('touchEnd', id);
      return true;
    };
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const tf = D.clock().t;
    const dodged = new Set();
    const windups = new Map();
    const lastPhase = new Map();
    const tally = { dodges: 0, attacks: 0, hits: 0 };
    const hitMark = D.events().at(-1)?.t ?? 0;
    let shot = false;
    let won = false;
    while (D.clock().t - tf < 60) {
      const p = P();
      if (p.knockedOut) break;
      const rats = (D.region('rivals') || { rats: [] }).rats;
      if (rats.length && rats.every((r) => !r.alive)) {
        won = true;
        break;
      }
      for (const r of rats) {
        if (r.phase === 'windup' && lastPhase.get(r.id) !== 'windup') windups.set(r.id, (windups.get(r.id) || 0) + 1);
        lastPhase.set(r.id, r.phase);
      }
      const c = p.combat;
      const live = rats.filter((r) => r.alive);
      const flat = (r) => Math.hypot(r.pos[0] - p.pos[0], r.pos[2] - p.pos[2]);
      const off = (r) => wrap(Math.atan2(r.pos[0] - p.pos[0], r.pos[2] - p.pos[2]) - p.yaw);
      const key = (r) => `${r.id}#${windups.get(r.id) || 0}`;
      const threat = live.find((r) => r.phase === 'windup' && r.strikeIn !== null && flat(r) < (r.attack === 'lunge' ? 1.15 : 0.7) && !dodged.has(key(r)));
      const target = threat || [...live].sort((a, b) => flat(a) - flat(b))[0];
      if (!shot && threat) {
        // The fight lesson card and the health row must sit off the buttons (P7-295: the card moves to the top right).
        const fl = layoutProblems();
        if (fl.length) return fail(`layout in the fight: ${fl.join('; ')}`);
        if (!(D.ui('hudOverlap').items || []).some((i) => i.name === 'fight')) note('fight: the lesson card is not up (or away over the rat) at the first windup');
        await window.__shot('touch_overlay_fight');
        shot = true;
      }
      if (threat && c.act === 'none' && threat.strikeIn <= (threat.attack === 'lunge' ? 0.14 : 0.12) && p.stamina > 0.01) {
        // Straight back: no stick while the roll starts.
        await stickUp();
        await press('dodge', 6);
        dodged.add(key(threat));
        tally.dodges++;
        continue;
      }
      if (c.act === 'none' && c.sinceDodge !== null && c.sinceDodge < 0.24 && !live.some((r) => r.phase === 'strike' && flat(r) < 1.3)) {
        const inFront = live.find((r) => Math.abs(off(r)) < 0.55 && flat(r) < 1.0);
        if (inFront && p.stamina >= 0.31) {
          await press('attack', 7);
          tally.attacks++;
          continue;
        }
      }
      if (target && c.act === 'none' && flat(target) < 0.22 && Math.abs(off(target)) < 0.45 && /recover|stagger|circle/.test(target.phase)) {
        await stickUp();
        await press('attack', 7);
        tally.attacks++;
        continue;
      }
      if (target && c.act === 'none' && (Math.abs(off(target)) > 0.3 || flat(target) > 0.9) && !(threat && flat(target) <= 0.9)) {
        const v = toward(target.pos);
        await stick(v.x, v.y, flat(target) > 0.9 ? 0.75 : 0.4);
      } else await stickUp();
      await S.frames(1);
    }
    await stickUp();
    tally.hits = D.events().filter((e) => e.t > hitMark && e.type === 'fight:hit' && e.data && e.data.by === 'haru' && e.data.landed).length;
    note(`fight by touch: ${won ? 'won' : 'not won'} in ${(D.clock().t - tf).toFixed(1)} s of sim, dodges ${tally.dodges}, attack taps ${tally.attacks}, hits landed ${tally.hits}, pips ${P().health && P().health.pips}`);
    if (!fightActs.includes('attack') || !fightActs.includes('dodge')) return fail(`the fight buttons are ${fightActs.join(', ')}`);
    if (tally.dodges < 1) return fail('no Dodge tap in the fight');
    if (tally.hits < 1) return fail('no Attack tap landed a hit');
    if (!won) return fail(`the touch fight was not won in 60 s of sim (knocked out ${P().knockedOut})`);
    await S.waitSim(1.5);
  }

  // Other sizes (the scenario lists them): same layout checks and a shot each.
  for (const [w, h] of window.__touchViewports || []) {
    await R('viewport', w, h);
    await S.frames(6);
    lp = layoutProblems();
    note(`at ${w}x${h}: unit ${T().unit}, ${T().buttons.length} buttons${lp.length ? `, problems ${lp.join('; ')}` : ''}`);
    if (lp.length) return fail(`layout at ${w}x${h}: ${lp.join('; ')}`);
    await window.__shot(`touch_overlay_${w}x${h}`);
  }

  // A key press hands the prompts back to the keyboard and hides the overlay.
  await R('key', 'KeyW');
  await S.until('the overlay hidden after a key', () => !T().visible && D.ui('state').promptDevice === 'keyboard', 3);
  note('a key press hid the overlay');
  return { ok: true, log };
} catch (e) {
  await stickUp().catch(() => {});
  return fail(String((e && e.message) || e));
}
