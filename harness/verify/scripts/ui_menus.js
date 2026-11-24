// Pause menu and settings pages (P1-008). Page-side script. Drives the menus with real keyboard events (Escape, arrows,
// Enter) and debug.input, reads the open page back with debug.ui('state'), takes the review shots.
// Timing (P2-122): keys are held for whole render frames (S.key, the menus read input on polled frames), the pause menu
// stops the sim, so a shot waits for the menu's CSS animations to finish (S.uiIdle); play waits are sim time. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const key = S.key;
const uiShot = async (name) => {
  await S.uiIdle(`the menu to settle before ${name}`);
  await window.__shot(name);
};
const ui = () => D.ui('state');
const focusId = () => (ui().pause || ui().title || {}).focus;
const page = () => (ui().pause || {}).page;
const item = (id) => (ui().pause || { items: [] }).items.find((i) => i.id === id);
// Row counts per page (P2-075 added Fullscreen to the pause menu and Graphics, Controller rumble and Rumble strength to Controls;
// P2-059 added Camera follow to Controls, P2-101 Movement feel, P2B-012 Ambience to Audio, P2B-025 Camera raindrops to Accessibility,
// P4-007 Throw to Key bindings, P5-012 Block to Key bindings, P7-237 Camera distance to Controls).
const ROWS = { pause: 5, settings: 7, settings_audio: 7, settings_graphics: 3, settings_controls: 11, settings_access: 12, settings_bindings: 16 };
const rowsOk = (want) => {
  const p = ui().pause;
  const n = p ? p.items.length : -1;
  log.push(`${p && p.page}: ${n} rows (${p ? p.items.map((i) => i.id).join(' ') : ''})`);
  if (n !== ROWS[p.page]) throw new Error(`${p.page} has ${n} rows, expected ${ROWS[p.page]}`);
  for (const id of want || []) if (!p.items.some((i) => i.id === id)) throw new Error(`${p.page} has no ${id} row`);
};
const moveTo = async (id) => {
  for (let i = 0; i < 20 && focusId() !== id; i++) await key('ArrowDown');
  return focusId() === id;
};
try {
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  D.ui('demoObjective', { title: 'Nest to hatch', text: 'Reach the hatch before the pups wake', step: 2, total: 4, anchor: 'hatch' });
  await S.waitSim(0.3);
  if (ui().screen !== 'play') return fail(`expected play, got ${ui().screen}`);

  // Escape opens the pause menu and pauses the sim (one press, even though Escape is also ui_cancel).
  await key('Escape');
  if (ui().screen !== 'pause' || !ui().paused) return fail(`Escape did not open pause: ${JSON.stringify([ui().screen, ui().paused])}`);
  if (page() !== 'pause') return fail(`pause page is ${page()}`);
  if (focusId() !== 'resume') return fail(`pause should focus Resume, got ${focusId()}`);
  if (!item('restart').disabled) log.push('note: restart enabled in free roam');
  rowsOk(['fullscreen']);
  if (item('fullscreen').kind !== 'toggle' || item('fullscreen').value !== false) return fail(`pause fullscreen row ${JSON.stringify(item('fullscreen'))}`);
  await uiShot('ui_pause');

  // Settings, Audio: sliders move with Left and Right.
  if (!(await moveTo('settings'))) return fail('could not focus Settings');
  await key('Enter');
  if (page() !== 'settings') return fail(`expected settings page, got ${page()}`);
  rowsOk();
  await uiShot('ui_settings');
  await key('Enter'); // Audio
  if (page() !== 'settings_audio') return fail(`expected audio page, got ${page()}`);
  rowsOk(['vol_master', 'vol_ambience']);
  if (item('vol_ambience').label !== 'Ambience' || item('vol_ambience').kind !== 'slider') return fail(`Ambience row ${JSON.stringify(item('vol_ambience'))}`);
  const before = item('vol_master').value;
  await key('ArrowLeft');
  await key('ArrowLeft');
  const after = item('vol_master').value;
  log.push(`master ${before} -> ${after}`);
  if (!(after < before - 0.05)) return fail('master volume did not drop with Left');
  await key('ArrowDown');
  for (let i = 0; i < 4; i++) await key('ArrowLeft');
  if (!(item('vol_music').value < 0.45)) return fail(`music slider did not move: ${item('vol_music').value}`);
  await uiShot('ui_settings_audio');
  // Escape goes back one page, not out of the menu.
  await key('Escape');
  if (ui().screen !== 'pause' || page() !== 'settings') return fail(`Escape in a sub page should go back: ${ui().screen} ${page()}`);

  // Graphics: quality choice switches at runtime.
  await key('ArrowDown');
  await key('Enter');
  if (page() !== 'settings_graphics') return fail(`expected graphics, got ${page()}`);
  rowsOk(['quality', 'fullscreen']);
  const q0 = item('quality').value;
  await key('ArrowRight');
  const q1 = item('quality').value;
  log.push(`quality ${q0} -> ${q1}`);
  if (q0 === q1) return fail('quality did not change');
  await key('ArrowLeft');
  await key('ArrowLeft');
  await S.frames(10); // a few frames on the rebuilt post stack and rig
  await key('Escape');

  // Controls: toggles and the bindings page.
  await key('ArrowDown');
  await key('Enter');
  if (page() !== 'settings_controls') return fail(`expected controls, got ${page()}`);
  rowsOk(['rumble', 'rumble_strength', 'camera_follow', 'movement_feel', 'camera_distance']);
  // P2-106: at 1280x720 every row, BACK included, is in view when the page opens (help shows only for the focused row).
  {
    const feelRow = document.querySelector('.menu-row[data-id="movement_feel"]');
    const list = feelRow && feelRow.closest('.menu-list');
    const backRow = list && list.querySelector('.menu-row[data-id="back"]');
    const lr = list && list.getBoundingClientRect();
    const br = backRow && backRow.getBoundingClientRect();
    if (!lr || !br || br.bottom > lr.bottom + 1 || br.bottom > window.innerHeight) return fail(`Controls: BACK is not in view on open (row bottom ${br && br.bottom}, list bottom ${lr && lr.bottom}, ${window.innerWidth}x${window.innerHeight})`);
    log.push(`controls open: BACK bottom ${Math.round(br.bottom)} inside the list (${Math.round(lr.bottom)}) at ${window.innerWidth}x${window.innerHeight}`);
  }
  await key('ArrowDown');
  await key('Enter'); // Invert Y
  if (item('invert_y').value !== true) return fail('Invert Y did not toggle');
  // Camera follow (P2-059): Strong by default; Left steps to Gentle and Off, Right back up.
  if (!(await moveTo('camera_follow'))) return fail('could not focus Camera follow');
  if (item('camera_follow').value !== 'strong') return fail(`Camera follow should start Strong, got ${item('camera_follow').value}`);
  await key('ArrowLeft');
  if (item('camera_follow').value !== 'gentle' || ui().settings.camera.follow !== 'gentle') return fail(`Left should give Gentle, got ${item('camera_follow').value}`);
  await key('ArrowLeft');
  if (item('camera_follow').value !== 'off' || ui().settings.camera.follow !== 'off') return fail(`Left again should give Off, got ${item('camera_follow').value}`);
  await key('ArrowRight');
  await key('ArrowRight');
  if (item('camera_follow').value !== 'strong') return fail(`Right twice should give Strong again, got ${item('camera_follow').value}`);
  await key('ArrowLeft');
  await key('ArrowLeft'); // left Off for the in play check after resume
  // Movement feel (P2-101): right after Camera follow; keyboard Left and Right step the preset and the running game takes
  // it at once (state().player.movePreset); a mouse click on the row's arrows does the same.
  const ids = ui().pause.items.map((i) => i.id);
  if (ids.indexOf('movement_feel') !== ids.indexOf('camera_follow') + 1) return fail(`Movement feel should follow Camera follow: ${ids.join(' ')}`);
  if (!(await moveTo('movement_feel'))) return fail('could not focus Movement feel');
  const preset = () => D.state().player && D.state().player.movePreset;
  const feel0 = item('movement_feel').value;
  if (preset() !== feel0) return fail(`Movement feel shows ${feel0}, the game runs ${preset()}`);
  const kb = feel0 === 'snappy' ? 'ArrowLeft' : 'ArrowRight';
  await key(kb);
  const feel1 = item('movement_feel').value;
  if (feel1 === feel0 || ui().settings.controls.movementFeel !== feel1 || preset() !== feel1) return fail(`${kb} on Movement feel: row ${feel1}, stored ${ui().settings.controls.movementFeel}, game ${preset()}`);
  log.push(`movement feel keyboard ${feel0} -> ${feel1}`);
  const arrows = document.querySelectorAll('.menu-row[data-id="movement_feel"] .arrow');
  if (arrows.length !== 2) return fail(`Movement feel row has ${arrows.length} arrows`);
  const back = kb === 'ArrowLeft' ? arrows[1] : arrows[0];
  back.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await S.frames(2);
  if (item('movement_feel').value !== feel0 || preset() !== feel0) return fail(`a click on the Movement feel arrow should give ${feel0}, got row ${item('movement_feel').value}, game ${preset()}`);
  log.push(`movement feel click ${feel1} -> ${feel0}`);
  // Its help line shows while it has focus.
  const help = document.querySelector('.menu-row[data-id="movement_feel"]').closest('.menu-shell').querySelector('.menu-note-line');
  if (!help || help.hidden || !/Weighty/.test(help.textContent || '')) return fail(`no Movement feel help under the list: ${help && help.textContent}`);
  await uiShot('ui_settings_controls_feel');
  if (!(await moveTo('toggle_sneak'))) return fail('could not focus Toggle sneak');
  await key('Enter'); // Toggle sneak
  if (item('toggle_sneak').value !== true) return fail('Toggle sneak did not toggle');
  // Controller rumble (P2-075): on by default, Enter turns it off; the strength slider moves with Left.
  await key('ArrowDown');
  if (item('rumble').value !== true) return fail('rumble should start on');
  await key('Enter');
  if (item('rumble').value !== false) return fail('Controller rumble did not toggle off');
  await key('ArrowDown');
  const r0 = item('rumble_strength').value;
  await key('ArrowLeft');
  if (!(item('rumble_strength').value < r0 - 0.05)) return fail(`rumble strength did not drop: ${r0} -> ${item('rumble_strength').value}`);
  await uiShot('ui_settings_controls');
  if (!(await moveTo('bindings'))) return fail('could not focus Key bindings');
  await key('Enter');
  if (page() !== 'settings_bindings') return fail(`expected bindings, got ${page()}`);
  rowsOk(['bind_rear', 'bind_block', 'bind_reset']);
  if (!(await moveTo('bind_interact'))) return fail('could not focus the interact row');
  await key('Enter');
  if (!ui().pause.capturing) return fail('rebind did not start capturing');
  await uiShot('ui_rebind_capture');
  await key('KeyH');
  await S.frames(2);
  if (ui().pause.capturing) return fail('capture did not end after a key');
  if (item('bind_interact').key !== 'H') return fail(`interact key is ${item('bind_interact').key}, expected H`);
  log.push('interact rebound to H');
  await uiShot('ui_bindings');
  // A movement key is refused and the binding stays.
  await key('Enter');
  await key('KeyW');
  if (item('bind_interact').key !== 'H') return fail('W (move) should be refused');
  if (!String(ui().pause.footnote).includes('Move')) return fail(`refusal not explained: ${ui().pause.footnote}`);
  // P2-056: the page lists Rear up (R, the left stick press) and it rebinds like the others.
  const rows = (ui().pause.items || []).filter((i) => String(i.id).startsWith('bind_') && i.id !== 'bind_reset').map((i) => i.id);
  log.push(`binding rows ${rows.join(' ')}`);
  // P4-007 added Throw (T, the middle mouse button, the D-pad up); P5-012 Block (Q, LB; squeak moved to V).
  // P5-023 added Ginko wait and Ginko distract (1 and the D-pad left, 2 and the D-pad down).
  if (rows.length !== 14) return fail(`expected 14 binding rows, got ${rows.length}: ${rows.join(' ')}`);
  // P7-126: Bite is a row (14 rows now): its key cap is the key slot (B), the left mouse button stays bound.
  const bite = item('bind_attack');
  if (!bite || bite.label !== 'Bite' || bite.key !== 'B' || bite.pad !== 'RT') return fail(`Bite row wrong: ${JSON.stringify(bite)}`);
  const thr = item('bind_throw');
  if (!thr || thr.label !== 'Throw' || thr.key !== 'T' || thr.pad !== 'Up') return fail(`Throw row wrong: ${JSON.stringify(thr)}`);
  const blk = item('bind_block');
  if (!blk || blk.label !== 'Block' || blk.key !== 'Q' || blk.pad !== 'LB') return fail(`Block row wrong: ${JSON.stringify(blk)}`);
  // P5-072: the gadget button no longer shares LB (and the right mouse button) with block: G and the D-pad right.
  const gad = item('bind_gadget');
  if (!gad || gad.key !== 'G' || gad.pad !== 'Right') return fail(`Gadget row wrong: ${JSON.stringify(gad)}`);
  if (item('bind_squeak')?.key !== 'V') return fail(`Squeak row wrong: ${JSON.stringify(item('bind_squeak'))}`);
  const rear = item('bind_rear');
  if (!rear || rear.label !== 'Rear up' || rear.key !== 'R' || rear.pad !== 'LS') return fail(`Rear up row wrong: ${JSON.stringify(rear)}`);
  if (!(await moveTo('bind_rear'))) {
    // The rows above it: move up from interact.
    for (let i = 0; i < 4 && focusId() !== 'bind_rear'; i++) await key('ArrowUp');
  }
  if (focusId() !== 'bind_rear') return fail('could not focus the Rear up row');
  await key('Enter');
  if (!ui().pause.capturing) return fail('rear rebind did not start capturing');
  await key('KeyT');
  await S.frames(2);
  if (item('bind_rear').key !== 'T') return fail(`rear key is ${item('bind_rear').key}, expected T`);
  log.push('rear rebound to T');
  await uiShot('ui_bindings_rear');
  // P5-071: Block (the last verb) is on screen with every other row at 720 p (no row cut by the panel's foot), rebinds like
  // the others, and the new key is saved (the bindings file in localStorage keeps it as an override).
  if (!(await moveTo('bind_block'))) return fail('could not focus the Block row');
  await key('Enter');
  if (!ui().pause.capturing) return fail('block rebind did not start capturing');
  await key('KeyZ');
  await S.frames(2);
  if (ui().pause.capturing) return fail('block capture did not end after a key');
  if (item('bind_block').key !== 'Z') return fail(`block key is ${item('bind_block').key}, expected Z`);
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem('nezumi.bindings') || 'null');
  } catch {
    stored = null;
  }
  const blockSaved = ((stored && stored.overrides && stored.overrides.block) || []).map((b) => b.source);
  log.push(`block rebound to Z; saved block ${JSON.stringify(blockSaved)}`);
  if (!blockSaved.includes('key:KeyZ') || blockSaved.includes('key:KeyQ')) return fail(`Block's new key not saved: ${JSON.stringify(stored)}`);
  await S.frames(2);
  {
    const listBox = document.querySelector('.menu-shell:not([hidden]) .menu-list');
    const lr = listBox && listBox.getBoundingClientRect();
    const cut = [];
    for (const li of (listBox && listBox.querySelectorAll('.menu-row')) || []) {
      const r = li.getBoundingClientRect();
      if (r.top < lr.top - 1 || r.bottom > lr.bottom + 1) cut.push(`${li.dataset.id} ${Math.round(r.top)}..${Math.round(r.bottom)}`);
    }
    log.push(`bindings list ${lr ? `${Math.round(lr.top)}..${Math.round(lr.bottom)}` : 'missing'} at ${innerWidth}x${innerHeight}; rows cut: ${cut.join(', ') || 'none'}`);
    if (!lr) return fail('no bindings list on screen');
    if (innerHeight >= 720 && cut.length > 0) return fail(`bindings rows cut by the panel at ${innerWidth}x${innerHeight}: ${cut.join(', ')}`);
  }
  await uiShot('ui_bindings_block');
  // Escape while capturing cancels it without leaving the page.
  await key('Enter');
  await key('Escape');
  if (ui().pause.capturing || page() !== 'settings_bindings') return fail('Escape should only cancel the capture');
  await key('Escape'); // controls
  await key('Escape'); // settings
  // Accessibility
  if (!(await moveTo('access'))) return fail('could not focus Accessibility');
  await key('Enter');
  if (page() !== 'settings_access') return fail(`expected accessibility, got ${page()}`);
  rowsOk();
  await key('ArrowDown');
  await key('ArrowRight'); // subtitle size medium -> large
  if (item('subtitle_size').value !== 'large') return fail(`subtitle size ${item('subtitle_size').value}`);
  if (!(await moveTo('lightning'))) return fail('could not focus Lightning flashes');
  await key('Enter'); // lightning off
  if (item('lightning').value !== false) return fail('lightning did not turn off');
  await key('ArrowDown');
  await key('Enter'); // colorblind detection icons on (P2-012)
  if (item('colorblind').value !== true) return fail('colorblind detection icons did not turn on');
  await uiShot('ui_settings_access');
  // P2-183: a fast double tap (each Escape one frame down, one frame up, about 33 ms apart) goes back two pages. The
  // pause handler dedupes per input poll (Escape fires pause and ui_cancel together), never in a time window.
  for (let i = 0; i < 2; i++) {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
    await S.frames(1);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape', bubbles: true }));
    await S.frames(1);
  }
  await S.frames(1);
  if (page() !== 'pause') return fail(`expected pause root after a fast double Escape, got ${page()}`);
  // Escape at the root resumes.
  await key('Escape');
  if (ui().screen !== 'play' || ui().paused) return fail(`Escape at the root should resume: ${ui().screen} ${ui().paused}`);
  const s = ui().settings;
  log.push(`settings ${JSON.stringify(s)}`);
  if (s.controls.rumble !== false || !(s.controls.rumbleStrength < 0.75)) return fail(`rumble settings not stored: ${JSON.stringify(s.controls)}`);
  // The rig follows the menu: Off reaches the camera (move_feel proves Off stops the swing, cam_follow_off), then Strong again.
  const camFollow = (D.region('cameraInfo') || {}).follow;
  log.push(`camera follow in play: ${JSON.stringify(camFollow)}`);
  if (s.camera.follow !== 'off' || !camFollow || camFollow.mode !== 'off') return fail(`Camera follow Off did not reach the camera: ${JSON.stringify([s.camera.follow, camFollow])}`);
  D.region('cameraSettings', { follow: 'strong' });
  if (D.region('cameraInfo').follow.mode !== 'strong') return fail('Camera follow did not go back to Strong');
  if (s.camera.invertY !== true || s.controls.toggleSneak !== true || s.access.lightning !== false || s.access.colorblind !== true || s.access.subtitleSize !== 'large') return fail('settings not stored');
  // The rebound key works in play: T held rears the rat up, R does nothing now.
  const press = async (code, sec) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    await S.waitSim(sec);
    const up = D.state().player.reared === true;
    window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    await S.waitSim(0.3);
    return up;
  };
  if (await press('KeyR', 0.5)) return fail('R still rears up after rebinding Rear up to T');
  if (!(await press('KeyT', 0.5))) return fail('T (rebound Rear up) did not rear the rat up');
  log.push('T rears up in play, R does not');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
