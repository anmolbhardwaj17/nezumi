// rat_gait (P2-054, P2-055; GAME.md "Rat anatomy"). Page side: the body of an async function, run in rat_lab with the
// targets file as data (scenario step `data: harness/verify/anatomy_targets.json`). Every number comes from the read only
// probe debug.region('anatomy', {measure, ...}), which drives a headless rat with fixed steps on the lab's ramp, step
// field and flat floor: foot slide per planted step, trot timing, belly height, paws under the ground and limbs in the
// torso (walk and sneak), the gallop's back flex, slide and interpenetration, the spine and the tail in turns, the tail
// at a jump and against a lean, the head look at. Writes `metrics` like move_feel and FAILS any enforced row that is out
// of range.
const D = window.__nezumi.debug;
const T = window.__scriptData;
if (!T || !Array.isArray(T.rows)) return { ok: false, reason: 'no targets: the scenario step needs data: harness/verify/anatomy_targets.json' };
const log = [];
const note = (s) => log.push(s);
const S = window.__sim;
const r4 = (n) => (typeof n === 'number' ? Math.round(n * 10000) / 10000 : n);
// P3-014: the same probe on another variant (scenario rat_gait_dobu sets window.__ratGaitVariant = 'dobu').
const VARIANT = typeof window.__ratGaitVariant === 'string' ? window.__ratGaitVariant : null;
const A = (o) => D.region('anatomy', VARIANT ? { ...o, variant: VARIANT } : o);
const V = {};
const detail = {};
try {
  const slides = {};
  for (const state of ['walk', 'sneak']) {
    for (const surface of ['flat', 'ramp', 'steps']) {
      const r = A({ measure: 'footSlide', state, surface, steps: 20 });
      slides[`${state}_${surface}`] = r;
      V[`foot_slide_${state}_${surface}`] = r.maxSlide;
      note(`${state} ${surface}: slide max ${(r.maxSlide * 1000).toFixed(2)} mm (mean ${(r.meanSlide * 1000).toFixed(2)}) over ${r.steps.join('/')} steps (${r.downs.join('/')} touch downs); belly ${r.belly.min} to ${r.belly.max} m; paw min ${(r.pawMin * 1000).toFixed(1)} mm; torso ${(r.torsoDepth * 1000).toFixed(1)} mm; snout ${(r.snoutMin * 1000).toFixed(1)} mm, whiskers ${(r.whiskerMin * 1000).toFixed(1)} mm; tail ${(r.tailMin * 1000).toFixed(1)} mm${surface === 'ramp' ? ` (${(r.tailMinDown * 1000).toFixed(1)} mm walking down)` : ''}; pair lag ${r.pairLag.join('/')}`);
      if (r.worst) detail[`${state}_${surface}`] = r.worst;
      await S.frames(1); // let a frame draw between the heavy measures
    }
  }
  // Pair timing both ways on every surface (P2-054 attempt 2: the ramp broke the trot while flat was fine).
  const all = Object.values(slides);
  V.trot_pair_lag = Math.max(...all.map((r) => Math.max(...r.pairLag)));
  V.trot_steps_balance = Math.max(...all.map((r) => Math.max(...r.downs) / Math.max(1, Math.min(...r.downs))));
  V.belly_uneven = Math.min(...['walk_ramp', 'walk_steps', 'sneak_ramp', 'sneak_steps'].map((k) => slides[k].belly.min));
  V.snout_clear = Math.min(...all.map((r) => r.snoutMin));
  V.whisker_clear = Math.min(...all.map((r) => r.whiskerMin));
  // Lowest tail skin over the ground on every surface, and walking down the ramp alone (P2-054 attempt 3).
  V.tail_clear = Math.min(...all.map((r) => r.tailMin));
  V.tail_clear_ramp_down = Math.min(slides.walk_ramp.tailMinDown, slides.sneak_ramp.tailMinDown);
  V.belly_walk = slides.walk_flat.belly.max;
  V.belly_sneak = slides.sneak_flat.belly.max;
  V.paw_under_ground = Math.min(...['walk_ramp', 'walk_steps', 'sneak_ramp', 'sneak_steps'].map((k) => slides[k].pawMin));
  V.torso_walk_sneak_flat = Math.max(slides.walk_flat.torsoDepth, slides.sneak_flat.torsoDepth);
  V.torso_ramp_steps = Math.max(...['walk_ramp', 'walk_steps', 'sneak_ramp', 'sneak_steps'].map((k) => slides[k].torsoDepth));

  const g = A({ measure: 'gallop' });
  const gf = A({ measure: 'gallop', speed: 2.6 });
  V.gallop_arch = g.arched;
  V.gallop_extend = g.extended;
  V.gallop_flex_range = g.range;
  V.foot_slide_gallop = g.maxSlide;
  V.foot_slide_gallop_fast = gf.maxSlide;
  V.gallop_torso = Math.max(g.torsoDepth, gf.torsoDepth);
  V.gallop_paw = Math.min(g.pawMin, gf.pawMin);
  note(`gallop 1.8 m/s: back ${g.arched} deg arched to ${g.extended} deg extended (range ${g.range}); slide ${(g.maxSlide * 1000).toFixed(2)} mm over ${g.steps} steps; torso ${(g.torsoDepth * 1000).toFixed(1)} mm, paw ${(g.pawMin * 1000).toFixed(1)} mm over ${g.phases} frames`);
  note(`gallop 2.6 m/s: slide ${(gf.maxSlide * 1000).toFixed(2)} mm over ${gf.steps} steps; torso ${(gf.torsoDepth * 1000).toFixed(1)} mm, paw ${(gf.pawMin * 1000).toFixed(1)} mm`);

  // GAME.md "Spine in moves" (P2-057): bunch at take off and on landing, sniff arch, reach stretch.
  const sm = A({ measure: 'spine' });
  V.spine_bunch_jump = sm.bunchJump;
  V.spine_bunch_land = sm.bunchLand;
  V.spine_sniff_arch = sm.sniffArch;
  V.spine_reach_stretch = sm.reachStretch;
  V.spine_moves_paw = sm.pawMin;
  note(`spine in moves: bunch ${sm.bunchJump} deg at take off and ${sm.bunchLand} on landing, sniff arch ${sm.sniffArch}, reach stretch ${sm.reachStretch}; paws ${(sm.pawMin * 1000).toFixed(1)} mm`);

  const tr = A({ measure: 'turn', state: 'run', turn: 3 });
  const tw = A({ measure: 'turn', state: 'walk', turn: 2 });
  V.spine_yaw_run_turn = tr.spineYaw;
  V.spine_mid_run_turn = tr.middleMin;
  V.spine_yaw_walk_turn = tw.spineYaw;
  V.tail_out_run_turn = tr.tailOut;
  const trr = A({ measure: 'turn', state: 'run', turn: -3 });
  V.turn_torso = Math.max(tr.torsoDepth, tw.torsoDepth, trr.torsoDepth);
  note(`run turn 3 rad/s: spine ${tr.spineYaw} deg (bones ${tr.bones.join(', ')}), tail out ${tr.tailOut} deg, slide ${(tr.maxSlide * 1000).toFixed(1)} mm, torso ${(tr.torsoDepth * 1000).toFixed(1)} mm; right turn spine ${trr.spineYaw} deg, tail ${trr.tailOut} deg, torso ${(trr.torsoDepth * 1000).toFixed(1)} mm`);
  note(`walk turn 2 rad/s: spine ${tw.spineYaw} deg, tail out ${tw.tailOut} deg`);

  const tail = A({ measure: 'tail', lean: 5 });
  V.tail_jump_rise = tail.jumpRise;
  V.tail_lean_counter = Math.sign(tail.lean) === -Math.sign(tail.leanSide) ? Math.abs(tail.leanSide) : -Math.abs(tail.leanSide);
  // P2-061: the same lean balancing along the lab wire (the balance pose, feet closed in, the tail held out).
  V.tail_lean_counter_wire = Math.sign(tail.lean) === -Math.sign(tail.wireSide) ? Math.abs(tail.wireSide) : -Math.abs(tail.wireSide);
  note(`tail: ${tail.jumpRise} deg up at the jump apex (${tail.groundRise} walking); ${tail.leanSide} deg side for a ${tail.lean} deg lean; ${tail.wireSide} deg on the wire`);

  const ly = A({ measure: 'look', yaw: 90, pitch: 0 });
  const lp = A({ measure: 'look', yaw: 0, pitch: -60 });
  const l75 = A({ measure: 'look', yaw: 75, pitch: 0, state: 'walk' });
  V.look_yaw_max = ly.reached.yaw;
  V.look_pitch_max = Math.abs(lp.reached.pitch);
  V.look_t90 = Math.max(l75.t90.yaw, ly.t90.yaw, lp.t90.pitch);
  V.look_body_turn = Math.max(Math.abs(ly.bodyTurn), Math.abs(lp.bodyTurn), Math.abs(l75.bodyTurn));
  note(`look: a sound at 90 deg turns the head ${ly.reached.yaw} deg in ${ly.t90.yaw} s; 60 deg below: ${lp.reached.pitch} deg in ${lp.t90.pitch} s; walking, 75 deg: ${l75.reached.yaw} deg in ${l75.t90.yaw} s; body turn ${V.look_body_turn} deg`);
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}

const rows = T.rows;
const metrics = {};
const failures = [];
for (const row of rows) {
  const v = V[row.measure];
  const want = row.range ? { range: row.range } : { expect: row.expect };
  if (v === undefined || v === null || Number.isNaN(v)) {
    metrics[row.id] = { value: null, pending: true, enforced: row.enforced, ...want };
    if (row.enforced) failures.push(`${row.id} was not measured`);
    continue;
  }
  const ok = row.range ? v >= row.range[0] - 1e-9 && v <= row.range[1] + 1e-9 : v === row.expect;
  metrics[row.id] = { value: r4(v), ok, enforced: row.enforced, ...want, ...(row.unit ? { unit: row.unit } : {}) };
  if (row.enforced && !ok) failures.push(`${row.id} = ${r4(v)} ${row.unit || ''} (target ${row.range ? `${row.range[0]} to ${row.range[1]}` : row.expect})`);
}
note(`${rows.length} rat anatomy rows${VARIANT ? ` on the ${VARIANT} variant` : ''}, ${failures.length} enforced out of range`);
if (failures.length) return { ok: false, reason: `rat anatomy targets out of range: ${failures.join('; ')}`, metrics, detail, log };
return { ok: true, metrics, detail, log };
