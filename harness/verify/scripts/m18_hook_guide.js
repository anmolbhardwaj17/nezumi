// M18 "Denki's Toy" (P7-172, Anmol 2026-11-10 playtest: stuck on the roof hooks): the parts step as a player sees it. Page
// side: the body of an async function. Staging: the rat is placed (cameraPlace) on the spring's throw spot once the worker
// looks up at his west lamp (the real go moment, nothing done to him); then input only: the gadget at the hook, the stick
// pumping out toward the box, sprint up, sneak down.
//   Checks: the step hint is the "Go now" one while he looks up (his headlamp timing told), then at the spot the "Face the
//   spring's box ... press {gadget}" one with the real key; the HUD marker on the hook itself (in the air, no ring) and the
//   world halo round it; the Hook prompt with the gadget key up in range; on the line the line strip (Pump, Up, Down, Let go
//   with the real keys), off the rat, and the hint "Swing out with {move} toward the box". summary.quote: each hint, the
//   marker, the prompt and the strip. A fresh save: the first Hook prompt first shows the one time teach hint ("Press G at the
//   Hook prompt to throw the line"). Shots m18_guide_teach, m18_guide_go, m18_guide_hook, m18_guide_line, m18_guide_line_up.
// P7-203: the hint in the reading face (m18_guide_hint_wait), the hook and the Hook prompt on screen at the spring and the LED
// hooks at the default camera pitch (the hook aim tilt; none with no hook aimed), the Let go cue on the roof hook's swing
// (m18_guide_letgo), shots m18_guide_led_aim and m18_guide_halo_east.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const M = () => D.mission('state');
const hud = () => D.ui('state').hud;
const r2 = (p) => (p ? p.map((n) => +n.toFixed(2)) : p);
const worker = () => (D.region('aiState', { id: 'roof_worker' }) || [])[0] || null;
const ctx = () => {
  const w = worker();
  return `rat ${JSON.stringify(r2(player()?.pos))} ${player()?.mode} | ${M().objective?.id} | worker ${w ? `${w.state} ${r2(w.pos)} work ${w.work?.kind ?? '-'} ${w.work?.t?.toFixed?.(1) ?? ''}` : 'none'}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const fail = (reason, summary = {}) => ({ ok: false, reason, log, summary });
const SPOT = [32.15, 4.9, -2.5];
const HOOK = 'hook_roof_spring';
const summary = {};
// P7-203: where a world point and the Hook prompt pill are on the screen; the hook aim tilt (CAMERA.hookAim).
const screenOf = (pt) => D.region('screenOf', { points: [pt] })?.pts?.[0] ?? null;
const promptBox = () => {
  const el = document.querySelector('.hud-prompt-slot .hud-prompt');
  const slot = document.querySelector('.hud-prompt-slot');
  if (!el || !slot || slot.hidden) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 ? { x0: Math.round(r.left), y0: Math.round(r.top), x1: Math.round(r.right), y1: Math.round(r.bottom) } : null;
};
const inView = (b) => !!b && b.x0 >= 0 && b.y0 >= 0 && b.x1 <= innerWidth && b.y1 <= innerHeight;
const aimTilt = () => D.region('cameraInfo')?.hookAim ?? null;

try {
  await until('the parts step', () => M().objective?.id === 'm18_parts', 10);
  // P7-203: the wait hint ("Hide under the vent ... wait"/"Wait at ...") in the hint font (`--font-read`): crop it from this shot.
  await until('the wait hint', () => /\b(Hide|Wait)\b/.test(hud().hint ?? ''), 6);
  await S.waitSim(0.3);
  summary.waitHint = hud().hint;
  summary.hintFont = (() => {
    const el = document.querySelector('.hud-hint');
    return el ? getComputedStyle(el).fontFamily : null;
  })();
  note(`wait hint ${JSON.stringify(summary.waitHint)} font ${summary.hintFont}`);
  if (!/^Noto Sans JP/.test((summary.hintFont ?? '').replace(/["']/g, ''))) return fail(`the hint is not in the reading face: ${summary.hintFont}`, summary);
  await window.__shot('m18_guide_hint_wait');
  // The real go moment: he stands at the lamp by the ladder (x 28) with his head up at it.
  await until('the worker looking up at his west lamp', () => {
    const w = worker();
    return !!w && w.work?.kind === 'lamp' && Math.abs(w.pos[0] - 28) < 0.4 && w.work.t >= 1.5 && w.work.t < 3.5 && (w.state === 'idle' || w.state === 'patrol');
  }, 120);
  // Off the spot first (on the walkway west of it, looking east at the hook): the go hint, the marker on the deck spot
  // under the hook (its ring) and the halo on the hook itself.
  D.region('cameraPlace', { feet: [30.0, 4.9, -2.6], yaw: Math.PI / 2, pitch: -0.05 });
  await S.waitSim(0.6);
  // A fresh save: the first Hook prompt in range teaches the gadget button on the hint line (once per save, 7 s).
  summary.teachHint = hud().hint;
  note(`teach: hint ${JSON.stringify(summary.teachHint)} focus ${player().focus}`);
  if (!/^Press \S+ at the Hook prompt/.test(summary.teachHint ?? '')) return fail(`no teach hint at the first Hook prompt: ${JSON.stringify(summary.teachHint)}`, summary);
  await window.__shot('m18_guide_teach');
  await until('the teach hint gone', () => !/at the Hook prompt to throw/.test(hud().hint ?? ''), 9);
  await S.waitSim(0.3);
  summary.goHint = hud().hint;
  summary.goTarget = r2(M().target ?? null);
  note(`go: hint ${JSON.stringify(summary.goHint)} target ${JSON.stringify(summary.goTarget)}`);
  if (!/^Go now, he is looking up/.test(summary.goHint ?? '')) return fail(`the go hint is not up while he looks up: ${JSON.stringify(summary.goHint)}`, summary);
  await window.__shot('m18_guide_go');
  // P7-203: the halo on the spring's hook from the walkway's east side, 3 m off (the go shot has it from the west, the hook
  // shot from under it): it stands up facing the camera, a full ring from any side.
  D.region('cameraPlace', { feet: [35.2, 4.9, -2.6], yaw: -Math.PI / 2, pitch: 0.16 });
  await S.waitSim(0.5);
  await window.__shot('m18_guide_halo_east');

  // On the throw spot facing the hook out over the arcade (south, +z).
  D.region('cameraPlace', { feet: SPOT, yaw: 0, pitch: -0.05 });
  await S.waitSim(1.0);
  const h = hud();
  summary.aimHint = h.hint;
  summary.hintKey = h.hintDevice ?? null;
  summary.prompt = h.prompt ?? null;
  summary.focus = player().focus;
  summary.marker = r2(M().target ?? null);
  summary.markerOnScreen = h.marker ? h.markerAt : null;
  summary.markerEdge = h.markerEdge;
  note(`aim: hint ${JSON.stringify(h.hint)} focus ${player().focus} prompt ${JSON.stringify(h.prompt)} marker ${JSON.stringify(summary.marker)}`);
  if (!/^Face the spring’s box/.test(h.hint ?? '')) return fail(`no aim hint at the spot: ${JSON.stringify(h.hint)}`, summary);
  if (player().focus !== `hook:${HOOK}`) return fail(`no Hook prompt in range (focus ${player().focus})`, summary);
  // P7-174: with the Hook prompt up the Thread-Line card (G) shows; far from every hook it goes.
  summary.chipNear = hud().gadgetChip ?? null;
  note(`chip near the hook: ${JSON.stringify(summary.chipNear)}`);
  if (summary.chipNear?.id !== 'thread_line' || summary.chipNear.glyph !== 'G') return fail(`no Thread-Line card with G at the Hook prompt: ${JSON.stringify(summary.chipNear)}`, summary);
  summary.springHookScreen = screenOf(D.region('gadget')?.aim?.point ?? [32, 6.6, -1.5]);
  summary.springPrompt = promptBox();
  summary.springTilt = aimTilt();
  note(`spring aim: hook on screen ${JSON.stringify(summary.springHookScreen)} prompt ${JSON.stringify(summary.springPrompt)} tilt ${JSON.stringify(summary.springTilt)}`);
  await window.__shot('m18_guide_hook');

  // The gadget at the hook: on the line, the strip and the swing hint.
  D.input('gadget', true);
  await until('on the line', () => player().mode === 'swing', 3);
  D.input('gadget', false);
  await S.waitSim(0.4);
  const yaw = D.region('cameraYaw');
  // Pump out toward the box (+z) for a moment.
  const t0 = S.clock().t;
  while (S.clock().t - t0 < 1.2) {
    const f = [Math.sin(yaw), Math.cos(yaw)];
    D.input('move', [0, f[1] >= 0 ? 1 : -1]);
    await S.frames(1);
  }
  // P7-203: the roof hooks land `back` (on the walkway): pumped big enough, the Let go cue (focus swing_release, jump) shows.
  {
    // The stick along the swing's plane in world terms (camera relative), with its motion: a pump, no steering.
    const t1 = S.clock().t;
    while (S.clock().t - t1 < 5 && !/Let go/.test(hud().prompt ?? '') && player().mode === 'swing') {
      const sw = D.region('swing')?.swing ?? null;
      if (!sw) break;
      const k = Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega);
      const cy = D.region('cameraYaw');
      const wx = Math.sin(sw.yaw) * k;
      const wz = Math.cos(sw.yaw) * k;
      D.input('move', [wx * -Math.cos(cy) + wz * Math.sin(cy), wx * Math.sin(cy) + wz * Math.cos(cy)]);
      await S.frames(1);
    }
    summary.swingAtCue = D.region('swing')?.swing ?? null;
    // The HUD pill itself (the stick still pumping: the cue shows while the arc is big enough for a held jump to cross).
    summary.letGoCue = /Let go/.test(hud().prompt ?? '') ? hud().prompt : null;
    note(`let go cue: ${JSON.stringify(summary.letGoCue)} focus ${player().focus} mode ${player().mode} swing ${JSON.stringify(summary.swingAtCue)}`);
    if (!summary.letGoCue) return fail(`no Let go cue on the roof hook's swing (focus ${player().focus})`, summary);
    summary.letGoPill = promptBox();
    await window.__shot('m18_guide_letgo');
    if (!inView(summary.letGoPill)) return fail(`the Let go pill is not in view: ${JSON.stringify(summary.letGoPill)}`, summary);
  }
  D.input('move', [0, 0]);
  summary.chipOnLine = hud().gadgetChip ?? null;
  if (summary.chipOnLine?.id !== 'thread_line') return fail(`the Thread-Line card is gone on the line: ${JSON.stringify(summary.chipOnLine)}`, summary);
  const l = hud();
  summary.lineHint = l.hint;
  summary.strip = l.line;
  summary.lineMarker = r2(M().target ?? null);
  note(`line: hint ${JSON.stringify(l.hint)} strip ${JSON.stringify(l.line)}`);
  if (!l.line || l.line.mode !== 'swing') return fail('no line strip on the line', summary);
  if (l.line.away) note('strip faded (the rat in all three spots)');
  await window.__shot('m18_guide_line');
  // Up the line (sprint held): the strip stays.
  D.input('sprint', true);
  await S.waitSim(0.8);
  D.input('sprint', false);
  summary.stripUp = hud().line;
  await window.__shot('m18_guide_line_up');
  // Let go of the line: the strip goes.
  D.input('gadget', true);
  await until('off the line', () => player().mode !== 'swing', 3);
  D.input('gadget', false);
  await S.waitSim(0.3);
  summary.stripAfter = hud().line ?? null;
  if (summary.stripAfter && summary.stripAfter.mode === 'swing' && player().mode !== 'swing') return fail('the line strip stayed after letting go', summary);
  // P7-174: back on the throw spot but facing away from the hooks the Thread-Line card is gone (a 0.5 s wall hold, then it leaves).
  D.region('cameraPlace', { feet: SPOT, yaw: Math.PI, pitch: -0.05 });
  await S.waitSim(1.0);
  summary.focusFar = player().focus;
  try {
    await until('the Thread-Line card gone with no hook in reach', () => !hud().gadgetChip, 4);
  } catch (e) {
    return fail(`the Thread-Line card stays with no hook in reach: ${JSON.stringify(hud().gadgetChip)} (focus ${player().focus})`, summary);
  }
  summary.farTilt = aimTilt();
  if ((summary.farTilt?.tilt ?? 0) !== 0) return fail(`the hook aim tilt stays with no hook aimed: ${JSON.stringify(summary.farTilt)}`, summary);
  await window.__shot('m18_guide_far');

  // P7-203: the LED bead's hook (the last part) aimed as a player stands under it, at the default camera pitch: the hook and
  // the Hook prompt in frame (the view tilts up while a hook is aimed, CAMERA.hookAim), the rat still in frame.
  D.region('cameraPlace', { feet: [36.15, 4.9, -2.5], yaw: 0, pitch: 0.16 });
  await S.waitSim(1.0);
  summary.ledFocus = player().focus;
  const ledPt = D.region('gadget')?.aim?.point ?? null;
  summary.ledHookScreen = ledPt ? screenOf(ledPt) : null;
  summary.ledPrompt = promptBox();
  summary.ledTilt = aimTilt();
  summary.ledRat = D.region('ratScreen') ?? null;
  note(`led aim: focus ${summary.ledFocus} hook ${JSON.stringify(summary.ledHookScreen)} prompt ${JSON.stringify(summary.ledPrompt)} tilt ${JSON.stringify(summary.ledTilt)}`);
  if (summary.ledFocus !== 'hook:hook_roof_led') return fail(`no Hook prompt under the LED hook (focus ${summary.ledFocus})`, summary);
  if (!summary.ledHookScreen?.on) return fail(`the LED hook is off the frame: ${JSON.stringify(summary.ledHookScreen)}`, summary);
  if (!inView(summary.ledPrompt)) return fail(`the Hook prompt is not in view: ${JSON.stringify(summary.ledPrompt)}`, summary);
  await window.__shot('m18_guide_led_aim');

  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e?.message ?? e), summary);
}
