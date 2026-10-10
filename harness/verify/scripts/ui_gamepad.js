// Gamepad navigation (P1-008). Page-side script. Replaces navigator.getGamepads with a fake standard pad, so the real
// GamepadDevice -> bindings -> ui_* path is exercised: D-pad moves, A selects, B goes back, Start pauses and resumes,
// and a pad button can be captured as a rebind.
// Timing (P2-122): a tap holds the button for whole render frames (the pad is polled once per frame); menu shots wait for
// the CSS animations to finish (S.uiIdle), play waits are game conditions with sim second timeouts. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
// An Xbox id (P2-075): the prompts draw Xbox glyphs for it (another pad would get numbered buttons).
const pad = { connected: true, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
navigator.getGamepads = () => [pad];
const tap = async (b) => {
  pad.buttons[b] = { pressed: true, value: 1 };
  await S.frames(3);
  pad.buttons[b] = { pressed: false, value: 0 };
  await S.frames(3);
};
const A = 0, B = 1, START = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15, LT = 6;
const ui = () => D.ui('state');
const cur = () => ui().pause || ui().title;
try {
  if (ui().screen !== 'title') return fail(`expected title, got ${ui().screen}`);
  if (cur().focus !== 'new') return fail(`title focus ${cur().focus}`);
  await tap(DOWN); // skips the disabled Continue and Chapter Select
  if (cur().focus !== 'settings') return fail(`D-pad down should reach Settings, got ${cur().focus}`);
  await tap(UP);
  if (cur().focus !== 'new') return fail(`D-pad up should return to New Game, got ${cur().focus}`);
  await tap(DOWN);
  await tap(A);
  if (cur().page !== 'settings') return fail(`A should open settings, got ${cur().page}`);
  await tap(DOWN);
  if (cur().focus !== 'graphics') return fail(`focus ${cur().focus}`);
  await tap(B);
  if (cur().page !== 'title') return fail(`B should go back to the title, got ${cur().page}`);
  if (ui().device !== 'gamepad') return fail(`device should be gamepad, got ${ui().device}`);
  await S.uiIdle('the title to settle');
  await window.__shot('ui_title_pad');

  // In game: Start pauses.
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  await tap(START);
  if (ui().screen !== 'pause') return fail(`Start should pause, got ${ui().screen}`);
  await tap(DOWN);
  if (ui().pause.focus !== 'settings') return fail(`pause focus ${ui().pause.focus}`);
  await tap(A);
  await tap(DOWN);
  await tap(DOWN);
  await tap(A); // Controls
  if (ui().pause.page !== 'settings_controls') return fail(`expected controls, got ${ui().pause.page}`);
  const s0 = ui().settings.camera.sensitivity;
  await tap(RIGHT);
  await tap(RIGHT);
  const s1 = ui().settings.camera.sensitivity;
  log.push(`sensitivity ${s0} -> ${s1}`);
  if (!(s1 > s0 + 0.15)) return fail('D-pad right did not raise sensitivity');
  await tap(LEFT);
  // Camera follow (P2-059) steps with the D-pad like any choice row: Strong -> Gentle -> Strong.
  for (let i = 0; i < 5 && ui().pause.focus !== 'camera_follow'; i++) await tap(DOWN);
  if (ui().pause.focus !== 'camera_follow') return fail('could not focus Camera follow with the pad');
  await tap(LEFT);
  if (ui().settings.camera.follow !== 'gentle') return fail(`D-pad left should set Camera follow Gentle, got ${ui().settings.camera.follow}`);
  await tap(RIGHT);
  if (ui().settings.camera.follow !== 'strong') return fail(`D-pad right should set Camera follow Strong, got ${ui().settings.camera.follow}`);
  // Movement feel (P2-101) with the D-pad: the running game's preset follows, and back again.
  await tap(DOWN);
  if (ui().pause.focus !== 'movement_feel') return fail(`Movement feel should be under Camera follow, got ${ui().pause.focus}`);
  const feel0 = D.state().player.movePreset;
  const dir = feel0 === 'snappy' ? LEFT : RIGHT;
  await tap(dir);
  const feel1 = D.state().player.movePreset;
  if (feel1 === feel0 || ui().settings.controls.movementFeel !== feel1) return fail(`D-pad on Movement feel: game ${feel1}, stored ${ui().settings.controls.movementFeel} (was ${feel0})`);
  await tap(dir === LEFT ? RIGHT : LEFT);
  if (D.state().player.movePreset !== feel0) return fail(`D-pad back should give ${feel0}, got ${D.state().player.movePreset}`);
  log.push(`movement feel pad ${feel0} -> ${feel1} -> ${feel0}`);
  // Rebind gnaw's pad button to LT.
  for (let i = 0; i < 9 && ui().pause.focus !== 'bindings'; i++) await tap(DOWN);
  await tap(A);
  for (let i = 0; i < 8 && ui().pause.focus !== 'bind_gnaw'; i++) await tap(DOWN);
  if (ui().pause.focus !== 'bind_gnaw') return fail('could not focus the gnaw row');
  await tap(A);
  if (!ui().pause.capturing) return fail('A on a rebind row should start capture');
  await tap(LT);
  const row = ui().pause.items.find((i) => i.id === 'bind_gnaw');
  log.push(`gnaw bound to key ${row.key} pad ${row.pad}`);
  if (row.pad !== 'LT' || row.key !== 'F') return fail(`gnaw should be F and LT, got ${row.key} and ${row.pad}`);
  await S.uiIdle('the bindings page to settle');
  await window.__shot('ui_bindings_pad');
  // Back out with B, Start from the root resumes.
  await tap(B);
  await tap(B);
  await tap(B);
  if (ui().pause.page !== 'pause') return fail(`expected pause root, got ${ui().pause.page}`);
  await tap(START);
  if (ui().screen !== 'play' || ui().paused) return fail(`Start at the root should resume: ${ui().screen}`);

  // Prompt glyphs follow the device: with the pad in use the Talk prompt shows the pad's interact button (X), not E.
  await D.startMission('TEST');
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  await D.mission('complete', { id: 'reach_lane' });
  D.respawn('talk_spot');
  await tap(4); // LB, a harmless pad press that makes the pad the active device
  await S.until('the Talk prompt', () => ui().hud.prompt && ui().hud.prompt.includes('Talk'), 4).catch(() => null);
  log.push(`pad prompt ${ui().hud.prompt}`);
  if (!ui().hud.prompt || !ui().hud.prompt.startsWith('X')) return fail(`pad prompt should start with X, got ${ui().hud.prompt}`);
  await S.waitSim(0.25);
  await S.shot('hud_prompt_pad');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
