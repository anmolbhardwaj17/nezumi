// P7-336: the touch controls under repeated, real (CDP) touches on a phone on its side (scenario touch_repeat: hasTouch +
// isMobile, 844x390, the built game). Anmol: "it works, but sometimes it doesn't". Every sequence runs several times:
//  A. drag the stick, lift, drag again (finger ids reused and changed): the rat moves, the base sits under the first touch,
//     the knob under the thumb, and after the lift the stick reads 0 and rests at the bottom left (never the top left).
//  B. drag on the right half: the camera turns, every time.
//  C. two fingers at once (stick and look, in both orders), lift one, the other still works; a finger id that was the stick
//     comes back as the look.
//  D. a second thumb on the left while the stick is held is ignored; when the first lifts, the second takes the stick
//     (the base under it, not where the first one started).
//  E. the window changes mid drag (phone to tablet size, then upright: the rotate card, then back): the finger still held
//     takes the stick again once play shows, and a new drag works.
//  F. a dialogue caption on screen: drags work through it (also one that starts on the caption box).
//  G. a chapter card: a finger put down on the card and held until the card goes takes the stick when moved.
//  H. a lost lift (a pointerup that never reaches the overlay) does not leave a stale stick that eats the next thumb.
//  I. a pinch and a double tap do not zoom the page (visualViewport.scale stays 1).
// Shots touch_repeat_stick, touch_repeat_two_fingers.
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
const STICK_R = () => (58 * T().unit) / 60;
const center = (sel) => {
  const n = document.querySelector(sel);
  if (!n) return null;
  const r = n.getBoundingClientRect();
  return r.width > 0 ? [(r.left + r.right) / 2, (r.top + r.bottom) / 2] : null;
};
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const tap = async (x, y, id = 9) => {
  await R('touchStart', id, x, y);
  await S.frames(2);
  await R('touchEnd', id);
  await S.frames(2);
};
const yaw = () => D.region('cameraYaw');
const yawDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** The stick vector (screen) that walks toward world (x, z) with the camera's yaw. */
const toward = (to) => {
  const p = P().pos;
  const dx = to[0] - p[0];
  const dz = to[2] - p[2];
  const y = yaw();
  const f = [Math.sin(y), Math.cos(y)];
  const r = [-Math.cos(y), Math.sin(y)];
  const sx = dx * r[0] + dz * r[1];
  const sy = dx * f[0] + dz * f[1];
  const l = Math.hypot(sx, sy);
  // At (or on top of) the target: away from it, so the push still walks.
  if (l < 0.4) return l > 1e-3 ? [-sx / l, -sy / l] : [0, -1];
  return [sx / l, sy / l];
};
/** Somewhere to walk: the objective target, else straight ahead. */
const walkDir = () => (M().target ? toward(M().target) : [0, 1]);

/** The rat's start spot in M01 (open floor, the ladder ahead): every walk starts there, so no round walks into a wall. */
let homeSpot = null;
const home = async () => {
  if (!homeSpot) return;
  D.region('cameraPlace', { feet: homeSpot.feet, yaw: homeSpot.yaw, pitch: 0.2 });
  await S.frames(2);
};

/** Finger `id` down at (x, y) on the left half, pushed to `k` of the radius toward the objective for `n` frames. */
const stickRound = async (label, id, x, y, { k = 0.9, n = 14, lift = true, fresh = true } = {}) => {
  await home();
  if (fresh) {
    await R('touchStart', id, x, y);
    await S.frames(2);
    const b = center('.touch-stick');
    if (!T().stick.down) return `${label}: the stick is not down after a touch at ${x.toFixed(0)},${y.toFixed(0)}`;
    if (!b || far(b, [x, y]) > 3) return `${label}: the stick base is at ${b && b.map(Math.round)}, not under the touch ${[x, y].map(Math.round)}`;
  }
  const p0 = P().pos;
  let thumb = [x, y];
  for (let i = 0; i < n; i++) {
    const [sx, sy] = walkDir();
    const r = STICK_R() * k;
    thumb = [x + sx * r, y - sy * r];
    await R('touchMove', id, thumb[0], thumb[1]);
    await S.frames(1);
  }
  const t = T().stick;
  const kn = center('.touch-stick-knob');
  const p1 = P().pos;
  const moved = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
  if (!t.down || Math.hypot(t.x, t.y) < 0.5) return `${label}: the stick reads ${JSON.stringify(t)} while pushed`;
  if (!kn || far(kn, thumb) > 3) return `${label}: the knob is at ${kn && kn.map(Math.round)}, not under the thumb ${thumb.map(Math.round)}`;
  if (moved < 0.03 && P().mode !== 'climb') return `${label}: the rat moved only ${moved.toFixed(3)} m in ${n} frames of stick push`;
  if (lift) {
    await R('touchEnd', id);
    await S.frames(2);
    const t2 = T().stick;
    const b2 = center('.touch-stick');
    if (t2.down || t2.x !== 0 || t2.y !== 0) return `${label}: the stick still reads ${JSON.stringify(t2)} after the lift`;
    if (!b2 || b2[1] < H() * 0.45) return `${label}: the resting stick is at ${b2 && b2.map(Math.round)} (want the bottom left)`;
  }
  return { moved };
};

/** Finger `id` dragged `dx` px on the right half: the camera turns. */
const lookRound = async (label, id, x, y, dx, { lift = true, fresh = true } = {}) => {
  const y0 = yaw();
  if (fresh) {
    await R('touchStart', id, x, y);
    await S.frames(1);
  }
  for (let i = 1; i <= 8; i++) {
    await R('touchMove', id, x + (dx * i) / 8, y);
    await S.frames(1);
  }
  if (lift) {
    await R('touchEnd', id);
    await S.frames(2);
  }
  const turned = yawDiff(yaw(), y0);
  if (turned < 0.25) return `${label}: a ${dx} px drag turned the camera only ${turned.toFixed(2)} rad (look ${T().look})`;
  return { turned };
};

const play = async () => {
  await S.until('play with the touch overlay', () => D.ui('state').screen === 'play' && T().visible && T().mode === 'play', 20, { wallMs: 30000 });
};

// Every pointer down, lift and cancel, for the failure message.
const pev = [];
for (const t of ['pointerdown', 'pointerup', 'pointercancel']) window.addEventListener(t, (e) => { pev.push(`${t.slice(7)}#${e.pointerId}`); if (pev.length > 40) pev.shift(); }, true);
try {
  await D.startMission('M01');
  await S.until('Haru on the ground in M01', () => P() && P().grounded && M().status === 'running' && D.ui('state').screen === 'play', 40, { wallMs: 90000 });
  await S.waitSim(0.6);
  homeSpot = { feet: P().pos.slice(), yaw: yaw() };
  await tap(W() * 0.7, H() * 0.35);
  await S.until('the overlay after the first touch', () => T().visible && D.ui('state').promptDevice === 'touch', 3);
  if (T().offer && T().offer.visible) {
    const no = center('.fs-offer-no');
    if (no) await tap(no[0], no[1]);
  }
  let r;
  const stats = { stick: 0, look: 0, moved: [], turned: [] };
  const ok = (x) => {
    if (typeof x === 'string') throw new Error(x);
    if (x.moved !== undefined) (stats.stick++, stats.moved.push(Math.round(x.moved * 100) / 100));
    if (x.turned !== undefined) (stats.look++, stats.turned.push(Math.round(x.turned * 100) / 100));
    return x;
  };

  // Nothing over the play area takes a touch before the overlay: every point of a grid hits the touch controls.
  const stray = [];
  for (let gx = 0.05; gx < 1; gx += 0.15) {
    for (let gy = 0.08; gy < 1; gy += 0.14) {
      const n = document.elementFromPoint(W() * gx, H() * gy);
      if (!n || !n.closest('.touch-controls')) stray.push(`${Math.round(W() * gx)},${Math.round(H() * gy)}: ${n ? n.className || n.tagName : 'none'}`);
    }
  }
  note(`grid: ${stray.length ? `taken by other layers at ${stray.join('; ')}` : 'every point reaches the touch controls'}`);
  if (stray.length) return fail(`layers over the play area take touches: ${stray.join('; ')}`);

  // A. drag, lift, drag again: five rounds, ids reused and changed, different spots on the left half.
  const spots = [[0.2, 0.6], [0.3, 0.5], [0.15, 0.75], [0.35, 0.4], [0.22, 0.66]];
  const ids = [1, 1, 3, 1, 5];
  for (let i = 0; i < spots.length; i++) {
    ok(await stickRound(`A${i + 1}`, ids[i], W() * spots[i][0], H() * spots[i][1]));
    if (i === 1) {
      await R('touchStart', 1, W() * 0.25, H() * 0.6);
      await S.frames(2);
      await R('touchMove', 1, W() * 0.25, H() * 0.6 - STICK_R() * 0.9);
      await S.frames(2);
      await window.__shot('touch_repeat_stick');
      await R('touchEnd', 1);
      await S.frames(2);
    }
  }
  note(`A: ${stats.stick} stick rounds ok`);

  // B. look drags: four rounds, a finger id that was the stick comes back as the look.
  const lids = [2, 2, 4, 1];
  for (let i = 0; i < lids.length; i++) ok(await lookRound(`B${i + 1}`, lids[i], W() * (0.6 + 0.05 * (i % 2)), H() * (0.3 + 0.1 * i), i % 2 ? -160 : 160));
  note(`B: ${stats.look} look rounds ok`);

  // C. two fingers at once, three rounds in both orders.
  for (let i = 0; i < 3; i++) {
    const [sid, lid] = i === 1 ? [2, 1] : [1, 2];
    const sx = W() * 0.22;
    const sy = H() * 0.62;
    await home();
    if (i === 2) {
      await R('touchStart', lid, W() * 0.65, H() * 0.4);
      await S.frames(1);
      await R('touchStart', sid, sx, sy);
    } else {
      await R('touchStart', sid, sx, sy);
      await S.frames(1);
      await R('touchStart', lid, W() * 0.65, H() * 0.4);
    }
    await S.frames(2);
    const b = center('.touch-stick');
    if (!T().stick.down || !T().look) throw new Error(`C${i + 1}: two fingers down but stick ${T().stick.down}, look ${T().look}`);
    if (far(b, [sx, sy]) > 3) throw new Error(`C${i + 1}: the stick base is at ${b.map(Math.round)}, not under ${[sx, sy].map(Math.round)}`);
    // Both move in the same frames.
    const y0 = yaw();
    const p0 = P().pos;
    for (let f = 1; f <= 10; f++) {
      const [vx, vy] = walkDir();
      await R('touchMove', sid, sx + vx * STICK_R() * 0.9, sy - vy * STICK_R() * 0.9);
      await R('touchMove', lid, W() * 0.65 + f * 14 * (i % 2 ? -1 : 1), H() * 0.4);
      await S.frames(1);
    }
    const turned = yawDiff(yaw(), y0);
    const moved = Math.hypot(P().pos[0] - p0[0], P().pos[2] - p0[2]);
    note(`C${i + 1}: both at once: turned ${turned.toFixed(2)} rad, moved ${moved.toFixed(2)} m`);
    if (turned < 0.2) throw new Error(`C${i + 1}: the look turned only ${turned.toFixed(2)} rad while the stick was held`);
    if (moved < 0.03 && P().mode !== 'climb') throw new Error(`C${i + 1}: the rat moved only ${moved.toFixed(3)} m while looking (mode ${P().mode}, stick ${JSON.stringify(T().stick)}, target ${JSON.stringify(M().target)}, rat ${JSON.stringify(P().pos)})`);
    if (i % 2 === 0) {
      // Lift the look; the stick goes on.
      await R('touchEnd', lid);
      await S.frames(2);
      if (T().look) throw new Error(`C${i + 1}: look still held after its finger lifted (events ${pev.slice(-8).join(' ')})`);
      ok(await stickRound(`C${i + 1} stick after the look lifted`, sid, sx, sy, { fresh: false }));
    } else {
      // Lift the stick; the look goes on.
      await R('touchEnd', sid);
      await S.frames(2);
      if (T().stick.down) throw new Error(`C${i + 1}: the stick still down after its finger lifted`);
      ok(await lookRound(`C${i + 1} look after the stick lifted`, lid, W() * 0.65 + 140 * -1, H() * 0.4, 160, { fresh: false }));
    }
  }
  await window.__shot('touch_repeat_two_fingers').catch(() => {});
  note('C: two finger rounds ok');

  // D. a second thumb on the left half while the stick is held: ignored; when the first lifts the second takes it.
  for (let i = 0; i < 2; i++) {
    await R('touchStart', 1, W() * 0.2, H() * 0.65);
    await S.frames(2);
    await R('touchStart', 3, W() * 0.32, H() * 0.45);
    await S.frames(2);
    const b = center('.touch-stick');
    if (far(b, [W() * 0.2, H() * 0.65]) > 3) throw new Error(`D${i + 1}: a second thumb moved the stick base to ${b.map(Math.round)}`);
    await R('touchEnd', 1);
    await S.frames(2);
    ok(await stickRound(`D${i + 1} second thumb after the first lifted`, 3, W() * 0.32, H() * 0.45, { fresh: false }));
  }
  note('D: second thumb rounds ok');

  // E. the window changes mid drag.
  for (let i = 0; i < 2; i++) {
    const e0 = [W() * 0.2, H() * 0.6];
    await R('touchStart', 1, e0[0], e0[1]);
    await S.frames(2);
    await R('viewport', 1180, 820);
    await S.frames(4);
    ok(await stickRound(`E${i + 1} tablet size, finger held`, 1, e0[0], e0[1], { fresh: false }));
    await R('viewport', 844, 390);
    await S.frames(4);
    ok(await stickRound(`E${i + 1} back to the phone`, 2, W() * 0.25, H() * 0.6));
    // Upright: the rotate card stops play; the finger stays down through it.
    await R('touchStart', 1, 100, 250);
    await S.frames(2);
    await R('viewport', 390, 844);
    await S.until('the rotate card', () => D.ui('state').rotatePrompt === true || D.ui('state').rotatePrompt?.visible === true, 3, { paused: true, wallMs: 6000 }).catch(() => null);
    await S.frames(3);
    await R('viewport', 844, 390);
    await S.frames(4);
    await play();
    // The held finger takes the stick when it moves (from where it is now).
    ok(await stickRound(`E${i + 1} held through the rotate card`, 1, 100, 250, { fresh: false }));
    ok(await stickRound(`E${i + 1} new drag after the rotate card`, 4, W() * 0.2, H() * 0.6));
  }
  note('E: window changes ok');

  // F. a dialogue caption on screen.
  D.ui('say', { id: 'M11_bagman' });
  await S.until('the caption', () => {
    const sb = document.querySelector('.subtitle-box:not([hidden]) .sub-text');
    return sb && (sb.textContent || '').length > 20;
  }, 6, { wallMs: 10000 });
  await S.frames(3);
  for (let i = 0; i < 2; i++) {
    ok(await stickRound(`F${i + 1} stick under a caption`, 1, W() * 0.2, H() * 0.6));
    ok(await lookRound(`F${i + 1} look under a caption`, 2, W() * 0.6, H() * 0.35, 160));
  }
  const sub = document.querySelector('.subtitle-box:not([hidden])');
  if (sub) {
    const sr = sub.getBoundingClientRect();
    const sx = Math.max(sr.left + 8, Math.min(W() * 0.45, sr.right - 8));
    const sy = (sr.top + sr.bottom) / 2;
    if (sx < W() / 2) ok(await stickRound('F3 stick from the caption box', 1, sx, sy));
    else ok(await lookRound('F3 look from the caption box', 2, sx, sy, -160));
  }
  D.ui('say', { stop: true });
  note('F: caption rounds ok');

  // G. a chapter card: a finger put down on it and held until it goes.
  for (let i = 0; i < 2; i++) {
    D.ui('chapterCard', { chapter: 1 });
    await S.until('the chapter card', () => D.ui('state').screen === 'chapterCard', 3, { paused: true, wallMs: 6000 });
    await R('touchStart', 1, W() * 0.2, H() * 0.6);
    await S.until('the card gone', () => D.ui('state').screen === 'play', 30, { paused: true, wallMs: 40000 });
    await play();
    await S.frames(3);
    ok(await stickRound(`G${i + 1} finger held through the card`, 1, W() * 0.2, H() * 0.6, { fresh: false }));
    ok(await stickRound(`G${i + 1} new drag after the card`, 2, W() * 0.25, H() * 0.55));
  }
  note('G: chapter card rounds ok');

  // H. a lift the overlay never hears (it lands on another layer): no stale stick eats the next thumb.
  for (let i = 0; i < 2; i++) {
    await R('touchStart', 1, W() * 0.2, H() * 0.6);
    await S.frames(2);
    // Stage: a page layer over the overlay takes the lift (a menu or offer that opens under the thumb).
    const cover = document.createElement('div');
    cover.style.cssText = 'position:fixed;inset:0;z-index:9999;pointer-events:auto;touch-action:none';
    cover.addEventListener('pointerup', (e) => e.stopPropagation());
    document.body.append(cover);
    try {
      document.querySelector('.touch-controls')?.releasePointerCapture?.(1);
    } catch {
      /* not captured */
    }
    await R('touchEnd', 1);
    await S.frames(2);
    cover.remove();
    ok(await stickRound(`H${i + 1} after a lost lift`, 1, W() * 0.3, H() * 0.5));
  }
  note('H: lost lift rounds ok');

  // I. no page zoom from a pinch or a double tap.
  await R('pinch', W() * 0.5, H() * 0.5, 2);
  await S.frames(10);
  const sc1 = window.visualViewport ? window.visualViewport.scale : 1;
  await tap(W() * 0.5, H() * 0.2, 6);
  await tap(W() * 0.5, H() * 0.2, 6);
  await S.frames(10);
  const sc2 = window.visualViewport ? window.visualViewport.scale : 1;
  note(`I: page scale after a pinch ${sc1.toFixed(2)}, after a double tap ${sc2.toFixed(2)}`);
  if (sc1 > 1.01 || sc2 > 1.01) return fail(`the page zoomed (scale ${sc1.toFixed(2)} after a pinch, ${sc2.toFixed(2)} after a double tap)`);

  note(`stick rounds ${stats.stick} (moved ${stats.moved.join(', ')} m), look rounds ${stats.look} (turned ${stats.turned.join(', ')} rad)`);
  return { ok: true, log };
} catch (e) {
  for (const id of [1, 2, 3, 4, 5, 6, 9]) await R('touchEnd', id).catch(() => {});
  return fail(String((e && e.message) || e));
}
