// P6-037 M49's cutscenes M49_climb and M49_rescue (page side: the body of an async function; lockstep). window.__m49Cut picks the mode:
//   climb    the mission from its start: M49_climb plays on m49_climb (the opening objective); then phase 1's first moment is shot (m49_cut_phase1_start).
//   rescue   the mission from cp_phase3 (Shiro's fight), staging only: the brain is stopped and m49_phase3 is forced done (debug), so M49_rescue plays on
//            m49_end with no step between, as after the real win (the win itself is m49_skilled's job).
//   skip     as rescue, the cutscene skipped by holding Enter after its first shot; the save read back pays 100 cheese and owns silent_bell (quoted).
// Framing (climb and rescue) on the cutscene's own clock, every 0.25 s from its first frame to its last, each actor by its drawn body (Haru `ratPoints`, Tetsu the cast's `body`,
// Shiro `shiroBoss points`, never a mark): whole = every point inside the frame's sides and the letterbox bars and clear of the subtitle box, the lens 0.3 m or more (rats) or 0.45 m
// (Shiro) from it; face = the head inside and clear of the subtitle box; off = wholly out of the lens the whole shot; gone = not drawn; any = may be anywhere, but inside the lens
// never closer than the floors above and never under the subtitle box (the actor that walks across or enters the lens is sampled too). exit (Shiro in s5) = whole first, then
// out past a side edge only, never coming back, and wholly out for the shot's last 1 s. The speaker of a line on screen, no camera fallback. The subtitle of M49_410 reads exactly the STORY.md line.
// Stills m49_cut_<cut>_<shot>_<a|b> at 1 s in and 1 s before each shot's end, and a sheet. Negative control NEZUMI_QUERY=m49cutneg=1 replaces the camera of M49_rescue_s4 (a crop past Shiro) and must fail on exactly that.
const D = window.__nezumi.debug;
const S = window.__sim;
const MODE = ['climb', 'rescue', 'skip'].includes(window.__m49Cut) ? window.__m49Cut : 'climb';
const NEG = /[?&]m49cutneg=1/.test(location.search);
const log = [];
const summary = { mode: MODE, neg: NEG };
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const save = () => D.mission('save');
const ctx = () => `${M().status} ${M().objective?.id} | cut ${cut().playing ? `${cut().id} ${cut().shot} ${cut().shotT}` : 'none'} | ${ui().screen}`;
const fail = (reason) => ({ ok: false, reason: `${reason} (${ctx()})`, log, summary });
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const CROP = { from: { at: [18.0, 0.24, 2.3], look: { at: [17.2, 0.2, 1.9] }, fov: 34 }, to: { at: [18.0, 0.24, 2.3], look: { at: [17.2, 0.2, 1.9] }, fov: 34 }, ease: 'inOut' };
if (NEG) D.ui('cutsceneCamera', { shot: 'M49_rescue_s4', camera: CROP });
const WANT = {
  M49_climb_s1: { tetsu: 'whole', haru: 'any', shiro: 'off' },
  M49_climb_s2: { tetsu: 'face', haru: 'any', shiro: 'any' },
  M49_climb_s3: { tetsu: 'whole', haru: 'whole', shiro: 'any' },
  M49_climb_s4: { shiro: 'whole', tetsu: 'any', haru: 'any' },
  // The last shot ends on the game's own follow view: the tail's end may sit under the bottom bar there (summary.tailCrops); head, back and rump stay whole.
  M49_climb_s5: { haru: 'noTail', shiro: 'whole', tetsu: 'any' },
  M49_rescue_s1: { haru: 'whole', tetsu: 'whole', shiro: 'whole' },
  M49_rescue_s3: { tetsu: 'face', haru: 'any', shiro: 'any' },
  M49_rescue_s4: { tetsu: 'whole', shiro: 'whole', haru: 'any' },
  M49_rescue_s5: { haru: 'whole', tetsu: 'whole', shiro: 'exit' },
  M49_rescue_s7: { haru: 'whole', tetsu: 'any', shiro: 'gone' },
  M49_rescue_s8: { haru: 'whole', tetsu: 'whole', shiro: 'gone' },
};
const PAINTED = new Set(['M49_rescue_s2', 'M49_rescue_s6']);
const SPEAK = { tetsu: 'tetsu', haru: 'haru', ginko: null };
const NAMES = ['head', 'back', 'rump', 'tail middle', 'tail tip'];
const lastLine = (t0) => D.events().filter((e) => e.type === 'dialogue:line' && e.t >= t0).at(-1)?.data ?? null;
const subRect = () => {
  const sub = document.querySelector('.subtitle-box');
  return sub && !sub.hidden && sub.getBoundingClientRect().height > 2 ? sub.getBoundingClientRect() : null;
};
const inRect = (q, x, y) => !!q && x > q.left + 2 && x < q.right - 2 && y > q.top + 2 && y < q.bottom - 2;
const inFrame = (b, W, H) => b.on && b.x > W * 0.01 && b.x < W * 0.99 && b.y > H * 0.1 && b.y < H * 0.9;
const bodyOf = (who, cs) => {
  if (who === 'haru') {
    const b = D.region('ratPoints');
    return { pts: [b.head, b.back, b.hips, b.tail[b.tail.length >> 1], b.tail[b.tail.length - 1]], drawn: true };
  }
  if (who === 'tetsu') {
    const r = (cs.cast?.rats ?? []).find((x) => x.who === 'tetsu');
    if (!r) return { pts: [], drawn: false };
    const b = r.body;
    return { pts: [b.head, b.back, b.hips, b.tail[b.tail.length >> 1], b.tail[b.tail.length - 1]], drawn: true };
  }
  const p = D.region('shiroBoss', { op: 'points' });
  if (!p || !p.points) return { pts: [], drawn: false };
  return { pts: p.points.map((q) => q[1]), drawn: p.drawn !== false, names: p.points.map((q) => q[0]) };
};
const FLOOR = { haru: 0.3, tetsu: 0.3, shiro: 0.45 };

async function play(id) {
  D.ui('setting', { path: 'access.subtitles', value: true });
  const t0 = S.clock().t;
  const problems = [];
  const perShot = {};
  const crops = {};
  const exit = { whole: 0, partial: 0, out: 0, backIn: 0, lastOut: null };
  const stills = [];
  let samples = 0;
  let nextAt = 0;
  let subtitle = null;
  let lastShot = null;
  let tailCrops = 0;
  let shotStills = { a: false, b: false };
  await until(`${id} playing`, () => cut().playing && cut().id === id, 20, { wallMs: 60000 });
  const tl = cut().timeline || [];
  note(`${id} timeline ${JSON.stringify(tl.map((s) => [s.id, s.start, s.end]))}`);
  summary.timeline = tl.map((s) => [s.id, s.start, s.end]);
  while (cut().playing && cut().id === id) {
    const cs = cut();
    const ct = cs.t;
    const shot = cs.shot || '?';
    if (shot !== lastShot) {
      lastShot = shot;
      shotStills = { a: false, b: false };
    }
    if (ct >= nextAt) {
      nextAt = Math.floor(ct / 0.25 + 1e-6) * 0.25 + 0.25;
      samples++;
      const ps = (perShot[shot] = perShot[shot] || { samples: 0, whole: {}, face: {}, in: {}, minLens: {} });
      ps.samples++;
      const want = WANT[shot];
      if (cs.shotT >= 0.1 && want) {
        const bodies = {};
        const all = [];
        for (const who of ['haru', 'tetsu', 'shiro']) {
          const b = bodyOf(who, cs);
          bodies[who] = { b, at: all.length, n: b.pts.length };
          all.push(...b.pts);
        }
        const sc = D.region('screenOf', { points: all });
        const q = subRect();
        const W = sc.w;
        const H = sc.h;
        const tag = `${ct.toFixed(2)} ${shot}`;
        for (const who of ['haru', 'tetsu', 'shiro']) {
          const { b, at, n } = bodies[who];
          const pts = sc.pts.slice(at, at + n);
          const mode = want[who];
          const inside = pts.map((p) => inFrame(p, W, H));
          const anyIn = pts.some((p, k) => p.on && p.front !== false && p.x > -W * 0.02 && p.x < W * 1.02 && p.y > 0 && p.y < H);
          const lens = Math.min(...pts.map((p) => (p.front === false ? Infinity : p.dist)));
          if (Number.isFinite(lens)) ps.minLens[who] = Math.min(ps.minLens[who] ?? Infinity, lens);
          const tagW = `${tag} ${who}`;
          const crop = (k) => {
            const name = `${shot.replace(/^M49_/, '')} ${who} ${(b.names ? b.names[k] : NAMES[k])}`;
            crops[name] = (crops[name] || 0) + 1;
            problems.push(`${tagW}: ${b.names ? b.names[k] : NAMES[k]} is cut by the frame (${(pts[k].x / W).toFixed(2)}, ${(pts[k].y / H).toFixed(2)})`);
          };
          // The head of an actor inside the frame is never under the subtitle box (the rats' head: point 0; Shiro's: the skull point).
          const headIdx = b.names ? Math.max(0, b.names.findIndex((x) => /skull|head/.test(x))) : 0;
          if (q && pts[headIdx] && inRect(q, pts[headIdx].x, pts[headIdx].y)) problems.push(`${tagW}: the subtitle box is over ${who}'s face`);
          if (mode === 'gone') {
            if (b.drawn) problems.push(`${tagW}: drawn in a shot where he is gone`);
            continue;
          }
          if (!b.drawn) {
            if (mode === 'any' || mode === 'off') continue;
            problems.push(`${tagW}: not drawn`);
            continue;
          }
          if (mode === 'off') {
            if (anyIn) problems.push(`${tagW}: in the lens (he is off this shot)`);
            continue;
          }
          if (mode === 'whole') {
            inside.forEach((good, k) => {
              if (!good) crop(k);
            });
            if (inside.every(Boolean)) ps.whole[who] = (ps.whole[who] || 0) + 1;
            if (lens < FLOOR[who]) problems.push(`${tagW}: the lens is ${lens.toFixed(2)} m away`);
            continue;
          }
          if (mode === 'noTail') {
            inside.slice(0, 3).forEach((good, k) => {
              if (!good) crop(k);
            });
            if (inside.slice(0, 3).every(Boolean)) ps.whole[who] = (ps.whole[who] || 0) + 1;
            if (!inside[3] || !inside[4]) tailCrops++;
            if (lens < FLOOR[who]) problems.push(`${tagW}: the lens is ${lens.toFixed(2)} m away`);
            continue;
          }
          if (mode === 'face') {
            if (!inside[headIdx]) crop(headIdx);
            else ps.face[who] = (ps.face[who] || 0) + 1;
            if (lens < FLOOR[who]) problems.push(`${tagW}: the lens is ${lens.toFixed(2)} m away`);
            continue;
          }
          if (mode === 'exit') {
            const wholeNow = inside.every(Boolean);
            const noneNow = !anyIn;
            // Out only past a side edge: a point outside the frame sits inside the bars' height.
            pts.forEach((p, k) => {
              if (!inside[k] && p.on && (p.y < H * 0.1 || p.y > H * 0.9)) problems.push(`${tagW}: ${b.names[k]} leaves through the letterbox`);
            });
            if (wholeNow) {
              exit.whole++;
              if (exit.partial || exit.out) {
                exit.backIn++;
                problems.push(`${tagW}: he came back into the frame`);
              }
            } else if (noneNow) {
              exit.out++;
              exit.lastOut = cs.shotT;
            } else exit.partial++;
            if (lens < FLOOR.shiro) problems.push(`${tagW}: the lens is ${lens.toFixed(2)} m away`);
            continue;
          }
          // any: moving or still, by position: inside the lens never too near.
          if (anyIn && lens < FLOOR[who]) problems.push(`${tagW}: the lens is ${lens.toFixed(2)} m from him (off stage, walked into the lens)`);
          if (anyIn) ps.in[who] = (ps.in[who] || 0) + 1;
        }
        const ln = q ? lastLine(t0) : null;
        if (ln && SPEAK[ln.speaker]) {
          const who = SPEAK[ln.speaker];
          const { at } = bodies[who];
          if (!inFrame(sc.pts[at], W, H)) problems.push(`${tag}: ${who} speaks (${ln.line}) with his head out of frame`);
        }
        if (q && /chose wrong/.test(document.querySelector('.subtitle-box').textContent)) subtitle = document.querySelector('.subtitle-box').textContent.replace(/\s+/g, ' ').trim();
        const fb = (cs.shots || []).find((x) => x.id === shot);
        if (fb && fb.fallback && fb.fallback !== 'none') problems.push(`${tag}: camera fallback ${fb.fallback}`);
      }
    }
    // Two stills per shot on the cutscene's clock (1 s in, 1 s before its end).
    const seg = tl.find((s) => s.id === shot);
    if (seg && cs.dip < 0.05) {
      const end = seg.end - seg.start;
      if (!shotStills.a && cs.shotT >= Math.min(1, end * 0.3)) {
        shotStills.a = true;
        const name = `m49_cut_${shot.replace(/^M49_/, '')}_a`;
        stills.push(name);
        await S.shot(name);
      } else if (!shotStills.b && !PAINTED.has(shot) && cs.shotT >= Math.max(end - 1.1, end * 0.6) && end - cs.shotT > 0.5) {
        shotStills.b = true;
        const name = `m49_cut_${shot.replace(/^M49_/, '')}_b`;
        stills.push(name);
        await S.shot(name);
      }
    }
    await S.frames(1);
  }
  const sv = cut();
  summary.samples = samples;
  summary.perShot = Object.fromEntries(Object.entries(perShot).map(([k, v]) => [k, { n: v.samples, whole: v.whole, face: v.face, in: v.in, minLens: Object.fromEntries(Object.entries(v.minLens).map(([a, x]) => [a, Number(x.toFixed(2))])) }]));
  summary.exit = exit;
  summary.tailCrops = tailCrops;
  summary.crops = crops;
  summary.subtitle = subtitle;
  summary.problems = problems.length;
  note(`${id}: ${samples} samples; per shot ${JSON.stringify(summary.perShot)}; exit ${JSON.stringify(exit)}; problems ${problems.length}${problems.length ? `: ${problems.slice(0, 6).join('; ')}` : ''}`);
  summary.sheets = [{ name: `sheet_m49_cut_${MODE}`, title: `${id} framing${NEG ? ' (negative control)' : ''}`, subtitle: `${samples} samples every 0.25 s, ${problems.length} bad`, rows: Array.from({ length: Math.ceil(stills.length / 4) }, (_, k) => ({ label: `${k + 1}`, shots: stills.slice(k * 4, k * 4 + 4) })) }];
  if (NEG) {
    const named = Object.keys(crops).filter((k) => /^rescue_s4 shiro/.test(k));
    return named.length ? { ok: false, reason: `framing (negative control caught): the staged camera crops ${named.map((k) => `${k} ${crops[k]} samples`).join(', ')}; ${problems[0]}`, log, summary } : { ok: false, reason: `negative control NOT CAUGHT: crops ${JSON.stringify(crops)}`, log, summary };
  }
  if (samples < 60) return fail(`framing: only ${samples} samples`);
  if (problems.length) return { ok: false, reason: `framing: ${problems.length} bad samples: ${problems.slice(0, 4).join('; ')}`, log, summary };
  if (MODE === 'rescue') {
    if (exit.whole < 2 || exit.out < 3) return fail(`Shiro's exit: ${JSON.stringify(exit)}`);
    if (subtitle === null || !subtitle.includes('I chose wrong once. Not again.')) return fail(`the subtitle was ${JSON.stringify(subtitle)}, not the STORY.md line`);
  }
  return { ok: true, log, summary, sv };
}

async function forceRescue() {
  D.ui('setting', { path: 'access.subtitles', value: true });
  await until('phase 3 up', () => M().objective?.id === 'm49_phase3', 20);
  await until('the fight on', () => D.region('shiroFight')?.brain, 20);
  D.region('shiroBoss', { op: 'brain', on: false });
  D.mission('skipDialogue');
  D.mission('complete', { id: 'm49_phase3' });
  await until('the rescue', () => cut().playing && cut().id === 'M49_rescue', 15, { wallMs: 60000 });
  if (M().objective?.id !== 'm49_end') throw new Error(`the rescue plays on ${M().objective?.id}, not m49_end`);
}

try {
  if (MODE === 'climb') {
    const r = await play('M49_climb');
    if (!r.ok) return r;
    // The first moment of phase 1: Haru, Shiro and Tetsu in the view play starts with (the opening's last frame hands over).
    await until('phase 1', () => M().objective?.id === 'm49_phase1' && !cut().playing, 15, { wallMs: 60000 });
    await S.waitSim(0.3);
    const f = D.region('shiroFight');
    const c = (cut().cast?.rats ?? []).length;
    const st = D.state();
    const sc = D.region('screenOf', { points: [[st.player.pos[0], st.player.pos[1] + 0.07, st.player.pos[2]], f && f.shiro ? [f.shiro.pos[0], f.shiro.pos[1] + 0.25, f.shiro.pos[2]] : [0, -50, 0], [12.3, 0.08, 14.95]] });
    summary.phase1 = { haru: sc.pts[0], shiro: sc.pts[1], tetsu: sc.pts[2], castLeft: c };
    await S.shot('m49_cut_phase1_start');
    summary.sheets[0].rows.push({ label: 'phase 1', shots: ['m49_cut_phase1_start'] });
    if (!sc.pts[1].on) return fail(`phase 1 opens with Shiro out of the lens: ${JSON.stringify(sc.pts[1])}`);
    return r;
  }
  if (MODE === 'rescue') {
    await forceRescue();
    const r = await play('M49_rescue');
    if (!r.ok) return r;
    await until('the mission complete', () => M().status === 'complete', 30, { wallMs: 90000 });
    return r;
  }
  // skip: the reward is paid (the save read back).
  await until('M49 running', () => M().status === 'running', 30, { wallMs: 60000 });
  await until('phase 3 up', () => M().objective?.id === 'm49_phase3', 20);
  const s0 = save();
  const before = { cheese: s0.cheese ?? 0, owned: [...(s0.cosmetics?.owned ?? [])] };
  if (before.owned.includes('silent_bell')) return fail('silent_bell already owned');
  await forceRescue();
  await until('the first shot', () => cut().shot === 'M49_rescue_s1', 10);
  await S.waitSim(1.2);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
  try {
    await until('the skip', () => !cut().playing, 12, { wallMs: 30000 });
  } finally {
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  }
  const ended = D.events().filter((e) => e.type === 'cutscene:end').at(-1)?.data;
  note(`cutscene:end ${JSON.stringify(ended)}`);
  if (!ended || ended.id !== 'M49_rescue' || ended.skipped !== true) return fail('the rescue did not end skipped');
  await until('the mission complete', () => M().status === 'complete', 15, { wallMs: 30000 });
  const s1 = save();
  const got = { cheese: (s1.cheese ?? 0) - before.cheese, owned: (s1.cosmetics?.owned ?? []).filter((x) => !before.owned.includes(x)), M49: s1.missions?.M49 ?? null };
  note(`after (save read back): ${JSON.stringify(got)}`);
  summary.save = got;
  if (got.cheese < 100) return fail(`the skip paid ${got.cheese} cheese, not 100`);
  if (!got.owned.includes('silent_bell')) return fail(`silent_bell not owned after the skip: ${JSON.stringify(got.owned)}`);
  if (!got.M49 || got.M49.completed !== true) return fail('M49 not completed in the save');
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
