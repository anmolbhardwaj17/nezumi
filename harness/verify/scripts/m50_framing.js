// P6-039 M50 "Oath of the Gutter" framing (page side: the body of an async function). The real bot (M50.solution.ts, input only) plays
// the whole run; this script only reads. Every 0.25 s of sim time from the first frame to the ceremony:
//   - Haru in the lens on every sample and clear of the subtitle box; the lens 0.25 m or more from him;
//   - during each cameo's talk (Kobu, Denki, Karasu, from 1 s after its first line) the speaker and Haru both in the lens, the
//     two-shot on and neither nearer the lens than TALK_LENS;
//   - the crew (morning_sweeper, morning_shopkeeper) sampled at four heights on every sample whether or not they were in frame
//     before (a man who walks into the lens counts from that sample): inside the lens each stands 0.45 m or more from it in play, 1 m
//     in a talk, and none may cover Haru's screen spot (a body between the lens and the rat);
// The story cut: from the moment the region changes, the loading screen is up (screen 'loading') and shows a tip until the den is
// ready; `summary.cut` quotes the frames; a frame with the screen down while the old region is still loaded after the fade fails.
// Save read at the end: rank and oath_feast. Negative control NEZUMI_QUERY=m50framingneg=1 stages a lens beside the shopkeeper in the
// arcade step (his body against the lens): the check must fail on him.
// P7-191: Karasu's talk (m50_nest) is the M50_karasu cutscene now (outro_framing.js case M50 checks its frames): samples while a
// cutscene plays are skipped, and that talk must have played its cutscene to the end instead of a two-shot.
// The sampled sheet (sheet_m50_framing): a still at each step, through each cameo's talk, and at every sample up the walkway ladder's top.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]m50framingneg=1/.test(location.search);
const M = () => D.mission('state');
const log = [];
const summary = { neg: NEG };
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const MAN_H = [0.15, 0.5, 1.0, 1.5];
const TALK_LENS = 0.6;
const KOBU = [2.5, 0.09, -3.15];
const DENKI = [5.6, 0.09, 6.5];
const anchorKarasu = D.region('anchorPos', { name: 'karasu_perch' });
const KARASU = anchorKarasu ? [anchorKarasu[0], anchorKarasu[1] + 0.12, anchorKarasu[2]] : [14.7, 1.3, 11.3];
const TALKS = { m50_kobu: KOBU, m50_denki: DENKI, m50_nest: KARASU };
const TALK_CUTS = { m50_nest: 'M50_karasu' };
const cutEnds = [];
let playingCut = null;
const inLens = (q, H) => q && q.on && q.y > H * 0.04 && q.y < H * 0.98;
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
D.ui('setting', { path: 'access.subtitles', value: true });
let done = false;
let res = null;
D.autopilot('M50', { timeScale: 4, timeoutMs: 500000 }).then((r) => {
  done = true;
  res = r;
});
const problems = [];
const men = { seen: 0, ids: new Set(), nearest: Infinity, inFrame: {} };
const per = {};
const cut = { frames: [], loadStart: null, tipSeen: false, tipAtEnd: false, regionChange: null, lastScreenBefore: null, downAfterRegionChange: 0 };
const stills = { steps: [], talks: [], ladder: [] };
const ladder = { samples: 0, nearest: Infinity };
let stillObj = null;
const stepFirst = {};
const talkStills = {};
const talkOnFirst = {};
let talkStillAt = -9;
let samples = 0;
let nextAt = 0;
let negDone = false;
let lastRegion = null;
const t0 = S.clock().t;
for (let i = 0; i < 500000 && !done; i++) {
  await S.frames(1);
  const st = D.state();
  const m = M();
  const ui = D.ui('state');
  const obj = m.objective?.id ?? 'none';
  const region = st.region;
  // The story cut: every frame from the home step to the mat.
  if (obj === 'm50_home' || (obj === 'm50_mat' && cut.frames.length && !cut.done)) {
    const ld = ui.loading ?? {};
    const screen = ui.screen;
    if (screen === 'loading' && cut.loadStart === null) cut.loadStart = S.clock().t;
    if (screen === 'loading' && (ld.tip || ld.tipId)) cut.tipSeen = true;
    if (lastRegion && region !== lastRegion) {
      cut.regionChange = { t: S.clock().t, from: lastRegion, to: region, screen };
      if (screen !== 'loading' && !ui.fade && !ld.visible) problems.push(`the region changed to ${region} with the screen down (${screen})`);
    }
    if (cut.frames.length < 80 || screen !== cut.frames[cut.frames.length - 1]?.screen || region !== cut.frames[cut.frames.length - 1]?.region) {
      cut.frames.push({ t: +S.clock().t.toFixed(2), obj, region, screen, fade: ui.fade ?? null, tip: ld.tip ? 1 : 0 });
    }
    if (cut.regionChange && obj === 'm50_mat' && screen !== 'loading') cut.done = true;
  }
  lastRegion = region ?? lastRegion;
  // A cutscene's end, read right after it (the event ring is short): its id and whether it was skipped.
  if (ui.cutscene?.playing) playingCut = ui.cutscene.id;
  else if (playingCut) {
    const end = D.events().filter((e) => e.type === 'cutscene:end' && e.data?.id === playingCut).pop();
    cutEnds.push(end ? end.data : { id: playingCut, ended: false });
    playingCut = null;
  }
  if (m.status !== 'running' || !st.player) continue;
  const t = S.clock().t - t0;
  if (t < nextAt) continue;
  nextAt = Math.floor(t / 0.25 + 1e-6) * 0.25 + 0.25;
  // Off the playable view: the loading screen and the den ceremony (the ending task's frames).
  if (ui.screen === 'loading' || obj === 'm50_ending' || obj === 'none') continue;
  if (ui.cutscene?.playing) continue;
  if (NEG && obj === 'm50_arcade') {
    const man = (D.region('aiState') || []).find((g) => g && g.id === 'morning_shopkeeper');
    if (man) D.setCamera({ pos: [man.pos[0] + 0.1, 1.2, man.pos[2] + 0.5], target: [man.pos[0], 1.0, man.pos[2]] });
    if (!negDone) note('NEG: a staged lens 0.5 m from the shopkeeper, moving with him');
    negDone = true;
  }
  samples++;
  const ps = (per[obj] = per[obj] || { samples: 0, men: 0 });
  ps.samples++;
  const p = st.player.pos;
  const speaker = TALKS[obj];
  const guards = (D.region('aiState') || []).filter((g) => g && g.pos);
  const pts = [[p[0], p[1] + 0.06, p[2]], ...(speaker ? [speaker] : [[0, -50, 0]]), ...guards.flatMap((g) => MAN_H.map((h) => [g.pos[0], g.pos[1] + h, g.pos[2]]))];
  const sc = D.region('screenOf', { points: pts });
  if (!sc || !sc.pts) continue;
  const H = sc.h;
  const haru = sc.pts[0];
  if (!inLens(haru, H)) problems.push(`${t.toFixed(2)} ${obj}: Haru is not in the lens at ${p.map((n) => n.toFixed(2))} ${st.player.mode} (${JSON.stringify(haru)}, h ${H})`);
  if (haru.front && haru.dist < 0.25) {
    const ci = D.region('cameraInfo');
    problems.push(`${t.toFixed(2)} ${obj}: the lens is ${haru.dist} m from Haru (${st.player.mode}; at ${p.map((n) => +n.toFixed(2))}; camera ${ci?.pos?.map((n) => +n.toFixed(2))}, arm ${ci?.length?.toFixed(2)}, lift ${ci?.lift?.toFixed(2)}, through ${ci?.through}, manual ${ci?.manual}; talk shot ${JSON.stringify(D.mission('talkShot')?.changes?.slice(-2) ?? null)})`);
  }
  const q = subRect();
  if (q && haru.on && inRect(q, haru.x, haru.y)) problems.push(`${t.toFixed(2)} ${obj}: the subtitle box is over Haru`);
  if (speaker && q) {
    // The two-shot from a line up: the speaker in the lens, both rats TALK_LENS or more from the lens.
    const shot = D.mission('talkShot');
    const sp = sc.pts[1];
    if (shot && shot.on) {
      ps.shotOn = (ps.shotOn || 0) + 1;
      if (!inLens(sp, H)) problems.push(`${t.toFixed(2)} ${obj}: the speaker is not in the lens (${JSON.stringify(sp)})`);
      else if (Math.min(haru.dist, sp.dist) < TALK_LENS - 0.02) problems.push(`${t.toFixed(2)} ${obj}: the two-shot is ${Math.min(haru.dist, sp.dist)} m from a rat`);
      if (inRect(q, sp.x, sp.y)) problems.push(`${t.toFixed(2)} ${obj}: the subtitle box is over the speaker`);
    }
  }
  guards.forEach((g, gi) => {
    const all = MAN_H.map((_, k) => sc.pts[2 + gi * MAN_H.length + k]);
    const seen = all.filter((x) => inLens(x, H));
    if (!seen.length) return;
    men.seen++;
    ps.men++;
    men.ids.add(g.id);
    men.inFrame[g.id] = (men.inFrame[g.id] || 0) + 1;
    const dist = Math.min(...seen.map((s) => s.dist));
    men.nearest = Math.min(men.nearest, dist);
    if (dist < (speaker ? 1.0 : 0.45)) problems.push(`${t.toFixed(2)} ${obj}: ${g.id} is ${dist} m from the lens`);
    // A body between the lens and Haru's feet covers him: his screen spot inside the man's screen span and nearer to the lens.
    const ys = seen.map((s) => s.y);
    const xs = seen.map((s) => s.x);
    if (haru.on && haru.x > Math.min(...xs) - 40 && haru.x < Math.max(...xs) + 40 && haru.y > Math.min(...ys) && haru.y < Math.max(...ys) && dist < haru.dist - 0.2) problems.push(`${t.toFixed(2)} ${obj}: ${g.id} stands over Haru on screen`);
  });
  // The sheet's stills (reads only; every sample above is judged whether or not it gets one).
  const onLadder = st.player.mode === 'climb' && p[1] > 4.3 && obj === 'm50_walkway';
  if (onLadder) {
    ladder.samples++;
    ladder.nearest = Math.min(ladder.nearest, haru.dist);
    if (stills.ladder.length < 12) {
      const name = `m50_framing_ladder_${String(stills.ladder.length).padStart(2, '0')}`;
      await S.shot(name);
      stills.ladder.push(name);
    }
  } else if (speaker && q && D.mission('talkShot')?.on && (talkStills[obj] || 0) < 2 && t - talkStillAt >= 3 && t - (talkOnFirst[obj] ??= t) >= 1) {
    // Two a talk, from its first seconds: the page check on a `_talk_` still reads the shot after the wait, and a last line can end in it.
    talkStills[obj] = (talkStills[obj] || 0) + 1;
    talkStillAt = t;
    const name = `m50_framing_talk_${String(stills.talks.length).padStart(2, '0')}`;
    await S.shot(name);
    stills.talks.push(name);
  } else if (obj !== stillObj && obj !== 'm50_home' && obj !== 'm50_mat' && t - (stepFirst[obj] ??= t) >= 2) {
    // Two seconds into the step: the first frames of a step can still be under the region's loading cover.
    stillObj = obj;
    const name = `m50_framing_${obj}`;
    await S.shot(name);
    stills.steps.push(name);
  }
}
// Each cameo's talk really was on its two-shot: the checks above only judge a shot that is on, so a talk that never took one must fail.
for (const [talk, id] of Object.entries(TALK_CUTS)) if (!cutEnds.some((d) => d.id === id && !d.skipped)) problems.push(`${talk}: its cutscene ${id} did not play to its end (${JSON.stringify(cutEnds)})`);
summary.cutEnds = cutEnds;
for (const talk of Object.keys(TALKS)) if (!TALK_CUTS[talk] && !per[talk]?.shotOn) problems.push(`${talk}: the talk two-shot never came on (${per[talk]?.samples ?? 0} samples in the step)`);
summary.samples = samples;
summary.perStep = per;
summary.men = { seen: men.seen, ids: [...men.ids], nearest: Number.isFinite(men.nearest) ? +men.nearest.toFixed(2) : null, inFrame: men.inFrame };
summary.cut = { regionChange: cut.regionChange, tipSeen: cut.tipSeen, frames: cut.frames.filter((f, i, a) => i === 0 || f.screen !== a[i - 1].screen || f.region !== a[i - 1].region).slice(0, 12) };
summary.ladder = { samples: ladder.samples, nearest: Number.isFinite(ladder.nearest) ? +ladder.nearest.toFixed(2) : null };
const rows = (label, list) => Array.from({ length: Math.ceil(list.length / 6) }, (_, k) => ({ label: k ? '' : label, shots: list.slice(k * 6, k * 6 + 6) }));
summary.sheets = [{ name: 'sheet_m50_framing', title: 'M50 framing: each step, the cameo talks and the top of the walkway ladder', subtitle: `${samples} samples every 0.25 s, ${problems.length} bad`, rows: [...rows('steps', stills.steps), ...rows('the talks', stills.talks), ...rows('the ladder', stills.ladder)] }];
summary.problems = problems.length;
const sv = D.mission('save');
summary.save = { cheese: sv?.cheese, rank: sv?.rank ?? null, dishes: sv?.dishes ?? null, M50: sv?.missions?.M50 ?? null };
const res0 = D.ui('state').results ?? null;
summary.results = res0 ? { grade: res0.grade, optional: res0.optional, cheese: res0.cheese } : null;
summary.bot = res ? { ok: res.ok, reason: res.reason, detections: res.detections } : null;
note(`save ${JSON.stringify(summary.save)} results ${JSON.stringify(summary.results)}`);
note(`framing: ${samples} samples every 0.25 s; per step ${JSON.stringify(per)}; crew in the lens ${men.seen} samples (${[...men.ids].join(', ')}, nearest ${summary.men.nearest} m, frames per man ${JSON.stringify(men.inFrame)}); ${problems.length} bad`);
note(`cut: ${JSON.stringify(summary.cut)}`);
for (const p of problems.slice(0, 12)) note(p);
if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
if (NEG) return { ok: false, reason: 'negative control: the lens against the shopkeeper was not caught', log, summary };
if (samples < 200) return { ok: false, reason: `framing: only ${samples} samples`, log, summary };
if (!res || !res.ok) return { ok: false, reason: `the bot did not finish: ${res && res.reason}`, log, summary };
if (!cut.regionChange) return { ok: false, reason: 'the story cut never changed the region', log, summary };
if (!cut.tipSeen) return { ok: false, reason: 'no tip on the loading screen of the story cut', log, summary };
if (summary.save.rank !== 'wakagashira') return { ok: false, reason: `rank ${summary.save.rank}`, log, summary };
if (!(summary.save.dishes || []).includes('oath_feast')) return { ok: false, reason: 'no oath_feast in the save', log, summary };
return { ok: true, log, summary };
