// Settings persistence, part 1 (P1-008): changes one setting in every group through the real menu (keyboard events),
// including a rebound key. Part 2 (ui_settings_check.js) runs after a page reload.
// Timing (P2-122): keys are held for whole render frames (S.key: the menus read input on polled frames). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const key = S.key;
const ui = () => D.ui('state');
const cur = () => ui().title || ui().pause;
const moveTo = async (id) => {
  for (let i = 0; i < 12 && cur().focus !== id; i++) await key('ArrowDown');
  return cur().focus === id;
};
const open = async (id, page) => {
  if (!(await moveTo(id))) throw new Error(`cannot focus ${id}`);
  await key('Enter');
  if (cur().page !== page) throw new Error(`expected page ${page}, got ${cur().page}`);
};
try {
  // From the title screen: Settings.
  await open('settings', 'settings');
  await open('audio', 'settings_audio');
  await key('ArrowDown');
  for (let i = 0; i < 5; i++) await key('ArrowLeft'); // music 0.6 -> 0.35
  await key('Escape');
  await open('graphics', 'settings_graphics');
  await key('ArrowLeft'); // medium -> low
  await key('Escape');
  await open('controls', 'settings_controls');
  await key('ArrowDown');
  await key('Enter'); // invert Y on
  if (!(await moveTo('camera_follow'))) throw new Error('cannot focus camera_follow');
  await key('ArrowLeft'); // camera follow Strong -> Gentle (P2-059)
  // Movement feel (P2-101): Right from the default steps to the next preset; whatever it is must come back after the reload.
  if (!(await moveTo('movement_feel'))) throw new Error('cannot focus movement_feel');
  const feel0 = ui().settings.controls.movementFeel;
  await key(feel0 === 'snappy' ? 'ArrowLeft' : 'ArrowRight');
  const feel1 = ui().settings.controls.movementFeel;
  if (feel1 === feel0) throw new Error(`Movement feel did not change from ${feel0}`);
  if (ui().applied.movePreset !== feel1) throw new Error(`Movement feel ${feel1} was not applied (active ${ui().applied.movePreset})`);
  window.localStorage.setItem('nezumi.test.movementFeel', feel1);
  await moveTo('toggle_sneak');
  await key('Enter');
  await open('bindings', 'settings_bindings');
  await open('bind_gnaw', 'settings_bindings');
  if (!cur().capturing) throw new Error('capture did not start');
  await key('KeyV');
  await key('Escape');
  await key('Escape');
  await open('access', 'settings_access');
  await key('ArrowDown');
  await key('ArrowRight'); // subtitle size large
  // P7-111: Reduce motion (no hit stop, no slow motion) is on the Accessibility page; it must come back after the reload.
  if (!(await moveTo('reduce_motion'))) throw new Error('cannot focus reduce_motion');
  await key('Enter');
  await key('Escape');
  await key('Escape');
  const st = ui();
  log.push(`before reload: ${JSON.stringify(st.settings)} applied ${JSON.stringify(st.applied)}`);
  if (st.settings.audio.music > 0.4 || st.settings.graphics.quality !== 'low' || !st.settings.camera.invertY || !st.settings.controls.toggleSneak || st.settings.access.subtitleSize !== 'large' || st.settings.access.reduceMotion !== true || st.settings.camera.follow !== 'gentle') {
    return fail('settings not changed as expected before the reload');
  }
  if (st.applied.quality !== 'low') return fail(`quality was not applied at runtime: ${st.applied.quality}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
