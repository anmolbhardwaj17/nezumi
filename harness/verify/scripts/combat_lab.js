// P3-014 Dobu-kai rivals in combat_lab (GAME.md "Chapter 2 systems", Dobu-kai rats). Page side: the body of an async
// function. The case comes from window.__combatLab.case (a scenario eval step):
//   1v1, 1v3  grunts spawned aware round the arena (`region('rivals', {op: 'spawn'})`, staging); the input only fight bot
//             (`debug.fightBot`, makeSafeDebug: it reads the rivals' positions and wind-up phases and presses dodge, attack
//             and move) must win within 60 s of sim on Weighty. Quotes the sim time and the pips left. Checks the fight
//             events (fight:start on the first windup, fight:end won), one attack token at a time (never two rats in a
//             windup or strike on the same step), the HUD rat eyes and the barks.
//   still     one grunt and Haru standing still: knocked out by its bites (cause health, source bite: or lunge:grunt).
//   gap       Haru sprints from `gap_run` into the pocket through the 9 cm slot with a grunt hunting him from behind: the
//             grunt stops at the slot (rival:blocked too_big), never gets past the partition, and loses him (rival:state
//             to return, reason lost, after 5 s unseen).
//   seq_bite, seq_lunge  frame sequences of the grunt's telegraphs from the side (HUD off): a forced windup (staging
//             `region('rivals', {op: 'windup'})`) shot on exact sim holds from the windup through the strike.
// Haru is driven ONLY through debug.input (and the bot); staging is the spawn, the respawn and the forced windup.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__combatLab || { case: '1v1' };
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const rivals = () => D.region('rivals') || { rats: [], fights: [], log: [] };
const player = () => D.state().player;
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, rivals: rivals(), ...extra });

D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: C.case.startsWith('seq') ? false : true });

const spawnAt = {
  '1v1': [{ id: 'grunt_1', anchor: 'grunt_n', aware: true }],
  '1v3': [
    { id: 'grunt_1', anchor: 'grunt_n', aware: true },
    { id: 'grunt_2', anchor: 'grunt_nw', aware: true },
    { id: 'grunt_3', anchor: 'grunt_ne', aware: true },
  ],
  still: [{ id: 'grunt_1', anchor: 'grunt_n', aware: true }],
};

if (C.case === '1v1' || C.case === '1v3') {
  // Load the bot's module now (with no rivals it returns at once): the real run must start on the same step every time.
  await D.fightBot({ timeout: 0 });
  await S.freshStart('start', 0.5);
  D.region('health', { refill: true });
  const t0 = mark();
  D.region('rivals', { op: 'spawn', rats: spawnAt[C.case] });
  note(`spawned ${spawnAt[C.case].length} grunt(s) on Weighty`);
  // Watch the first windup: the HUD eye of a rat, the fight state on, a shot of the telegraph.
  const first = await S.until('the first windup', () => rivals().rats.find((r) => r.phase === 'windup'), 15);
  await S.shot(`combat_${C.case}_windup`);
  const hud = D.ui('state').hud;
  const ratEyes = (hud.eyes || []).filter((e) => e.source === 'rat');
  note(`first windup: ${first.id} ${first.attack} at ${first.dist} m; HUD rat eyes ${ratEyes.length} (${ratEyes.map((e) => e.kind).join(',')})`);
  // The bot from here: input only, through makeSafeDebug.
  const tb = now();
  const bot = await D.fightBot({ timeout: 60 });
  const simTime = Number((now() - t0 > 0 ? now() - tb : bot.sim).toFixed(2));
  note(`bot: ok ${bot.ok} in ${bot.sim.toFixed(2)} s of sim, pips ${bot.pips}/${bot.max}, beaten ${bot.beaten}, dodges ${bot.dodges}, lunges ${bot.lunges}, bites ${bot.bites}${bot.reason ? `, ${bot.reason}` : ''}`);
  // Back to the middle of the arena (input only) for the shot of the empty floor: the fight may end by a wall.
  const mid = D.region('anchorPos', { name: 'arena' });
  for (let i = 0; i < 400 && flat(player().pos, mid) > 0.15; i++) {
    const p = player().pos;
    const yaw = D.region('cameraYaw');
    const dx = mid[0] - p[0];
    const dz = mid[2] - p[2];
    const l = Math.hypot(dx, dz);
    const f = [Math.sin(yaw), Math.cos(yaw)];
    const r = [-Math.cos(yaw), Math.sin(yaw)];
    D.input('move', [(dx * r[0] + dz * r[1]) / l, (dx * f[0] + dz * f[1]) / l]);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(1.0);
  await S.shot(`combat_${C.case}_won`);
  const ev = since(t0);
  const starts = ev.filter((e) => e.type === 'fight:start');
  const ends = ev.filter((e) => e.type === 'fight:end');
  const windups = ev.filter((e) => e.type === 'rival:attack' && e.data.phase === 'windup');
  const strikes = ev.filter((e) => e.type === 'rival:attack' && e.data.phase === 'strike');
  const dodged = ev.filter((e) => e.type === 'rival:attack' && e.data.phase === 'dodged');
  const barks = ev.filter((e) => e.type === 'rival:bark').map((e) => `${e.data.id}:${e.data.state}`);
  const lines = ev.filter((e) => e.type === 'dialogue:line').map((e) => e.data.dialogue);
  const hurt = ev.filter((e) => e.type === 'player:hurt').map((e) => e.data.source);
  // One token: no two windup or strike phases of different rats overlap (from the system's own log, step exact).
  const rl = rivals().log;
  let overlap = 0;
  const open = new Map();
  for (const e of rl) {
    if (e.kind === 'windup') {
      for (const [id] of open) if (id !== e.id) overlap++;
      open.set(e.id, e.t);
    } else if (e.kind === 'hit' || e.kind === 'miss' || e.kind === 'hurt' || e.kind === 'beaten') open.delete(e.id);
  }
  const metrics = {
    case: C.case,
    ok: bot.ok,
    sim: Number(bot.sim.toFixed(2)),
    pips: bot.pips,
    max: bot.max,
    beaten: bot.beaten,
    dodges: bot.dodges,
    dodged: dodged.length,
    lunges: bot.lunges,
    bites: bot.bites,
    windups: windups.length,
    strikes: strikes.length,
    hurt,
    tokenOverlap: overlap,
    fightStart: starts.map((e) => e.data),
    fightEnd: ends.map((e) => e.data),
    barks: [...new Set(barks)],
    lines: [...new Set(lines)].filter((l) => l && l.includes('dobu')),
    ratEyes: ratEyes.map((e) => ({ id: e.id, kind: e.kind, shown: e.shown })),
    ratPips: ((hud.fight || {}).foes || []).map((f) => ({ id: f.id, health: f.health })),
    botLog: bot.log.slice(-40),
  };
  if (!bot.ok) return fail(`the bot did not win: ${bot.reason}`, { metrics });
  if (bot.sim > 60) return fail(`the bot took ${bot.sim} s`, { metrics });
  if (starts.length < 1 || !(starts[0].data.foes >= 1)) return fail('no fight:start on the first windup', { metrics });
  if (!ends.some((e) => e.data.outcome === 'won')) return fail(`no fight:end won (${JSON.stringify(ends.map((e) => e.data))})`, { metrics });
  if (overlap > 0) return fail(`two rats attacked at once ${overlap} times (one token per group)`, { metrics });
  // P4-067: a rival fighting Haru shows its health pips over its head in place of its detection eye.
  const ratPips = ((hud.fight || {}).foes || []).length;
  if (ratEyes.length < 1 && ratPips < 1) return fail('no HUD eye or health pips for the rat', { metrics });
  if (!barks.some((b) => b.endsWith(':fight'))) return fail('no fight bark', { metrics });
  note(`fight events: start ${JSON.stringify(starts[0].data)}, end ${JSON.stringify(ends.at(-1).data)}; barks ${metrics.barks.join(' ')}`);
  return { ok: true, metrics, log };
}

if (C.case === 'still') {
  await S.freshStart('start', 0.5);
  D.region('health', { refill: true });
  const t0 = mark();
  const ts = now();
  D.region('rivals', { op: 'spawn', rats: spawnAt.still });
  const ko = await S.until('a knock out', () => since(t0, 'player:knockout')[0], 40);
  const hurt = since(t0, 'player:hurt').map((e) => ({ t: Number((e.t - ts).toFixed(2)), source: e.data.source, pips: e.data.pips }));
  const metrics = { case: 'still', koAfter: Number((ko.t - ts).toFixed(2)), cause: ko.data.cause, hurt, windups: since(t0, 'rival:attack').filter((e) => e.data.phase === 'windup').length };
  note(`knocked out after ${metrics.koAfter} s (${ko.data.cause}); hits ${hurt.map((h) => `${h.source}@${h.t}`).join(' ')}`);
  await S.waitSim(0.3);
  await S.shot('combat_still_ko');
  if (ko.data.cause !== 'health') return fail(`knock out cause ${ko.data.cause}`, { metrics });
  if (!hurt.length || !hurt.every((h) => /^(bite|lunge):grunt_1$/.test(h.source))) return fail('the hits did not all come from the grunt', { metrics });
  D.region('rivals', { op: 'remove' });
  return { ok: true, metrics, log };
}

if (C.case === 'gap') {
  await S.freshStart('gap_run', 0.5);
  D.region('health', { refill: true });
  const t0 = mark();
  const ts = now();
  D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_1', anchor: 'gap_grunt', aware: true }] });
  const gapZ = D.region('anchorPos', { name: 'gap_mouth' })[2];
  const inside = D.region('anchorPos', { name: 'pocket_in' });
  // Sprint at the slot (straight north: the camera faces the slot from the spawn), the crawl through, then a few steps in.
  D.input('sprint', true);
  D.input('move', [0, 1]);
  await S.until('Haru in the slot', () => player().mode === 'squeeze', 6);
  D.input('sprint', false);
  note(`squeezing at ${player().pos.map((n) => n.toFixed(2))}`);
  await S.until('Haru through the slot', () => player().mode === 'ground' && player().pos[2] > gapZ + 0.2, 8);
  D.input('move', [0, 0]);
  // Two steps on into the pocket, off the slot's line, then stand still.
  const tIn = now();
  for (let i = 0; i < 90 && flat(player().pos, inside) > 0.08; i++) {
    const p = player().pos;
    const yaw = D.region('cameraYaw');
    const dx = inside[0] - p[0];
    const dz = inside[2] - p[2];
    const l = Math.hypot(dx, dz);
    const f = [Math.sin(yaw), Math.cos(yaw)];
    const r = [-Math.cos(yaw), Math.sin(yaw)];
    D.input('move', [((dx * r[0] + dz * r[1]) / l) * 0.5, ((dx * f[0] + dz * f[1]) / l) * 0.5]);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  note(`in the pocket after ${(now() - tIn).toFixed(2)} s at ${player().pos.map((n) => n.toFixed(2))}`);
  // The grunt: blocked at the slot (too_big), never past the partition, then it loses him.
  let maxZ = -9;
  const mouth = D.region('anchorPos', { name: 'gap_mouth' });
  let atMouth = 9;
  let shotMouth = false;
  let lost = null;
  await S.until('the grunt to lose Haru', () => {
    const g = rivals().rats[0];
    if (g) maxZ = Math.max(maxZ, g.pos[2]);
    if (g && g.mode === 'blocked') atMouth = Math.min(atMouth, flat(g.pos, mouth));
    lost = since(t0, 'rival:state').find((e) => e.data.to === 'return' && e.data.reason === 'lost') || null;
    return lost || (!shotMouth && g && g.mode === 'blocked' && flat(g.pos, mouth) < 0.2 && g.speed < 0.05);
  }, 14);
  if (!lost) {
    // The grunt waiting at the slot it cannot pass, from the arena side (a fixed camera from here on).
    shotMouth = true;
    D.setCamera('pocket');
    await S.frames(2);
    await S.shot('combat_gap_mouth');
    await S.until('the grunt to lose Haru', () => {
      const g = rivals().rats[0];
      if (g) maxZ = Math.max(maxZ, g.pos[2]);
      lost = since(t0, 'rival:state').find((e) => e.data.to === 'return' && e.data.reason === 'lost') || null;
      return lost;
    }, 12);
  }
  const blocked = since(t0, 'rival:blocked');
  const g = rivals().rats[0];
  await S.waitSim(0.4);
  await S.shot('combat_gap_lost');
  const metrics = { case: 'gap', blocked: blocked.map((e) => e.data), lostAfter: Number((lost.t - ts).toFixed(2)), atMouth: Number(atMouth.toFixed(3)), grunt: g ? { pos: g.pos, mode: g.mode, unseen: g.unseen } : null, maxZ: Number(maxZ.toFixed(3)), partitionZ: gapZ, hurt: since(t0, 'player:hurt').length, barks: since(t0, 'rival:bark').map((e) => e.data.state) };
  note(`blocked ${JSON.stringify(metrics.blocked)}; lost after ${metrics.lostAfter} s; grunt max z ${metrics.maxZ} (partition face ${gapZ + 0.04})`);
  if (!blocked.some((e) => e.data.why === 'too_big' && e.data.gap === 'pocket_gap')) return fail('the grunt was never blocked too_big at pocket_gap', { metrics });
  if (maxZ > gapZ + 0.04 + 1e-3) return fail(`the grunt got past the partition face (z ${maxZ})`, { metrics });
  if (atMouth > 0.35) return fail(`the grunt lost him ${atMouth.toFixed(2)} m from the slot (it should wait at the mouth)`, { metrics });
  return { ok: true, metrics, log };
}

if (C.case === 'seq_bite' || C.case === 'seq_lunge') {
  const attack = C.case === 'seq_bite' ? 'bite' : 'lunge';
  D.hud(false);
  D.region('aiCones', { on: false });
  await S.freshStart('arena', 0.5);
  D.region('health', { refill: true });
  const a = D.region('anchorPos', { name: 'arena' });
  const gap = attack === 'bite' ? 0.42 : 0.7;
  D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_seq', at: [a[0], a[1], a[2] + gap], yaw: Math.PI }] });
  // A fixed camera on the grunt's right side, at rat height.
  const mid = a[2] + gap * 0.5 + 0.06;
  D.setCamera({ pos: [a[0] - 0.7, 0.12, mid], target: [a[0], 0.055, mid] });
  await S.waitSim(0.5);
  const t = await S.holdAt(S.clock().t + 1 / 60);
  // P5-052: the audio probe's log from the windup on (the call drains it).
  D.audio('log');
  D.region('rivals', { op: 'windup', id: 'grunt_seq', attack });
  const len = attack === 'bite' ? 0.35 + 0.15 : 0.6 + 0.3;
  const n = 7;
  const frames = [];
  for (let i = 0; i < n; i++) {
    const at = t + 2 / 60 + (len * i) / (n - 1);
    await S.holdAt(at);
    const r = rivals().rats[0];
    frames.push({ n: i + 1, t: Number((at - t).toFixed(3)), phase: r.phase, attack: r.attack, strikeIn: r.strikeIn });
    await S.shot(`combat_seq_${attack}_${i + 1}`);
  }
  S.release();
  // P5-052: the snap's sounds: the windup squeal (squeak) or growl, the strike's whoosh, and a bite that meets Haru chomps.
  await S.waitSim(0.3);
  const sounds = D.audio('log').events.filter((e) => e.type === 'sfx:play' && !/^sfx_rat_(step|land|skid|climb|ledge|balance|wade|gnaw_bite|rustle)_/.test(e.id)).map((e) => ({ id: e.id, synth: e.synth || null, t: Number(e.t.toFixed(3)) }));
  D.region('rivals', { op: 'remove' });
  D.hud(true);
  note(`frames ${frames.map((f) => `${f.n}:${f.phase}@${f.t}`).join(' ')}`);
  note(`sounds ${sounds.map((x) => `${x.id}:${x.synth}@${x.t}`).join(' ')}`);
  const phases = new Set(frames.map((f) => f.phase));
  if (!phases.has('windup') || !phases.has('strike')) return fail(`the sequence missed the windup or the strike (${[...phases].join(',')})`, { frames, sounds });
  const want = attack === 'bite' ? { sfx_rat_squeal_windup: 'squeak', sfx_combat_whoosh: 'whoosh' } : { sfx_dobu_growl_crouch: 'growl', sfx_rat_lunge: 'whoosh' };
  const files = sounds.some((x) => !x.synth);
  for (const [id, cls] of Object.entries(want)) {
    const got = sounds.find((x) => x.id === id);
    if (!got) return fail(`no ${id} in the ${attack} sequence`, { frames, sounds });
    if (!files && got.synth !== cls) return fail(`${id} played ${got.synth}, want ${cls}`, { frames, sounds });
  }
  const bite = sounds.find((x) => x.id === 'sfx_combat_bite');
  if (attack === 'bite' && !files && !(bite && bite.synth === 'chomp')) return fail(`the grunt's bite did not chomp (${JSON.stringify(sounds)})`, { frames, sounds });
  return { ok: true, frames, sounds, log };
}

if (C.case === 'music') {
  // P3-022 re-run with a real fight (mission FIGHTLAB in combat_lab: a mission's music director). The grunt's first windup
  // emits fight:start: the fight state rises within 1 s (wall clock envelopes); the bot wins: fight:end won plays the win
  // stinger and the state holds 4 s, then falls.
  const mus = () => D.audio('state').music;
  const layer = (name) => mus().layers.find((l) => l.layer === name && !l.leaving);
  const wallNow = () => performance.now() / 1000;
  const quote = () => {
    const m = mus();
    return JSON.stringify({ mood: m.mood, combat: m.combat, layers: m.layers.map((l) => ({ layer: l.layer, id: l.id, mix: l.mix, leaving: l.leaving, playing: l.playing })) });
  };
  const waitWall = (what, fn, sec) => S.until(what, fn, 600, { wallMs: sec * 1000, ctx: () => `music ${quote()}` });
  await S.until('a running AudioContext', () => D.audio('state').context.created && D.audio('state').context.state === 'running', 10);
  if (D.state().mission !== 'FIGHTLAB') return fail(`mission is ${D.state().mission}, not FIGHTLAB`);
  await waitWall('the calm bed at 1 and playing', () => mus().mood === 'calm' && layer('bed') && layer('bed').mix >= 0.999 && layer('bed').playing, 12);
  note(`calm: ${quote()}`);
  await D.fightBot({ timeout: 0 });
  D.region('health', { refill: true });
  const t0 = mark();
  D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_1', anchor: 'grunt_n', aware: true }] });
  const start = await S.until('fight:start from the first windup', () => since(t0, 'fight:start')[0], 15);
  const w0 = wallNow();
  let tRise = null;
  await waitWall('the fight layer at 1 and playing', () => {
    const f = layer('fight');
    if (tRise === null && f && f.mix >= 0.999) tRise = wallNow() - w0;
    return f && f.mix >= 0.999 && f.playing;
  }, 3);
  const tPlay = wallNow() - w0;
  const hudFight = D.region('health', {}).fight;
  note(`fight:start ${JSON.stringify(start.data)}: the fight layer at 1 after ${tRise.toFixed(2)} s (want under 1 s), playing after ${tPlay.toFixed(2)} s; HUD fight ${hudFight}; ${quote()}`);
  if (tRise > 1) return fail(`the fight state took ${tRise.toFixed(2)} s to rise`);
  if (hudFight !== true) return fail('the HUD fight flag is off in the fight');
  const bot = await D.fightBot({ timeout: 60 });
  note(`bot: ok ${bot.ok} in ${bot.sim.toFixed(2)} s, pips ${bot.pips}/${bot.max}`);
  if (!bot.ok) return fail(`the bot did not win: ${bot.reason}`);
  const end = await S.until('fight:end', () => since(t0, 'fight:end')[0], 5);
  const e0 = wallNow();
  await waitWall('the win stinger', () => mus().stingers.some((s) => s.kind === 'win'), 2);
  let lastFight = 0;
  await waitWall('the fight state to leave', () => {
    if (mus().mood === 'fight') {
      lastFight = wallNow() - e0;
      return false;
    }
    return true;
  }, 7);
  const tFall = wallNow() - e0;
  note(`fight:end ${JSON.stringify(end.data)}: win stinger; mood fight until ${lastFight.toFixed(2)} s, ${mus().mood} at ${tFall.toFixed(2)} s (want 4 s); HUD fight ${D.region('health', {}).fight}`);
  if (end.data.outcome !== 'won') return fail(`fight:end outcome ${end.data.outcome}`);
  if (tFall < 3.8 || tFall > 4.6) return fail(`the fight state left ${tFall.toFixed(2)} s after the win (want 4 s)`);
  if (D.region('health', {}).fight !== false) return fail('the HUD fight flag is still on after the fight');
  return { ok: true, metrics: { rise: Number(tRise.toFixed(2)), play: Number(tPlay.toFixed(2)), fall: Number(tFall.toFixed(2)), bot: { sim: bot.sim, pips: bot.pips } }, log };
}

if (C.case === 'leak') {
  // Spawning and removing rivals (three grunts and a thief) gives back every geometry and texture (the debug registry's
  // exact counts), after one warm up cycle for the cached rat shapes and programs.
  const cyc = async () => {
    D.region('rivals', { op: 'spawn', rats: [{ id: 'l1', anchor: 'grunt_n' }, { id: 'l2', anchor: 'grunt_nw' }, { id: 'l3', anchor: 'grunt_ne' }, { id: 'l4', kind: 'thief', anchor: 'arena' }] });
    await S.waitSim(0.5);
    D.region('rivals', { op: 'remove' });
    await S.frames(30);
    const m = D.region('memory', {});
    return { liveGeometries: m.liveGeometries, textures: m.textures, registryTextures: m.registryTextures };
  };
  await cyc();
  const base = await cyc();
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await cyc());
  note(`baseline ${JSON.stringify(base)}; cycles ${runs.map((r) => JSON.stringify(r)).join(' ')}`);
  const bad = runs.find((r) => r.liveGeometries !== base.liveGeometries || r.textures !== base.textures || r.registryTextures !== base.registryTextures);
  if (bad) return fail(`rivals leak: ${JSON.stringify(base)} -> ${JSON.stringify(bad)}`);
  return { ok: true, metrics: { base, runs }, log };
}

return fail(`unknown case ${C.case}`);
