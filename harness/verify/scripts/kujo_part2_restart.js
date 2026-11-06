// P6-020 FacilitySet.stage as a mission's restart would use it (page side, async function body). A storm load staged past the switch
// and the valve: the same state as a played run, at once and silent; no prompt on what is done. (A clear night's wires and wheel
// staying inert is in kujo_facility.test.ts.)
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const summary = {};
const fac = (o) => D.region('facility', o ?? {});
try {
  const before = fac({});
  if (before.cagesOpen || before.sprinklers.on) bad.push(`not fresh: ${JSON.stringify(before).slice(0, 160)}`);
  const t0 = S.clock().t;
  fac({ stage: { wires: 'cut', sprinklers: true } });
  await S.waitSim(0.3);
  const a = fac({});
  summary.staged = { left: a.left, cagesOpen: a.cagesOpen, doors: a.cageDoorsOpen, on: a.sprinklers.on, blinded: a.sprinklers.blinded, valve: a.valve.open, feed: a.feedBlind };
  if (a.left !== 0 || !a.cagesOpen || !a.cageDoorsOpen) bad.push(`the cages after staging: ${JSON.stringify(summary.staged)}`);
  if (!a.sprinklers.on || !a.valve.open) bad.push(`the rain after staging: ${JSON.stringify(summary.staged)}`);
  if (!a.sprinklers.blinded.includes('cam_hall')) bad.push(`cam_hall not fogged: ${a.sprinklers.blinded}`);
  const sounds = D.events().filter((e) => e.t > t0 && e.type === 'sfx:play' && /sprinkler_burst|cage_bars/.test(e.data?.id ?? ''));
  if (sounds.length > 0) bad.push(`a staged restart played ${sounds.map((e) => e.data.id).join(' ')}`);
  // Nothing left to bite or turn: stood at the wires and at the wheel, no prompt.
  for (const [where, what] of [['office_wires', 'gnaw'], ['sprinkler_valve', 'interact']]) {
    D.respawn(where);
    await S.waitSim(0.6);
    const hud = D.ui('state').hud;
    const p = JSON.stringify(hud.prompt ?? hud.prompts ?? null);
    summary[`prompt_${what}`] = p;
    if (/Bite the cables|Hold to turn/.test(p)) bad.push(`a prompt on a done thing at ${where}: ${p}`);
  }
  // The staged rain is live: the rat's sound follows it.
  D.respawn('conveyor');
  await S.waitSim(1);
  const l = (D.audio('state').loops || []).find((x) => x.id === 'sfx_sprinkler_rain_loop');
  summary.rainLoop = l ? { pos: l.pos, gain: l.gain } : null;
  if (!l) bad.push('no rain loop after staging');
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.stack ? e.stack : e), log, summary };
}
