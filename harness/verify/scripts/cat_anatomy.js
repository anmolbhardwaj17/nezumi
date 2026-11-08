// cat_anatomy (P6-062; GAME.md "Cat anatomy (mentor, 2026-11-08)"). Page side: the body of an async function, run in
// shiro_lab with the targets file as data (scenario step `data: harness/verify/cat_anatomy_targets.json`). Every number
// comes from the read only probe debug.region('catAnatomy', {look}) (src/actors/cat/catAnatomyProbe.ts), which poses its
// own model of each look with the moving cats' gait code, skins it on the CPU and measures it: the bones and the skin
// stretch, the neck, the head carriage, the trunk, the legs, the head and face, the eyes, the walk, the run, the stalk,
// the turns and looks, the budget. Writes `metrics['<look>:<row id>']` like rat_gait and FAILS only enforced rows out of
// range (or not measured).
const D = window.__nezumi.debug;
const S = window.__sim;
const T = window.__scriptData;
if (!T || !Array.isArray(T.rows)) return { ok: false, reason: 'no targets: the scenario step needs data: harness/verify/cat_anatomy_targets.json' };
const log = [];
const note = (s) => log.push(s);
const r4 = (n) => (typeof n === 'number' ? Math.round(n * 10000) / 10000 : n);
const looks = Array.isArray(T.looks) ? T.looks : ['shiro', 'kit_shiro', 'market', 'tabby'];
const reports = {};
const detail = {};
try {
  for (const look of looks) {
    const t0 = performance.now();
    const r = D.region('catAnatomy', { look });
    if (!r || !r.values) return { ok: false, reason: `catAnatomy gave no report for ${look}: ${JSON.stringify(r)}`, log };
    reports[look] = r.values;
    detail[look] = r.detail;
    note(`${look}: measured in ${Math.round(performance.now() - t0)} ms`);
    await S.frames(1); // let a frame draw between the heavy measures
  }
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}

const metrics = {};
const failures = [];
let measured = 0;
let pending = 0;
for (const row of T.rows) {
  const rowLooks = Array.isArray(row.looks) ? row.looks : looks;
  for (const look of rowLooks) {
    if (!reports[look]) continue;
    const range = (row.ranges && row.ranges[look]) || row.range;
    const key = `${look}:${row.id}`;
    const v = reports[look][row.measure];
    if (v === undefined || v === null || Number.isNaN(v)) {
      metrics[key] = { value: null, pending: true, enforced: row.enforced, range };
      pending++;
      if (row.enforced) failures.push(`${key} was not measured`);
      continue;
    }
    measured++;
    const ok = v >= range[0] - 1e-9 && v <= range[1] + 1e-9;
    metrics[key] = { value: r4(v), ok, enforced: row.enforced, range, ...(row.unit ? { unit: row.unit } : {}) };
    if (row.enforced && !ok) failures.push(`${key} = ${r4(v)} ${row.unit || ''} (target ${range[0]} to ${range[1]})`);
  }
}
for (const look of looks) {
  const v = reports[look] || {};
  note(
    `${look}: withers ${v.withers_height} m, neck ${v.neck_narrow_ratio}x head at ${v.neck_angle_idle} deg (walk ${v.neck_angle_walk}, stalk ${v.neck_angle_stalk}, crouch ${v.neck_angle_crouch}), eyes ${v.eye_height_idle}x withers; chest ${v.chest_low}, tuck ${v.loin_tuck}, croup ${v.croup}, blades ${v.blade_ridge} m; elbows ${v.elbow_vs_chest}, hock ${v.hock_angle} deg; eye ${v.eye_aspect} wide, tilt ${v.eye_tilt} deg, proud ${v.eye_proud} m; walk bob ${v.walk_head_bob}, yaw ${v.walk_spine_yaw} deg; run ${v.run_spine_pitch_range} deg (max share ${v.run_spine_max_share}); turn ${v.turn_spine_yaw} deg, head lead ${v.turn_head_lead}; look neck ${v.look_neck_share}, spine ${v.look_spine_share}; bones ${v.bones_spine} spine, ${v.bones_neck} neck, stretch ${v.skin_bend_stretch}x; ${v.triangles} triangles`,
  );
}
note(`${T.rows.length} cat anatomy rows, ${measured} values over ${looks.length} looks (${pending} not measured), ${failures.length} enforced out of range`);
if (failures.length) return { ok: false, reason: `cat anatomy targets out of range: ${failures.join('; ')}`, metrics, detail, log };
return { ok: true, metrics, detail, log };
