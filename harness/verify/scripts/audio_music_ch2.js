// P3-022 audio_music_ch2: the fight and rival chase music states (page-side script, mission LAB in the stealth lab).
// combat_lab and the Dobu-kai rats do not exist yet (P3-013, P3-014), so the fight is staged with the same bus events the
// combat systems will emit: region('fight', {on: true}) emits `fight:start` (the first wind-up), region('fight', {on:
// false, outcome}) `fight:end` (the last grunt flees); kind 'chase' emits `chase:start` / `chase:end`. P3-014 re-runs this
// check in combat_lab with real wind-ups.
// 1. Calm: the chapter bed, no fight layer yet.
// 2. The first wind-up: the fight state (mood 'fight', the fight layer mus_rat_fight at 1, playing its placeholder stem)
//    within 1 s, on the bed's bar grid; the HUD fight flag is on.
// 3. The last grunt flees: the fight state holds 4 s, then falls (mood hidden, the fight layer out over 3 s); the HUD flag
//    is off.
// 4. A rival chase: the chase layer plays mus_ambush_chase at 1 within 1 s; escaping plays the win stinger.
// Envelopes are wall clock (like the ambience fades), so the waits poll the probe with wall caps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const mus = () => st().music;
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const layer = (name) => mus().layers.find((l) => l.layer === name && !l.leaving);
const wallNow = () => performance.now() / 1000;
const quote = () => {
  const m = mus();
  return JSON.stringify({ mood: m.mood, track: m.track, combat: m.combat, layers: m.layers.map((l) => ({ layer: l.layer, id: l.id, mix: l.mix, target: l.target, leaving: l.leaving, source: l.source, playing: l.playing })) });
};
const waitWall = async (what, fn, sec) => {
  const w0 = wallNow();
  await S.until(what, fn, 600, { wallMs: sec * 1000, ctx: () => `music ${quote()}` });
  return wallNow() - w0;
};
const gridError = (l, elapsed) => {
  if (!l || l.offset === null || elapsed === null) return null;
  const d = (((l.offset - elapsed) % l.bar) + l.bar) % l.bar;
  return Math.min(d, l.bar - d);
};
const hudFight = () => D.region('health', {}).fight;

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10);
  await S.until('player on the ground', () => D.state().player && D.state().player.grounded, 16);
  if (D.state().mission !== 'LAB') return fail(`mission is ${D.state().mission}, not LAB`);

  // ---- 1. Calm: the bed only, no fight layer before the first fight.
  await waitWall('the calm bed at 1 and playing', () => mus().mood === 'calm' && layer('bed') && layer('bed').mix >= 0.999 && layer('bed').playing, 12);
  note(`calm: ${quote()}`);
  if (layer('fight')) return fail('a fight layer exists before any fight');

  // ---- 2. The first wind-up (staged: fight:start).
  const w0 = wallNow();
  const r0 = D.region('fight', { on: true, id: 'lab_fight', foes: 2, by: 'dobu_grunt' });
  let tMood = null;
  let tRise = null;
  await waitWall('the fight layer at 1 and playing', () => {
    const w = wallNow() - w0;
    if (tMood === null && mus().mood === 'fight') tMood = w;
    const f = layer('fight');
    if (tRise === null && f && f.mix >= 0.999) tRise = w;
    return f && f.mix >= 0.999 && f.playing;
  }, 3);
  // A chapter 1 mission (LAB) has no combat stems ready ahead (Chapter 2 missions prefetch them): the loop renders on the
  // first wind-up, in idle slices.
  const tPlay = wallNow() - w0;
  const f = layer('fight');
  const gF = gridError(f, mus().elapsed);
  note(`wind-up: region('fight') ${JSON.stringify(r0)}; mood fight after ${r2(tMood)} s, the fight layer at 1 after ${r2(tRise)} s (want under 1 s), its loop playing after ${r2(tPlay)} s (want under 1.5 s)`);
  note(`fight: ${quote()}; fight layer ${r3(gF)} s off the bed's bar grid (bar ${f.bar} s); HUD fight ${hudFight()}`);
  if (f.id !== 'mus_rat_fight' || f.source !== 'placeholder') return fail(`the fight layer plays ${f.id} from ${f.source}`);
  if (tRise > 1) return fail(`the fight state took ${r2(tRise)} s to rise (want under 1 s)`);
  if (tPlay > 1.5) return fail(`the fight loop started ${r2(tPlay)} s after the wind-up (want under 1.5 s)`);
  if ((layer('bed')?.target ?? 1) !== 0) return fail(`the bed target in a fight is ${layer('bed')?.target} (want 0)`);
  if (gF === null || gF > 0.05) return fail(`the fight layer is ${gF} s off the bed's bar grid`);
  if (hudFight() !== true) return fail('the HUD fight flag is off during the fight');

  // Hold the fight a moment (the grunts circling).
  const h0 = wallNow();
  await S.until('3 s of the fight', () => wallNow() - h0 >= 3, 600, { wallMs: 6000 });
  if (mus().mood !== 'fight' || layer('fight').mix < 0.999) return fail(`the fight state dropped while the fight was on: ${quote()}`);

  // ---- 3. The last grunt flees (staged: fight:end fled): the state holds 4 s, then falls.
  const e0 = wallNow();
  D.region('fight', { on: false, id: 'lab_fight', outcome: 'fled' });
  let lastFight = 0;
  let mixAtLast = null;
  await waitWall('the fight state to leave', () => {
    if (mus().mood === 'fight') {
      lastFight = wallNow() - e0;
      mixAtLast = layer('fight').mix;
      return false;
    }
    return true;
  }, 7);
  const tFall = wallNow() - e0;
  note(`grunt fled: mood fight until ${r2(lastFight)} s (fight layer ${mixAtLast}), ${mus().mood} at ${r2(tFall)} s (want 4 s); ${quote()}; HUD fight ${hudFight()}`);
  if (tFall < 4 || lastFight < 3.9) return fail(`the fight state left ${r2(tFall)} s after the last grunt fled (want 4 s)`);
  if (tFall > 4.4) return fail(`the fight state left ${r2(tFall)} s after the last grunt fled (want 4 s)`);
  if (mixAtLast < 0.999) return fail(`the fight layer fell before the 4 s hold ended (${mixAtLast})`);
  if (mus().mood !== 'hidden') return fail(`after the fight the mood is ${mus().mood} (want hidden)`);
  if (hudFight() !== false) return fail('the HUD fight flag is still on after the fight ended');
  await waitWall('the fight layer out', () => layer('fight').mix <= 0.001 && layer('bed').mix >= 0.999, 5);
  const tOut = wallNow() - e0;
  note(`fight layer out and the bed back ${r2(tOut)} s after the flee (4 s hold + 3 s)`);
  if (tOut > 4 + 3 * 1.15 + 0.4) return fail(`the fight layer took ${r2(tOut - 4)} s to fade after the hold (want 3 s)`);

  // ---- 4. A rival chase: its own loop on the chase layer; escaping plays the win stinger.
  const c0 = wallNow();
  D.region('fight', { kind: 'chase', on: true, id: 'lab_thief', by: 'dobu_thief' });
  let tChase = null;
  await waitWall('the rival chase loop at 1 and playing', () => {
    const c = layer('chase');
    const at1 = mus().mood === 'rival_chase' && c && c.id === 'mus_ambush_chase' && c.mix >= 0.999;
    if (tChase === null && at1) tChase = wallNow() - c0;
    return at1 && c.playing;
  }, 3);
  const tChasePlay = wallNow() - c0;
  note(`rival chase: the chase layer at 1 with mus_ambush_chase after ${r2(tChase)} s, playing after ${r2(tChasePlay)} s; ${quote()}`);
  if (tChase > 1) return fail(`the rival chase took ${r2(tChase)} s to rise (want under 1 s)`);
  if (tChasePlay > 1.5) return fail(`the rival chase loop started ${r2(tChasePlay)} s after the chase began (want under 1.5 s)`);
  D.region('fight', { kind: 'chase', on: false, id: 'lab_thief', outcome: 'escaped' });
  await waitWall('the win stinger', () => mus().stingers.some((s) => s.kind === 'win'), 2);
  note(`escaped: stingers ${JSON.stringify(mus().stingers)}`);
  await waitWall('the rival chase to leave', () => mus().mood !== 'rival_chase', 7);
  note(`after the chase: ${quote()}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
