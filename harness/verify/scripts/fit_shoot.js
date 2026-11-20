// Art fit shoot (P7-187): every texture and decal the art reviewer still lists as "fit pending" for the harbor, kurosawa_hq and
// kujo_facility, shot where the game uses it, at rat height, 0.3 to 0.6 m away, with the rat beside it for scale. Page-side
// script (the body of an async function), one region a run: the page URL carries ?fitregion=harbor|kujo|kurosawa (scenarios
// fit_shoot_harbor, fit_shoot_kujo, fit_shoot_kurosawa). Optional &fitonly=id,id and &fitnoday=1.
//
// Per spot, shots fit_<region>_<id>_<view>: `rat` (camera 0.6 m from the surface, 0.17 m high), `close` (0.3 m, 0.12 m high),
// `wide` (1.2 m, 0.5 m high: does it repeat or stamp a grid), and `day` (the close view again in daylight, regions that have one).
// After every shot region('fitCoverage') casts a grid of rays from the camera and reports the share of the view that is the
// spot's own id: a close shot under 4% fails the run (the camera is not on the surface the table names), so a "covered" id is
// proven by number and the sheet only has to be read for fit. Sheets (summary.sheets, drawn by the scenario's {sheets: true}):
// fit_<region>_<group>, one row per id (the id as the label, where it sits, the coverage numbers), one column per view.
//
// Spot fields: id, at [x, y, z] (the surface point looked at), dir [dx, dz] (from the surface to the camera on the ground plane;
// default [0, -1]), fy (the floor the rat stands on; default at.y for a decal, 0 otherwise), rat [x, y, z] | false, cams
// {rat|close|wide: {pos, target}} (explicit poses), note (where it is used), setup (an async hook that stages it), group.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const q = new URLSearchParams(location.search);
const which = q.get('fitregion') || 'harbor';
const only = (q.get('fitonly') || '').split(',').filter(Boolean);
const noDay = q.get('fitnoday') === '1';
const P = Math.PI;

const tex = (id, at, o = {}) => ({ id, group: 'textures', at, ...o });
const dec = (id, at, o = {}) => ({ id, group: 'decals', fy: at[1], at, ...o });

const REGIONS = {
  harbor: {
    region: 'harbor',
    title: 'Harbor',
    looks: [{ id: 'night', time: 'night', weather: 'storm' }, { id: 'day', time: 'day', weather: 'clear' }],
    prepare: () => D.region('gusts', { seek: 'quiet', debris: false }),
    spots: [
      tex('tex_loading_dock_concrete', [12.4, 0, 9.5], { note: 'warehouse floor' }),
      tex('tex_wooden_pallet', [28.3, 0.4, 3.5], { dir: [-1, 0], note: 'stock_e stack, west face' }),
      tex('tex_tarp_black_wet', [26.0, 1.0, 11.1], { dir: [0, -1], note: 'load_n tarp, south face' }),
      tex('tex_steel_girder', [32.2, 1.0, 24.1], { dir: [-1, 0], fy: 0.42, note: 'crane house, west face' }),
      tex('tex_boat_hull_paint', [44, 0.7, 28.2], { dir: [0, -1], rat: false, cams: {
        rat: { pos: [44, 0.2, 26.3], target: [44, 0.7, 28.2] }, close: { pos: [44, 0.22, 26.45], target: [44, 0.9, 28.2] }, wide: { pos: [44, 0.5, 25.0], target: [44, 0.9, 28.2] } },
        note: 'transom, from the quay (1.8 m off)' }),
      tex('tex_boat_deck_steel_wet', [44, 1.48, 31], { fy: 1.48, note: 'boat deck, aft' }),
      tex('tex_rope_mooring', [40.45, 0.6, 26.3], { dir: [0, -1], small: true, note: 'mooring rope a, off bollard A' }),
      dec('decal_oil_slick_dock', [12.2, 0, 14.6], { note: 'dock floor' }),
      dec('decal_floor_drain_steel', [20.0, 0, 9.9], { small: true, note: 'warehouse floor' }),
      dec('decal_rat_fur_tufts', [14.9, 0, 9.9], { tiny: true, note: 'warehouse floor (0.14 m)' }),
      dec('decal_storm_debris_scatter', [2.8, 0, 11.6], { note: 'yard' }),
      dec('decal_fishing_net_tangle', [28.6, 0, 24.0], { note: 'dock' }),
      dec('decal_wave_foam_dock_edge', [33.0, 0, 26.45], { dir: [0, -1], note: 'dock edge' }),
      dec('decal_rope_frayed', [48.55, 0, 25.35], { small: true, note: 'dock, east end (0.45 m)' }),
      dec('decal_container_scrape_paint', [3.6, 0, 5.2], { note: 'yard floor' }),
      dec('decal_bolt_ring_rust', [31.72, 0.42, 23.2], { dir: [0, 1], tiny: true, note: 'crane base plate (0.16 m)' }),
    ],
  },
  kurosawa: {
    region: 'kurosawa_hq',
    title: 'Kurosawa HQ roof',
    looks: [{ id: 'night', time: 'night', weather: 'storm' }], // the roof has no day look: a day load draws the same storm night
    prepare: async () => {
      D.region('gusts', { seek: 'quiet', debris: false });
      D.region('storm', { pin: 0 });
    },
    spots: [
      tex('tex_roof_concrete_storm', [11.4, 0, 8.9], { note: 'roof floor' }),
      tex('tex_neon_panel_red_tube', [17.06, 1.6, 7.1], { dir: [-1, 0], fy: 0.9, note: 'KURO sign panel, from the catwalk' }),
      dec('decal_roof_puddle_storm', [8.2, 0, 10.6], { note: 'roof floor' }),
      dec('decal_bolt_ring_rust', [16.74, 0.91, 7.1], { dir: [-1, 0], tiny: true, note: 'catwalk plate (0.14 m)' }),
      dec('decal_shiro_paw_prints_wet', [12.0, 0, 12.8], { note: 'roof floor' }),
      dec('decal_white_fur_tufts', [11.8, 0, 14.6], { tiny: true, note: 'roof floor (0.18 m)' }),
      dec('decal_storm_debris_scatter', [5.6, 0, 14.5], { note: 'roof floor' }),
    ],
  },
  kujo: {
    region: 'kujo_facility',
    title: 'Kujo facility',
    looks: [{ id: 'night', time: 'night', weather: 'clear' }],
    prepare: () => {},
    spots: [
      tex('tex_ceiling_tile', [3.0, 4.2, 6.5], { rat: [3.0, 3.3, 4.5], cams: {
        rat: { pos: [3.0, 3.45, 4.5], target: [3.0, 4.2, 6.5] }, close: { pos: [3.0, 3.45, 4.5], target: [3.0, 4.2, 5.4] }, wide: { pos: [6.0, 0.3, 8.0], target: [3.0, 4.2, 6.5] } },
        note: 'ceiling, from the duct top (0.9 m)' }),
      tex('tex_steel_brushed', [3.0, 0.45, 5.4], { dir: [-1, 0], note: 'lab bench, west end (cabinetPaint)' }),
      tex('tex_conveyor_belt_rubber', [17.2, 0.16, 12.0], { fy: 0.16, rat: [17.2, 0.16, 12.45], cams: { wide: { pos: [17.2, 0.55, 13.3], target: [17.2, 0.16, 12.0] } }, note: 'belt rubber' }),
      tex('tex_glass_frosted_panel', [12.2, 0.45, 3.06], { dir: [0, 1], fy: 0, rat: false, note: 'gas chamber glass, from inside' }),
      dec('decal_cage_tag_blank', [16.81, 0.75, 0.74], { dir: [0, 1], fy: 0.4, small: true, min: 0.01, cams: { close: { pos: [16.81, 0.8, 0.9], target: [16.81, 0.75, 0.74] } }, note: 'cage front tag, rack R1 (0.06 m)' }),
      dec('decal_floor_drain_steel', [4.6, 0, 7.9], { small: true, note: 'lab floor' }),
      dec('decal_rat_fur_tufts', [17.3, 0, 3.1], { dir: [0, 1], tiny: true, note: 'cage room floor (0.15 m)' }),
      dec('decal_coffee_ring_papers', [10.94, 0.74, 6.62], { dir: [1, 0], fy: 0.74, small: true, note: 'security desk top (0.28 m)' }),
      dec('decal_sprinkler_wet_pool', [20.0, 0, 8.5], { dynamic: 'sprinklers', note: 'cage room, sprinklers on (M44)' }),
    ],
  },
};

const R = REGIONS[which];
if (!R) return { ok: false, reason: `unknown fitregion ${which}`, log };

const dist = { rat: 0.6, close: 0.3, wide: 1.2 };
const height = { rat: 0.17, close: 0.12, wide: 0.5 };
// A decal 0.06 to 0.3 m across (`small`) is seen from 0.22 m and 0.2 m up in the close view, so it is not a sliver at a grazing angle.
const SMALL = { dist: 0.22, height: 0.2 };
// `tiny` (under 0.2 m: fur tufts, bolt rings) is seen from 0.15 m.
const TINY = { dist: 0.15, height: 0.15 };
const norm = (d) => { const l = Math.hypot(d[0], d[1]) || 1; return [d[0] / l, d[1] / l]; };
const r2 = (n) => Math.round(n * 100) / 100;

function poses(s) {
  const d = norm(s.dir || [0, -1]);
  const fy = s.fy !== undefined ? s.fy : s.at[1];
  const out = {};
  for (const v of ['rat', 'close', 'wide']) {
    const sz = s.tiny ? TINY : s.small ? SMALL : null;
    const dd = v === 'close' && sz ? sz.dist : dist[v];
    const hh = v === 'close' && sz ? sz.height : height[v];
    out[v] = (s.cams && s.cams[v]) || { pos: [s.at[0] + d[0] * dd, fy + hh, s.at[2] + d[1] * dd], target: s.at };
  }
  let rat = s.rat;
  if (rat === undefined) {
    // Beside the spot, a little toward the camera: in the rat view the rat stands to the right of the surface it looks at.
    rat = [s.at[0] + d[0] * 0.3 - d[1] * 0.3, fy, s.at[2] + d[1] * 0.3 + d[0] * 0.3];
  }
  return { cams: out, rat, yaw: Math.atan2(-d[0], -d[1]) };
}

async function load(look) {
  await D.loadRegion(R.region, { time: look.time, weather: look.weather });
  await S.until(`region ${R.region}`, () => D.state().region === R.region && (!D.state().player || (D.state().player && D.state().player.grounded)), 25);
  D.region('aiCones', { on: false });
  await R.prepare();
  D.hud(false);
  await S.waitSim(1.0);
}

async function place(feet, yaw) {
  if (!feet) return; // rat: false, the rat stays where the last spot left it (out of this frame)
  D.region('cameraPlace', { feet, yaw, pitch: 0.1 });
  D.region('cameraPlace', { feet, yaw, pitch: 0.1 });
  await S.waitSim(0.6);
}

async function view(spot, pose, name) {
  D.setCamera(pose);
  await S.waitSim(0.3);
  D.hud(false);
  await S.frames(3);
  await window.__shot(name);
  const c = await D.region('fitCoverage', {});
  const row = c.rows.find((r) => r.id === spot.id);
  return { share: row ? row.share : 0, dist: row ? row.dist : 0, top: c.rows.slice(0, 3).map((r) => `${r.id} ${Math.round(r.share * 100)}%`).join(', ') };
}

const spots = R.spots.filter((s) => !only.length || only.includes(s.id));
const results = {};
const fails = [];
try {
  // ---- Look 1: the story look; rat, close and wide views.
  await load(R.looks[0]);
  for (const s of spots) {
    if (s.dynamic === 'sprinklers') {
      D.region('facility', { stage: { sprinklers: true } });
      await S.waitSim(2.5);
      const sp = await D.region('fitSpots', { ids: [s.id] });
      const list = (sp && sp[s.id]) || [];
      if (!list.length) { fails.push(`${s.id}: no pool instance after the sprinklers started`); continue; }
      const inRoom = list.find((p) => p.pos && p.pos[0] > 15.2 && p.pos[0] < 24.8 && p.pos[2] > 0.5 && p.pos[2] < 10.5) || list[0];
      s.at = [inRoom.pos[0], inRoom.pos[1], inRoom.pos[2]];
      note(`${s.id}: pool at ${JSON.stringify(s.at)}, ${list.length} pools, size ${inRoom.size}`);
    }
    const pz = poses(s);
    await place(pz.rat || null, pz.yaw);
    const rec = (results[s.id] = { spot: s, views: {} });
    for (const v of ['rat', 'close', 'wide']) {
      const m = await view(s, pz.cams[v], `fit_${which}_${s.id}_${v}`);
      rec.views[v] = m;
    }
    note(`${s.id}: coverage rat ${rec.views.rat.share} close ${rec.views.close.share} wide ${rec.views.wide.share}; close view sees ${rec.views.close.top}; wide view sees ${rec.views.wide.top}`);
    if (rec.views.close.share < (s.min ?? 0.04)) fails.push(`${s.id}: the close view covers ${rec.views.close.share} of the frame (sees ${rec.views.close.top})`);
    S.progress && S.progress(`${which} ${s.id}`);
  }
  // ---- Look 2: the close view again in daylight, where the region has a day look.
  if (R.looks[1] && !noDay) {
    await load(R.looks[1]);
    for (const s of spots) {
      if (s.dynamic) continue;
      const pz = poses(s);
      await place(pz.rat || null, pz.yaw);
      const m = await view(s, pz.cams.close, `fit_${which}_${s.id}_day`);
      results[s.id].views.day = m;
      note(`${s.id}: day close coverage ${m.share}`);
    }
  }
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}

// ---- Sheets: one row per id, one column per view.
const VIEWS = [['rat', 'rat height 0.6 m'], ['close', 'close 0.3 m'], ['wide', 'wide 1.2 m'], ['day', 'close, day']];
const groups = {};
for (const s of spots) (groups[s.group] = groups[s.group] || []).push(s);
const sheets = [];
for (const [g, list] of Object.entries(groups)) {
  const cols = VIEWS.filter(([v]) => list.some((s) => results[s.id] && results[s.id].views[v]));
  sheets.push({
    name: `fit_${which}_${g}`,
    title: `${R.title}: ${g} fit shoot (${list.length} ids)`,
    subtitle: 'one row per asset id; rat height 0.6 m, close 0.3 m, wide 1.2 m; coverage = share of the frame that is the asset',
    times: cols.map(([, label]) => label),
    timesLabel: 'view',
    tile: [330, 186],
    palette: true,
    rows: list.map((s) => {
      const r = results[s.id];
      const covs = cols.map(([v]) => (r.views[v] ? `${v} ${Math.round(r.views[v].share * 100)}%` : '')).filter(Boolean);
      const cov = [covs.slice(0, 2).join('  '), covs.slice(2).join('  ')].filter(Boolean);
      return {
        label: s.id,
        labelSize: 17,
        sub: s.note,
        note: [`at ${s.at.map(r2).join(', ')}`, ...cov.map((c, i) => (i ? `        ${c}` : `cover ${c}`))],
        shots: cols.map(([v]) => (r.views[v] ? `fit_${which}_${s.id}_${v}` : `fit_${which}_${s.id}_none`)),
      };
    }),
  });
}
const summary = { sheets, coverage: Object.fromEntries(Object.entries(results).map(([id, r]) => [id, Object.fromEntries(Object.entries(r.views).map(([v, m]) => [v, m.share]))])) };
note(`${Object.keys(results).length} ids, ${Object.values(results).reduce((n, r) => n + Object.keys(r.views).length, 0)} shots`);
if (fails.length) return { ok: false, reason: fails.join(' | '), log, summary };
return { ok: true, log, summary };
