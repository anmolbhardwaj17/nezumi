// P7-254: the idle head bob, measured (page side, async function body; shoot.mjs --script, not lockstep). The page query
// `p7254=old` runs the idle from before P7-254 (`region('idleLife', {old: true})`), anything else the new one.
//   A  Haru stood idle on the move course for 20 s: the head against the facing (pitch and yaw, deg, `lookInfo`) every
//      frame; stills p7254_<mode>_idle_<n> from the side every 2.5 s; the pitch's range, its spread and how periodic it is
//      (autocorrelation past the first zero crossing: a loop scores near 1 at its period, slow noise low).
//   B  The den, M01_intro (P7-362; was CH1_intro s5 to s5c, now cut: Tetsu and Ginko talk at the hatch): each cast
//      rat's head pitch every frame, stills p7254_<mode>_cast_<n>
//      (not `_talk_<n>`: verify judges those as mission talk stills).
// Returns the numbers; FAILS only on a broken run (no samples). The judging is the task's (new: pitch range lower than old,
// periodicity under 0.5).
const D = window.__nezumi.debug;
const S = window.__sim;
const MODE = (location.search.match(/[?&]p7254=(\w+)/) || [])[1] === 'old' ? 'old' : 'new';
const log = [];
const note = (s) => log.push(s);
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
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
  let L = 1;
  while (L < n / 2 && ac(L) > 0) L++;
  let best = { score: 0, lag: 0 };
  for (; L < Math.min(n / 2, 10 * rate); L += 1) {
    const v = ac(L) / a0;
    if (v > best.score) best = { score: v, lag: L / rate };
  }
  return { score: +best.score.toFixed(3), lag: +best.lag.toFixed(2) };
};
// The strongest frequency from 0.15 to 6 Hz (slow drift left out) and its share of the band's power (with its two
// neighbours): a loop puts most of its motion in one frequency, varied motion spreads it.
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
const stats = (x, rate) => {
  const mean = x.reduce((a, b) => a + b, 0) / x.length;
  const sd = Math.sqrt(x.reduce((a, b) => a + (b - mean) * (b - mean), 0) / x.length);
  return { n: x.length, range: +(Math.max(...x) - Math.min(...x)).toFixed(2), sd: +sd.toFixed(2), period: periodicity(x, rate), peak: spectrum(x, rate) };
};
try {
  // ---- A. Idle on the move course.
  await D.loadRegion('move_course', { time: 'night', weather: 'clear' });
  await S.frames(30);
  D.region('idleLife', { old: MODE === 'old' });
  const p = D.state().player;
  const [fx, fy, fz] = p.pos;
  const yaw = p.yaw;
  // The rat's left side (+x of the rat is its left; facing yaw: forward (sin, cos)), a little ahead, at head height.
  const lx = Math.cos(yaw);
  const lz = -Math.sin(yaw);
  const fwx = Math.sin(yaw);
  const fwz = Math.cos(yaw);
  const side = { pos: [fx + lx * 0.34 + fwx * 0.08, fy + 0.08, fz + lz * 0.34 + fwz * 0.08], target: [fx + fwx * 0.04, fy + 0.05, fz + fwz * 0.04] };
  // Held every frame (the follow camera would take the view back).
  D.setCamera(side);
  D.hud(false);
  await S.frames(90);
  const pitch = [];
  const yawS = [];
  const acts = [];
  const backs = [];
  const flank = [];
  const beats = [];
  const t0 = performance.now();
  let nextShot = 0;
  let k = 0;
  while (performance.now() - t0 < 20000) {
    D.setCamera(side);
    await frame();
    const r = D.region('idleLife');
    pitch.push(r.head[1]);
    yawS.push(r.head[0]);
    acts.push(D.region('ratIdle').act);
    const rp = D.region('ratPoints');
    backs.push(rp && rp.back ? rp.back[1] : 0);
    flank.push(r.breath);
    if (r.beat && beats[beats.length - 1] !== r.beat) beats.push(r.beat);
    if (performance.now() - t0 >= nextShot) {
      await window.__shot(`p7254_${MODE}_idle_${k++}`);
      nextShot += 2500;
    }
  }
  const rate = pitch.length / 20;
  // Haru's own idle acts (P6-003: a groom after 8 to 15 s, a shake) move the whole head on purpose: the measure takes the
  // longest stretch with none (and 1 s after one), the head's idle life alone.
  let run = [0, 0];
  let from = 0;
  const pad = Math.round(rate);
  for (let i = 0; i <= acts.length; i++) {
    const busy = i === acts.length || acts.slice(Math.max(0, i - pad), i + 1).some((a) => a !== null);
    if (busy) {
      if (i - from > run[1] - run[0]) run = [from, i];
      from = i + 1;
    }
  }
  const P = pitch.slice(run[0], run[1]);
  const Y = yawS.slice(run[0], run[1]);
  const B = backs.slice(run[0], run[1]);
  const F = flank.slice(run[0], run[1]);
  const backMm = +((Math.max(...B) - Math.min(...B)) * 1000).toFixed(2);
  const flankMm = +((Math.max(...F) - Math.min(...F)) * 1000).toFixed(2);
  const idle = { backMm, flankMm, pitch: stats(P, rate), yaw: stats(Y, rate), seconds: +((run[1] - run[0]) / rate).toFixed(1), acts: [...new Set(acts.filter(Boolean))], beats, fps: +rate.toFixed(1) };
  note(`${MODE} idle 20 s (${idle.seconds} s with no groom or shake; acts ${idle.acts.join(' ') || 'none'}): head pitch range ${idle.pitch.range} deg (sd ${idle.pitch.sd}), periodicity ${idle.pitch.period.score} at ${idle.pitch.period.lag} s, strongest ${idle.pitch.peak.hz} Hz holds ${idle.pitch.peak.share} of the motion; yaw range ${idle.yaw.range} deg, periodicity ${idle.yaw.period.score}; the back rises and falls ${backMm} mm, the flanks swell up to ${flankMm} mm; beats ${beats.join(' ')}`);
  if (pitch.length < 300) return { ok: false, reason: `only ${pitch.length} idle samples`, log };

  // ---- B. A dialogue run in the den. P7-362: M01_intro (Tetsu and Ginko at the hatch; CH1_intro's clan shots s5 to s5c are cut).
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.frames(30);
  D.region('idleLife', { old: MODE === 'old' });
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.ui('cutscene', { id: 'M01_intro' });
  const cut = () => D.ui('state').cutscene;
  await S.until('M01_intro s2', () => cut().playing && cut().shot === 'M01_intro_s2' && cut().view.fade < 0.05, 30, { wallMs: 60000 });
  const heads = {};
  let shotK = 0;
  let shotAt = performance.now() + 1500;
  while (cut().playing && ['M01_intro_s2', 'M01_intro_s3', 'M01_intro_s4'].includes(cut().shot)) {
    await frame();
    const cs = cut();
    for (const r of cs.cast?.rats ?? []) {
      if (!r.head) continue;
      (heads[r.who] = heads[r.who] || []).push(r.head.pitch);
    }
    if (performance.now() >= shotAt && !cs.waiting && cs.view.fade < 0.05) {
      await window.__shot(`p7254_${MODE}_cast_${shotK++}`);
      shotAt += 2600;
    }
  }
  const talk = {};
  for (const [who, xs] of Object.entries(heads)) if (xs.length > 60) talk[who] = stats(xs, 60);
  note(`${MODE} talk (M01_intro): ${Object.entries(talk).map(([w, s]) => `${w} pitch range ${s.range} deg sd ${s.sd} periodicity ${s.period.score} at ${s.period.lag} s, strongest ${s.peak.hz} Hz holds ${s.peak.share} (${s.n})`).join('; ')}`);
  D.ui('cutscene', { skip: true });
  await S.frames(20);
  if (Object.keys(talk).length === 0) return { ok: false, reason: 'no cast head samples', log };
  return { ok: true, log, summary: { mode: MODE, idle, talk } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
