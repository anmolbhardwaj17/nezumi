// P2B-027 wind on cloth and paper. Page-side script (the body of an async function), Medium. Parts by `?windpart=`
// (default `shotengai,alley,kitchen,reduced`):
//   shotengai  (night, heavy rain) frame pairs 0.5 s apart on the region's visual clock: the lantern line (`wind_sg_lanterns_a`,
//              `_b`) and the noren (`wind_sg_noren_a`, `_b`). The probe's hem moves differ per object and the frame
//              difference in each object's screen box is over the noise floor.
//   alley      (night, heavy rain) the laundry line pair (`wind_alley_laundry_a`, `_b`); the rope (the balance line) and the
//              climbable towel over AC4 move under 1 cm (`near` probe over 30 s of wind); the hems move by several cm.
//   kitchen    (night, rain) two held frames of the noren 0.5 s apart (`wind_kitchen_noren_a`, `_b`): strength per region
//              from the probe (kitchen < arcade < alley) and the kitchen noren's hem moves less than the arcade's.
//   reduced    the forced reduced motion look halves the amplitude at one held clock (scenario wind_low: the same on Low).
const D = window.__nezumi.debug;
const S = window.__sim;
const params = new URLSearchParams(location.search);
const parts = (params.get('windpart') || 'shotengai,alley,kitchen,reduced').split(',');
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const grounded = () => D.state().player && D.state().player.grounded;
const r3 = (n) => Math.round(n * 1000) / 1000;
const W = (a) => D.region('wind', a || {});
const summary = {};
const T0 = 41.3;

async function load(region, variant) {
  await D.loadRegion(region, variant);
  await S.until(`${region} loaded`, () => D.state().region === region && grounded(), 20);
  D.hud(false);
}

function union(boxes) {
  const b = boxes.filter(Boolean);
  if (!b.length) return null;
  const pad = 0.02;
  return [Math.max(0, Math.min(...b.map((x) => x[0])) - pad), Math.max(0, Math.min(...b.map((x) => x[1])) - pad), Math.min(1, Math.max(...b.map((x) => x[2])) + pad), Math.min(1, Math.max(...b.map((x) => x[3])) + pad)];
}

function crop(f, box) {
  const x0 = Math.floor(box[0] * f.w);
  const x1 = Math.max(x0 + 1, Math.ceil(box[2] * f.w));
  const y0 = Math.floor(box[1] * f.h);
  const y1 = Math.max(y0 + 1, Math.ceil(box[3] * f.h));
  const out = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) out.push(f.rgb[(y * f.w + x) * 3 + c]);
  return out;
}

function meanDiff(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return null;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

// A pair of held visual clocks `gap` s apart: the probe at each, shots, the frame difference in the boxes of `kind`.
async function pair(nameA, nameB, t, gap, kind) {
  const out = {};
  const grabs = [];
  const probes = [];
  for (const [name, at] of [[nameA, t], [nameB, t + gap]]) {
    D.region('visualClock', { at });
    await S.frames(3);
    probes.push(W());
    grabs.push(await D.region('frameGrab', { rect: [0, 0, 1, 1], w: 480 }));
    await S.shot(name);
  }
  D.region('visualClock', { at: null });
  const items = probes[0].items.filter((i) => i.kind === kind);
  const box = union(items.map((i) => i.box));
  out.diff = box ? r3(meanDiff(crop(grabs[0], box), crop(grabs[1], box))) : null;
  out.box = box;
  out.moves = items.map((i) => i.move);
  out.strength = probes[0].strength;
  out.amp = probes[0].amp;
  return out;
}

try {
  if (parts.includes('shotengai')) {
    await load('shotengai', { time: 'night', weather: 'heavy_rain' });
    D.region('cameraPlace', { feet: [6.4, 0, 0.6], yaw: Math.PI * 0.9, pitch: 0.1 });
    D.setCamera({ pos: [5.2, 1.05, 2.2], target: [7.9, 1.95, -0.1] });
    const lanterns = await pair('wind_sg_lanterns_a', 'wind_sg_lanterns_b', T0, 0.5, 'lantern');
    D.setCamera({ pos: [6.35, 1.15, -2.45], target: [6.0, 1.62, -3.95] });
    const noren = await pair('wind_sg_noren_a', 'wind_sg_noren_b', T0, 0.5, 'noren');
    const valance = W().items.filter((i) => i.kind === 'valance').length;
    summary.shotengai = { lanterns, noren, valances: valance, counts: W().counts, regions: W().regions };
    note(`shotengai heavy rain: strength ${lanterns.strength}, lantern moves ${lanterns.moves.map(r3).join(' ')} (diff ${lanterns.diff}), noren hems ${noren.moves.map(r3).join(' ')} (diff ${noren.diff}), ${valance} valance panels`);
    if (new Set(lanterns.moves.map((m) => m.toFixed(4))).size < lanterns.moves.length) return fail('lanterns all move by the same amount');
    if (new Set(noren.moves.map((m) => m.toFixed(4))).size < noren.moves.length) return fail('noren panels all move by the same amount');
    if (Math.max(...lanterns.moves) < 0.005) return fail(`lanterns barely move in heavy rain (${Math.max(...lanterns.moves)} m)`);
    if (lanterns.diff !== null && lanterns.diff < 0.3) return fail(`lantern pair frame difference ${lanterns.diff} (want > 0.3)`);
    if (noren.diff !== null && noren.diff < 0.3) return fail(`noren pair frame difference ${noren.diff} (want > 0.3)`);
  }

  if (parts.includes('alley')) {
    await load('back_alley', { time: 'night', weather: 'heavy_rain' });
    D.setCamera({ pos: [7.4, 0.9, -0.8], target: [3.6, 1.35, 0.0] });
    const laundry = await pair('wind_alley_laundry_a', 'wind_alley_laundry_b', T0, 0.5, 'laundry');
    // Every route point the rat holds (the rope is the balance line `laundry_line`, the towel over AC4 a climbable, the
    // poles): no swaying vertex within 3 cm of one moves over 1 cm in 30 s of this wind.
    const fx = W({ fixed: true, from: 0, sec: 30 }).fixed;
    summary.alley = { laundry, fixed: fx };
    note(`alley heavy rain: strength ${laundry.strength}, laundry hems ${laundry.moves.map(r3).join(' ')} (diff ${laundry.diff}); ${fx.points} route points, worst move near them ${fx.worst} m${fx.worstId ? ` (${fx.worstId})` : ''}`);
    if (fx.points < 10) return fail(`only ${fx.points} route points checked`);
    if (fx.worst > 0.01) return fail(`a grab point moves ${fx.worst} m at ${fx.worstId} (over 1 cm)`);
    if (new Set(laundry.moves.map((m) => m.toFixed(4))).size < laundry.moves.length) return fail('laundry all moves by the same amount');
    if (Math.max(...laundry.moves) < 0.02) return fail(`laundry barely moves in heavy rain (${Math.max(...laundry.moves)} m)`);
  }

  if (parts.includes('kitchen')) {
    await load('ramen_kitchen', { time: 'night', weather: 'rain' });
    D.setCamera({ pos: [-1.35, 1.25, 0.55], target: [-2.44, 1.62, 0.55] });
    const noren = await pair('wind_kitchen_noren_a', 'wind_kitchen_noren_b', T0, 0.5, 'noren');
    const regions = W().regions;
    summary.kitchen = { noren, regions };
    note(`kitchen rain: strength ${noren.strength}, noren hems ${noren.moves.map(r3).join(' ')} (diff ${noren.diff}); strengths in rain ${JSON.stringify(regions)}`);
    if (!(regions.ramen_kitchen < regions.shotengai && regions.shotengai < regions.back_alley && regions.den < regions.shotengai)) return fail(`strengths out of order ${JSON.stringify(regions)}`);
    if (summary.shotengai && Math.max(...noren.moves) >= Math.max(...summary.shotengai.noren.moves)) return fail('the kitchen noren is not calmer than the arcade one');
    if (noren.moves.length !== 3) return fail(`kitchen noren has ${noren.moves.length} strips (want 3)`);
  }

  if (parts.includes('reduced')) {
    D.region('visualClock', { at: T0 });
    await S.frames(3);
    const full = W({ reduced: false }).amp;
    await S.frames(3);
    const a = W().amp;
    W({ reduced: true });
    await S.frames(3);
    const half = W().amp;
    W({ reduced: null });
    D.region('visualClock', { at: null });
    summary.reduced = { full: a, half };
    note(`reduced motion: amplitude ${a} -> ${half}`);
    void full;
    if (!(Math.abs(half - a / 2) <= 0.0002 + 0.01 * a)) return fail(`reduced motion amplitude ${half}, want half of ${a}`);
  }
  return { ok: true, log, summary };
} catch (e) {
  D.region('visualClock', { at: null });
  return fail(String(e && e.stack ? e.stack : e));
}
