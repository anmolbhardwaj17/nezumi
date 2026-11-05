// P6-051: the chew sets and the rescue beat in gnaw_lab, input only (the staging is the respawn at each station and Kobu's
// spawn). Page side (async function body), lockstep, night.
// For each of rope (mid), wire (low), cardboard (mid) and the trapped rat: a prompt in plain words (never "Gnaw"), the set's
// clip plays, the mouth is within 2.5 cm of the bite while chewing, a let go halfway keeps the progress (the ring stays), then
// the hold to the end. Stills from two fixed cameras every 0.1 s of sim. The binding steps at 1/3 and 2/3 (`gnaw:stage`).
// The rat: he heaves while the teeth work (`helped`, `trapped_strain`), his face turns on the first step, he tears free,
// comes to Haru's side and nuzzles through the release beat, and Haru has her input back at its end.
// Sheets: sheet_gnaw_rope, sheet_gnaw_wire, sheet_gnaw_card, sheet_gnaw_rat, sheet_gnaw_release.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const hud = () => D.ui('state').hud;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const shots = {};
const shoot = async (cams, tag, i) => {
  for (const [view, cam] of Object.entries(cams)) {
    D.setCamera(cam);
    await S.frames(1);
    const name = `gnaw_${tag}_${view}_${i}`;
    await S.shot(name);
    (shots[`${tag}_${view}`] = shots[`${tag}_${view}`] || []).push(name);
  }
};
const chewFor = async (cams, tag, sec, from) => {
  // A still every 0.1 s of sim while the key is held; each still advances the sim by one lockstep frame per camera at most.
  const t0 = now();
  let i = from;
  for (let k = 0; k * 0.1 < sec; k++) {
    while (now() - t0 < k * 0.1 - 1e-6) await S.frames(1);
    await shoot(cams, tag, i++);
  }
  return i;
};
const station = async (spot, id, prompt, setClip) => {
  await S.freshStart(spot, 0.4);
  await S.until(`the prompt on ${id}`, () => player().focus === `gnaw:${id}`, 3);
  await S.waitSim(0.3);
  const h = hud();
  if (h.prompt !== undefined && /gnaw/i.test(h.prompt || '')) throw new Error(`the prompt says gnaw: ${h.prompt}`);
  if (!new RegExp(prompt, 'i').test(h.prompt || '')) throw new Error(`the prompt reads ${h.prompt}, want ${prompt}`);
  if (!h.chewRing) throw new Error('no chew ring on the prompt');
  note(`${id}: prompt "${h.prompt}"`);
  return setClip;
};
const views = (bite, side) => {
  const look = [bite[0], Math.max(0.05, bite[1]), bite[2] - 0.075];
  return {
    side: { pos: [look[0] + side * 0.27, look[1] + 0.03, look[2] - 0.02], target: look },
    front: { pos: [look[0] + side * 0.1, look[1] + 0.13, look[2] + 0.3], target: look },
  };
};
const mouthGap = (bite) => {
  const m = D.region('gnaw').mouth;
  return Math.hypot(m[0] - bite[0], m[1] - bite[1], m[2] - bite[2]);
};
const result = {};
const runChew = async (name, spot, id, prompt, clip, side, opts = {}) => {
  await station(spot, id, prompt, clip);
  const bite = D.region('gnaw').gnawables.find((g) => g.id === id).pos;
  const cams = views(bite, side);
  if (opts.behind) cams.front = { pos: [bite[0] - side * 0.2, 0.17, bite[2] - 0.34], target: [bite[0], 0.05, bite[2] - 0.04] };
  const t0 = now();
  await shoot(cams, name, 0);
  D.input('gnaw', true);
  await S.until(`gnaw mode on ${id}`, () => player().mode === 'gnaw', 2);
  await S.waitSim(0.3);
  const on = D.region('gnaw').clips;
  if (!on.includes(clip)) throw new Error(`${clip} is not playing: ${on.join(', ')}`);
  // The mouth comes back to the bite in every loop (a tug or a rip takes it away between bites).
  let gap = Infinity;
  const tg = now();
  while (now() - tg < 0.65) {
    gap = Math.min(gap, mouthGap(bite));
    await S.frames(1);
  }
  if (gap > 0.015) throw new Error(`the mouth stays ${gap} m from the bite on ${id}`);
  let i = await chewFor(cams, name, 0.8, 1);
  // Let go halfway: the progress keeps and the ring still shows it.
  D.input('gnaw', false);
  await S.waitSim(0.4);
  const kept = D.region('gnaw').amounts[id];
  const ring = hud().chewRing;
  if (!(kept > 0.3) || !ring || Math.abs(ring.progress - kept) > 0.06) throw new Error(`letting go lost the progress: ${kept}, ring ${JSON.stringify(ring)}`);
  await S.waitSim(0.5);
  if (D.region('gnaw').amounts[id] !== kept) throw new Error('the progress moved while let go');
  note(`${id}: let go at ${kept}, ring ${JSON.stringify(ring)}`);
  if (opts.afterLetGo) await opts.afterLetGo();
  D.input('gnaw', true);
  let done = null;
  const t1 = now();
  while (!done && now() - t1 < 6) {
    i = await chewFor(cams, name, 0.2, i);
    done = since(t0, 'gnaw:done').find((e) => e.data.id === id) ?? null;
  }
  if (!done) throw new Error(`${id} never came through`);
  const stages = since(t0, 'gnaw:stage').filter((e) => e.data.id === id).map((e) => e.data.stage);
  if (stages.join() !== '1,2') throw new Error(`the binding's steps on ${id}: ${stages}`);
  result[name] = { gap: +gap.toFixed(4), kept, stages, frames: i };
  return { cams, bite, done };
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.region('movePreset', { name: 'weighty' });
  for (const k of ['move', 'gnaw', 'sneak', 'sprint']) D.input(k, k === 'move' ? [0, 0] : false);

  const after = async (cams, name) => {
    // The snap: three stills after the binding gives, then let go.
    for (let k = 0; k < 4; k++) {
      await S.waitSim(0.1);
      await shoot(cams, `${name}_snap`, k);
    }
    D.input('gnaw', false);
    await S.waitSim(0.2);
  };
  const a = await runChew('rope', 's_rope', 'lab_rope', 'Chew through the rope', 'gnaw_fibre_mid', 1);
  await after(a.cams, 'rope');
  const b = await runChew('wire', 's_wire', 'lab_wire', 'Bite the wire', 'gnaw_hard_low', 1);
  await after(b.cams, 'wire');
  const c = await runChew('card', 's_card', 'lab_card', 'Chew through the cardboard', 'gnaw_chip_mid', -1, { behind: true });
  await after(c.cams, 'card');

  // ---- The trapped rat: Kobu by a rope to the stake, on her left.
  const at = D.region('anchorPos', { name: 'a_rat' });
  D.region('escort', { op: 'spawn', at, yaw: -Math.PI / 2, stuck: true });
  await S.until('Kobu stuck', () => D.region('escort')?.stuck === true, 3);
  const r = await runChew('rat', 's_rat', 'lab_snare', 'Free Kobu', 'gnaw_fibre_mid', 1, {
    afterLetGo: async () => {
      const e = D.region('escort');
      if (e.rescue.helped) throw new Error('he still strains with the teeth off');
      await S.waitSim(0.2);
    },
  });
  const e0 = D.region('escort');
  if (e0.rescue.stage !== 3 || e0.stuck) throw new Error(`Kobu not freed: ${JSON.stringify(e0.rescue)}`);
  if (player().mode !== 'gnaw') throw new Error(`the beat holds the verb: ${player().mode}`);
  // ---- The release from one camera: every 0.1 s through the beat; the key is let go at once.
  D.input('gnaw', false);
  const camR = { release: { pos: [r.bite[0] - 0.42, 0.13, r.bite[2] - 0.32], target: [r.bite[0] - 0.02, 0.05, r.bite[2] - 0.1] } };
  const tr = r.done.t;
  let k = 0;
  const phases = [];
  while (now() - tr < 2.4 && k < 25) {
    while (now() - tr < k * 0.1 - 1e-6) await S.frames(1);
    await shoot(camR, 'release', k);
    const p = D.region('escort').rescue.phase;
    if (phases[phases.length - 1] !== p) phases.push(p);
    k++;
  }
  note(`release phases ${phases.join(' > ')}`);
  // He walks on from her side: no jump back to where he was held when the beat hands him to his follower.
  let at0 = D.region('escort').pos;
  let jump = 0;
  const tj = now();
  while (now() - tj < 1) {
    await S.frames(1);
    const p = D.region('escort').pos;
    jump = Math.max(jump, Math.hypot(p[0] - at0[0], p[2] - at0[2]));
    at0 = p;
  }
  if (jump > 0.03) throw new Error(`Kobu jumped ${jump.toFixed(3)} m in one frame after the beat`);
  result.jump = +jump.toFixed(4);
  for (const want of ['come', 'nuzzle']) if (!phases.includes(want)) throw new Error(`no ${want} phase: ${phases}`);
  if (D.region('escort').state === 'stuck') throw new Error('still stuck');
  await S.until('the beat over and the input back', () => player().mode === 'ground', 3);
  const pos0 = [...player().pos];
  D.input('move', [0, -1]);
  await S.waitSim(1);
  D.input('move', [0, 0]);
  const moved = Math.hypot(player().pos[0] - pos0[0], player().pos[2] - pos0[2]);
  if (moved < 0.05) throw new Error(`no input after the beat: ${JSON.stringify(player())} ${JSON.stringify(pos0)}`.slice(0, 900));
  result.release = { phases, moved: +moved.toFixed(3) };

  // Rows of 8 tiles: a sheet stays about 1600 px wide.
  const rows = (label, list) => {
    const out = [];
    for (let i = 0; i < list.length; i += 8) out.push({ label: `${label} ${(i * 0.1).toFixed(1)} s on`, shots: list.slice(i, i + 8) });
    return out;
  };
  const times = Array.from({ length: 8 }, (_, i) => `+${(i * 0.1).toFixed(1)}`);
  const sheets = ['rope', 'wire', 'card', 'rat'].map((n) => ({
    name: `sheet_gnaw_${n}`,
    title: `Chew: ${n}`,
    subtitle: 'a still every 0.1 s of the chew (the hold, a let go, the hold to the end), then the snap',
    times,
    tile: [180, 120],
    rows: [...rows('side', (shots[`${n}_side`] || []).slice(0, 24)), ...rows('front', (shots[`${n}_front`] || []).slice(0, 16)), ...(n === 'rat' ? [] : rows('snap', shots[`${n}_snap_side`] || []))],
  }));
  sheets.push({ name: 'sheet_gnaw_release', title: 'The release', subtitle: 'every 0.1 s from the binding giving', times, tile: [180, 120], rows: rows('release', shots.release_release || []) });
  return { ok: true, log, summary: { ...result, sheets } };
} catch (e) {
  D.input('gnaw', false);
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
