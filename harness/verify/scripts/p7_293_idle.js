// P7-293: every rat and cat idle measured: head pitch range and how periodic it is, and the idle beats with the shortest
// gap between two of the same kind (page side, async function body; not lockstep: wall clock frames, like p7_254_idle).
// Every body in the scene comes from `region('idleActors')` (the hub clan, cast rats, escort pups, prisoners, the player,
// every cat). Per scene the bodies are sampled every frame for `SECONDS` (wall), resampled to 30 Hz, and per body:
//   rest range: head pitch max - min over the frames with no beat on (a `hold` counts as rest), no act clip (sniff, groom,
//     shake) and the body still (under 5 cm/s), 0.4 s round an act left out;
//   period: autocorrelation past the first zero crossing over the whole trace (a loop scores near 1 at its lag, noise low);
//   peak: the strongest frequency 0.15 to 6 Hz and its share of the motion;
//   beats: each beat or act start (kind and time), and the shortest gap between two starts of the same kind.
// The den hub is measured 60 s, then each clan member is framed from the side for 20 s (stills p7293_<mode>_<who>_<n> every
// 2.5 s: the strip sheet `p7_293_sheet`, not measured: a still stalls the page). Query `p7293=old` (negative control) runs the idle cadence before P7-293
// (`region('idleCadence', {old: true})`); `p7293set=rats|cats|den` runs part of the list.
// Returns the numbers and a table (`summary.files`: p7_293_<mode>.json). FAILS only on a broken run; the limits are judged
// by the caller (rest range under 2 deg, period under 0.5, no same kind beat within 20 s).
const D = window.__nezumi.debug;
const S = window.__sim;
const Q = location.search;
// `p7293=old` anywhere wins (verify's NEZUMI_QUERY appends to the scenario's own `p7293=new`).
const MODE = /[?&]p7293=old\b/.test(Q) ? 'old' : /[?&]p7293=before\b/.test(Q) ? 'before' : 'new';
const SET = (Q.match(/[?&]p7293set=(\w+)/) || [])[1] || 'all';
const SECONDS = 20;
const log = [];
const note = (s) => log.push(s);
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const ACTS = /^(sniff|groom|shake_off)/;

const periodicity = (x, rate) => {
  const n = x.length;
  const mean = x.reduce((a, b) => a + b, 0) / n;
  const d = x.map((v) => v - mean);
  const ac = (L) => {
    let s = 0;
    for (let i = 0; i + L < n; i++) s += d[i] * d[i + L];
    return s / (n - L);
  };
  const a0 = ac(0) || 1;
  if (ac(0) < 1e-6) return { score: 0, lag: 0 };
  let L = 1;
  while (L < n / 2 && ac(L) > 0) L++;
  let best = { score: 0, lag: 0 };
  // A loop needs three periods in the window to count (a lag past a third of it compares too little overlap).
  for (; L < Math.min(n / 3, 10 * rate); L += 1) {
    const v = ac(L) / a0;
    if (v > best.score) best = { score: v, lag: L / rate };
  }
  return { score: +best.score.toFixed(3), lag: +best.lag.toFixed(2) };
};
const spectrum = (x, rate) => {
  const n = x.length;
  const mean = x.reduce((a, b) => a + b, 0) / n;
  const p = [];
  const k0 = Math.max(1, Math.ceil((0.15 * n) / rate));
  for (let k = k0; k <= Math.floor((6 * n) / rate); k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const a = (-2 * Math.PI * k * i) / n;
      re += (x[i] - mean) * Math.cos(a);
      im += (x[i] - mean) * Math.sin(a);
    }
    p.push([k, re * re + im * im]);
  }
  const total = p.reduce((a, q) => a + q[1], 0) || 1;
  let best = { share: 0, hz: 0 };
  for (let i = 0; i < p.length; i++) {
    const sh = ((p[i - 1]?.[1] ?? 0) + p[i][1] + (p[i + 1]?.[1] ?? 0)) / total;
    if (sh > best.share) best = { share: +sh.toFixed(3), hz: +((p[i][0] * rate) / n).toFixed(2) };
  }
  return best;
};
/** Linear resample of [t, v] samples onto a uniform grid. */
const resample = (ts, vs, rate) => {
  const out = [];
  if (ts.length < 2) return out;
  let j = 0;
  for (let t = ts[0]; t <= ts[ts.length - 1]; t += 1 / rate) {
    while (j + 1 < ts.length - 1 && ts[j + 1] < t) j++;
    const a = ts[j];
    const b = ts[j + 1];
    const u = b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : 0;
    out.push(vs[j] + (vs[j + 1] - vs[j]) * u);
  }
  return out;
};

/** Per body traces of one scene (time: wall seconds since the script began, so a scene sampled in parts stays in order). */
const traces = {};
const T0 = performance.now();
const now = () => (performance.now() - T0) / 1000;
const record = (scene, t, rows) => {
  for (const r of rows) {
    const key = `${scene}|${r.id}`;
    let tr = traces[key];
    if (!tr) tr = traces[key] = { scene, id: r.id, kind: r.kind, look: r.look, t: [], pitch: [], yaw: [], beat: [], act: [], speed: [], shotW: [], lookW: [], lastPos: null, lastT: 0 };
    const sp = tr.lastPos ? Math.hypot(r.pos[0] - tr.lastPos[0], r.pos[2] - tr.lastPos[2]) / Math.max(1e-3, t - tr.lastT) : 0;
    tr.lastPos = r.pos;
    tr.lastT = t;
    tr.t.push(t);
    tr.pitch.push(r.pitch);
    tr.yaw.push(r.yaw);
    tr.beat.push(r.beat);
    tr.act.push((r.clips || []).find((c) => ACTS.test(c)) || null);
    tr.speed.push(sp);
    tr.shotW.push(r.shotW);
    tr.lookW.push(r.lookW);
  }
};

const judge = (tr) => {
  const n = tr.t.length;
  const rate = 30;
  // Rest: no beat (a hold is rest), no act clip, still; 0.4 s padding round an act or a beat that moves the head.
  const busy = tr.t.map((_, i) => (tr.beat[i] && tr.beat[i] !== 'hold') || tr.act[i] !== null || tr.speed[i] > 0.05);
  const rest = [];
  for (let i = 0; i < n; i++) {
    let b = false;
    for (let j = i; j >= 0 && tr.t[i] - tr.t[j] <= 0.4; j--) if (busy[j]) b = true;
    for (let j = i; j < n && tr.t[j] - tr.t[i] <= 0.4; j++) if (busy[j]) b = true;
    if (!b) rest.push(tr.pitch[i]);
  }
  const P = resample(tr.t, tr.pitch, rate);
  const range = (x) => (x.length ? +(Math.max(...x) - Math.min(...x)).toFixed(2) : null);
  // Beat and act starts.
  const starts = [];
  for (let i = 0; i < n; i++) {
    const b = tr.beat[i];
    if (b && b !== 'hold' && b !== tr.beat[i - 1]) starts.push({ kind: b, t: +(tr.t[i] - tr.t[0]).toFixed(1) });
    const a = tr.act[i];
    if (a && a !== tr.act[i - 1]) starts.push({ kind: `clip:${a}`, t: +(tr.t[i] - tr.t[0]).toFixed(1) });
  }
  const last = {};
  let minGap = null;
  let minKind = null;
  for (const s of starts) {
    if (last[s.kind] !== undefined) {
      const g = +(s.t - last[s.kind]).toFixed(1);
      if (minGap === null || g < minGap) {
        minGap = g;
        minKind = s.kind;
      }
    }
    last[s.kind] = s.t;
  }
  const moving = tr.speed.filter((v) => v > 0.05).length / Math.max(1, n);
  return {
    scene: tr.scene,
    id: tr.id,
    kind: tr.kind,
    look: tr.look,
    seconds: +(tr.t[n - 1] - tr.t[0]).toFixed(1),
    rest: range(rest),
    restShare: +(rest.length / Math.max(1, n)).toFixed(2),
    full: range(tr.pitch),
    period: periodicity(P, rate),
    peak: spectrum(P, rate),
    beats: starts,
    minGap,
    minKind,
    moving: +moving.toFixed(2),
    shotW: +Math.max(...tr.shotW).toFixed(2),
    lookW: +Math.max(...tr.lookW).toFixed(2),
  };
};

/** Samples every body for `sec` wall seconds; `each(t)` runs every frame (cameras, stills). */
// Cutscene cast bodies stay parked in the scene between cutscenes: only the cutscene scene counts them.
const bodies = (scene) => (D.region('idleActors') || []).filter((r) => scene.startsWith('m01_intro') || !/^rat:cast_/.test(r.id));
const sample = async (scene, sec, each) => {
  const t0 = performance.now();
  for (;;) {
    const el = (performance.now() - t0) / 1000;
    if (el >= sec) break;
    if (each) await each(el);
    await frame();
    record(scene, now(), bodies(scene));
  }
};

const sideCam = (r, dist = 0.42) => {
  const yaw = r.facing;
  const [x, y, z] = r.pos;
  const lx = Math.cos(yaw);
  const lz = -Math.sin(yaw);
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return { pos: [x + lx * dist + fx * 0.12, y + 0.07, z + lz * dist + fz * 0.12], target: [x + fx * 0.07, y + 0.05, z + fz * 0.07] };
};

const setCadence = () => {
  if (MODE === 'before') return;
  try {
    D.region('idleCadence', { old: MODE === 'old' });
  } catch (e) {
    /* the probe from before P7-293 has no switch */
  }
};

const want = (k) => SET === 'all' || SET === k;
const sheets = [];
const playerStill = async () => {
  D.input && D.input('move', [0, 0]);
  await S.frames(2);
};

try {
  // ---- The den hub: the clan at rest, a 20 s side strip of each member (Haru far off, by the entrance).
  if (want('den') || want('rats')) {
    await D.ui('den', { enter: true });
    await S.until('the den hub', () => D.ui('den').active && D.ui('state').screen === 'play' && !D.ui('state').loading.visible, 30, { paused: true, wallMs: 60000 });
    setCadence();
    D.hud(false);
    // Haru out of every clan member's look range (1.3 m), so their idle is free.
    const clan0 = bodies('den_hub').filter((r) => /clan_/.test(r.id));
    const far = (D.region('anchors') || [])
      .map((n) => ({ n, p: D.region('anchorPos', { name: n }) }))
      .filter((a) => a.p && Math.abs(a.p[1] - (clan0[0]?.pos[1] ?? 0)) < 0.3)
      .map((a) => ({ ...a, d: Math.min(...clan0.map((c) => Math.hypot(c.pos[0] - a.p[0], c.pos[2] - a.p[2]))) }))
      .filter((a) => a.d > 1.7)
      .sort((x, y) => y.d - x.d)
      .map((a) => a.n);
    for (const a of far.slice(0, 6)) {
      if (!D.respawn(a)) continue;
      await S.frames(90);
      const looks = bodies('den_hub').filter((r) => /clan_/.test(r.id) && r.lookW > 0.05);
      note(`den: Haru at ${a}, clan looking: ${looks.map((r) => r.id).join(' ') || 'none'}`);
      if (looks.length === 0) break;
    }
    await S.frames(60);
    const clan = bodies('den_hub').filter((r) => /clan_/.test(r.id));
    note(`den hub bodies: ${bodies('den_hub').map((r) => `${r.id} lookW ${r.lookW}`).join(', ')}`);
    // The measure: 60 s with no stills (a still stalls the page for a second or more on a loaded machine, so the frames
    // round one would be lost).
    await sample('den_hub', 3 * SECONDS);
    // The strips: each clan member from the side for 20 s, a still every 2.5 s of wall time (not measured).
    const rows = [];
    for (const c of clan.slice(0, 4)) {
      const who = (c.id.match(/clan_(\w+)/) || [])[1] || 'x';
      const cam = sideCam(c, c.look === 'tetsu' ? 0.36 : 0.3);
      const shots = [];
      const t0 = performance.now();
      for (let k = 0; k < 8; k++) {
        while (performance.now() - t0 < k * 2500) {
          D.setCamera(cam);
          await frame();
        }
        D.setCamera(cam);
        await frame();
        const name = `p7293_${MODE}_${who}_${k}`;
        await window.__shot(name);
        shots.push(name);
      }
      rows.push({ label: who, sub: `${c.look}, 20 s`, shots, crop: [0.18, 0.12, 0.64, 0.76] });
    }
    sheets.push({ name: `p7_293_sheet${MODE === 'new' ? '' : `_${MODE}`}`, title: `P7-293 den hub clan, 20 s side strips (${MODE})`, subtitle: 'one still every 2.5 s; the head should be near still between rare, varied beats', times: Array.from({ length: 8 }, (_, i) => `${(i * 2.5).toFixed(1)} s`), tile: [360, 240], rows });
  }

  // ---- A hub talk: Miso's line on screen; the other clan members in the frame (the shot flag).
  if (want('den') || want('rats')) {
    D.respawn('hub_at_miso');
    await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
    await S.until('the Talk prompt', () => (D.ui('state').hud.prompt || '').includes('Talk to'), 3).catch(() => null);
    await S.press('interact');
    await S.until('a line', () => D.ui('den').talkCamera, 4).catch(() => null);
    await sample('den_talk', 6);
    D.mission && D.mission('skipDialogue');
  }

  // ---- The cast in close talking shots. P7-362: M01_intro (Tetsu and Ginko at the hatch; CH1_intro's clan shots s5 to s5c are cut).
  if (want('rats')) {
    await D.loadRegion('den', { time: 'night', weather: 'rain' });
    await S.frames(30);
    setCadence();
    D.ui('cutscene', { id: 'M01_intro' });
    const cut = () => D.ui('state').cutscene;
    await S.until('M01_intro s2', () => cut().playing && cut().shot === 'M01_intro_s2' && cut().view.fade < 0.05, 30, { wallMs: 60000 });
    const t0 = performance.now();
    while (cut().playing && ['M01_intro_s2', 'M01_intro_s3', 'M01_intro_s4'].includes(cut().shot) && performance.now() - t0 < 30000) {
      await frame();
      record('m01_intro', now(), bodies('m01_intro'));
    }
    D.ui('cutscene', { skip: true });
    await S.frames(20);
  }

  // ---- Haru alone on the move course.
  if (want('rats')) {
    await D.loadRegion('move_course', { time: 'night', weather: 'clear' });
    await S.frames(30);
    setCadence();
    await playerStill();
    await S.frames(60);
    await sample('move_course', SECONDS);
  }

  // ---- Escort pups round a still Haru.
  if (want('rats')) {
    await D.loadRegion('test_street_pups', { time: 'night', weather: 'clear' });
    await S.frames(60);
    setCadence();
    D.respawn('pup_start');
    await S.frames(30);
    D.region('pupLine', { op: 'spawn' });
    await S.frames(120);
    await sample('test_street_pups', SECONDS);
  }

  // ---- The Kujo prisoners.
  if (want('rats')) {
    await D.loadRegion('prisoner_lab', { time: 'night', weather: 'clear' });
    await S.frames(60);
    setCadence();
    D.respawn('start');
    await S.frames(30);
    D.region('prisoners', { op: 'spawn', caged: true });
    await S.frames(120);
    await sample('prisoner_lab', SECONDS);
  }

  // ---- Gonzo standing idle (the boss's breathing loop) in the combat lab, Haru a step off.
  if (want('rats') || want('gonzo')) {
    await D.loadRegion('combat_lab', { time: 'night', weather: 'clear' });
    await S.frames(60);
    setCadence();
    await S.freshStart('arena', 0.5);
    const a = D.region('anchorPos', { name: 'arena' });
    D.region('gonzo', { op: 'spawn', at: [a[0], a[1], a[2] + 1.6], yaw: Math.PI });
    await S.frames(120);
    await sample('combat_lab_gonzo', SECONDS);
    D.region('gonzo', { op: 'remove' });
  }

  // ---- Cats: the sleeping alley cat, the shiro lab, the kitten.
  if (want('cats')) {
    await D.loadRegion('stealth_lab_cat', { time: 'night', weather: 'clear' });
    await S.frames(60);
    setCadence();
    await sample('stealth_lab_cat', SECONDS);
    await D.loadRegion('shiro_lab', { time: 'night', weather: 'clear' });
    await S.frames(60);
    setCadence();
    await sample('shiro_lab', SECONDS);
    // The hired market cat lurking (mission CATLURELAB, Haru still at the start).
    await D.startMission('CATLURELAB');
    await S.until('CATLURELAB', () => D.state().mission === 'CATLURELAB' && D.state().region === 'shiro_lab', 15, { wallMs: 60000 });
    await S.frames(90);
    setCadence();
    await sample('catlurelab_market', SECONDS);
    D.mission('abandon');
    await S.frames(20);
    // The kitten (young Shiro) by a still young Tetsu.
    D.region('playAs', { variant: 'young_tetsu' });
    await D.loadRegion('ramen_kitchen', { time: 'day', weather: 'clear', era: 'past' });
    await S.frames(90);
    setCadence();
    D.region('kitten', { op: 'spawn', at: [1.75, 0, -0.55], yaw: -Math.PI / 2 });
    await S.frames(120);
    await sample('ramen_kitchen_kitten', SECONDS);
    D.region('playAs', { variant: 'haru' });
  }

  const table = Object.values(traces)
    .filter((tr) => tr.t.length > 60)
    .map(judge);
  for (const r of table) note(`${r.scene} ${r.id}: rest ${r.rest} deg (${r.restShare}), full ${r.full}, period ${r.period.score} at ${r.period.lag} s, peak ${r.peak.hz} Hz ${r.peak.share}, minGap ${r.minGap} (${r.minKind}), moving ${r.moving}, beats ${r.beats.map((b) => `${b.kind}@${b.t}`).join(' ')}`);
  if (table.length === 0) return { ok: false, reason: 'no idle bodies sampled', log };
  return { ok: true, log, summary: { mode: MODE, set: SET, table, sheets, files: [{ name: `p7_293_${MODE}_${SET}.json`, text: JSON.stringify({ mode: MODE, set: SET, table }, null, 1) }] } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
