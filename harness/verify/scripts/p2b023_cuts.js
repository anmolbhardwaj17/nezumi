// P2B-023 cutscene lighting shots (page-side script, async function body). Shoots, on held sim steps:
//   cut23_hub_ginko: Ginko at the hatch in the den hub, from Haru's follow camera in front of her (her fur under the hatch lamp);
//   cut23_<shot>: every CH1_end shot at the M10 solution's still time (s1 to s8);
//   cut23_m09_wrapper, cut23_m09_frown: M09's wrapper cutscene at the M09 solution's still times (`cutparts=m09`);
//   cut23_end_s7__nobeam, cut23_m09_wrapper__nobeam: the same held frame without Mori's drawn flashlight beam (the
//   difference is the beam alone, for its 1D profile);
//   cut23_<shot>__base (when the page has region('cutsceneLook')): the same held frame with the shot's render lifts and its
//   key light off (the region's gameplay look in that weather: the shot's rain stays), so the cutscene to gameplay
//   luminance ratio is read on one frame.
// Returns summary.shots with the lift in force per shot.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const cut = () => D.ui('state').cutscene;
const shots = [];
const only = (new URLSearchParams(location.search).get('cutparts') || 'hub,end').split(',');
const hasBase = typeof D.region('cutsceneLook') === 'object' && D.region('cutsceneLook') !== null;

// The same held frame without Mori's drawn beam (his body's fx mesh): the difference is the beam alone.
const noBeam = async (name) => {
  const held = await S.holdNow();
  try {
    const n = D.region('drawToggle', { match: ':fx', visible: false });
    await S.frames(2);
    await window.__shot(`${name}__nobeam`);
    D.region('drawToggle', { match: ':fx', visible: true });
    note(`${name}: beam toggle ${JSON.stringify(n)}`);
  } finally {
    if (held) D.region('simHold', { release: true });
  }
};

const shoot = async (name, extra = {}) => {
  D.hud(false);
  await S.frames(2);
  const paused = await S.holdNow();
  try {
    await S.frames(1);
    await window.__shot(name);
    const rec = { name, ...extra };
    if (hasBase) {
      rec.look = D.region('cutsceneLook');
      D.region('cutsceneLook', { off: true });
      await S.frames(2);
      await window.__shot(`${name}__base`);
      D.region('cutsceneLook', { off: false });
      await S.frames(1);
    }
    shots.push(rec);
  } finally {
    if (paused) D.region('simHold', { release: true });
  }
};

try {
  if (only.includes('hub')) {
    D.mission('resetSave');
    await D.ui('den', { enter: true });
    await S.until('the den hub', () => D.ui('den').active && D.ui('state').screen === 'play' && !D.ui('state').loading.visible, 30, { paused: true, wallMs: 60000 });
    await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
    const g = D.region('anchorPos', { name: 'hub_ginko' });
    // Haru a step off to the side; a fixed camera at rat height on Ginko under the hatch lamp (her fur fills the middle).
    D.region('cameraPlace', { feet: [g[0] - 0.5, 0, g[2] + 0.3], yaw: 2.2, pitch: 0.2 });
    await S.waitSim(0.4);
    D.setCamera({ pos: [g[0] - 0.42, 0.16, g[2] - 0.12], target: [g[0], 0.07, g[2]] });
    await S.waitSim(0.6);
    note(`hub: rat at ${D.state().player.pos.map((n) => n.toFixed(2))}`);
    await shoot('cut23_hub_ginko');
  }
  if (only.includes('end')) {
    await D.loadRegion('den', { time: 'night', weather: 'clear' });
    await S.until('the den rat', () => D.state().player && D.state().player.grounded && D.state().region === 'den', 20);
    await S.waitSim(0.5);
    const plan = [
      ['CH1_end_s1', 4.2], ['CH1_end_s2', 2.5], ['CH1_end_s3', 2.0], ['CH1_end_s4', 2.5],
      ['CH1_end_s5', 4.0], ['CH1_end_s6', 3.0], ['CH1_end_s7', 2.4], ['CH1_end_s8', 4.0],
    ];
    const from = new URLSearchParams(location.search).get('cutfrom');
    const list = from ? plan.slice(plan.findIndex((p) => p[0] === from)) : plan;
    if (D.ui('cutscene', from ? { id: 'CH1_end', from } : { id: 'CH1_end' }) !== true) return fail('ui(cutscene) refused CH1_end');
    await S.until('the cutscene to start', () => cut().playing, 10);
    for (const [id, after] of list) {
      await S.until(`shot ${id}`, () => cut().shot === id, 60, { wallMs: 120000 });
      const t0 = D.clock().t;
      await S.until(`${after}s into ${id}`, () => D.clock().t - t0 >= after, after + 5);
      await shoot(`cut23_${id.replace('CH1_end_', 'end_')}`, { shot: id, region: D.state().region });
      if (id === 'CH1_end_s7') await noBeam('cut23_end_s7');
      note(`${id}: region ${D.state().region}`);
    }
    D.ui('cutscene', { skip: true });
  }
  if (only.includes('m09')) {
    // M09's wrapper cutscene, staged by the mission's script: start M09, force its first objective (watch) done.
    await D.startMission('M09');
    await S.until('M09 in the arcade', () => D.state().mission === 'M09' && D.state().region === 'shotengai' && D.state().player && D.state().player.grounded, 60, { wallMs: 120000 });
    await S.waitSim(0.5);
    D.mission('complete');
    await S.until('the wrapper cutscene', () => cut().playing && cut().id === 'M09_wrapper', 10);
    const t0 = D.clock().t;
    for (const [name, at] of [['m09_wrapper', 2.1], ['m09_frown', 5.6]]) {
      await S.until(`${at}s into the cutscene`, () => D.clock().t - t0 >= at, at + 10);
      await shoot(`cut23_${name}`, { shot: cut().shot, region: D.state().region });
      if (name === 'm09_wrapper') await noBeam(`cut23_${name}`);
    }
    D.ui('cutscene', { skip: true });
  }
  return { ok: true, log, summary: { shots, hasBase } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
