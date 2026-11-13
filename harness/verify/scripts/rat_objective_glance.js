// P7-226 the head's glance at the objective, in move_course. Page side: the body of an async function.
// Four cases, the rat walking (real input, debug.input move [0, 1] after a cameraPlace behind it) with a staged objective
// point (`region('lookGlance', {objective})`):
//   toward  the objective straight ahead (camera in front of the rat)
//   past    the objective 0.6 m to the side, walked past (camera side on)
//   behind  the objective beside the rat, then behind it as it walks away (camera in front, on the objective's side)
//   wall    the objective behind the single wall, walked along the wall (camera side on, the wall behind the rat)
// Each still has a twin from straight above (`_top`), where the head's turn against the body reads plainly.
// Every 0.1 s of sim the probe logs the pick, the look strength and the head's yaw and pitch against the body
// (`lookGlance`: head = the skull's direction, turn = the look layer's share). A still every 0.35 s, 8 a case, on the sheet
// sheet_p7_226 (`summary.sheets`). FAILS when (the new rules, P7-226):
//   - the look layer turns the head more than 45 degrees (a glance at most 38, the threat look is not staged here),
//   - in the wall case the look is on the objective at all (the wall blocks the line of sight),
//   - a glance at the objective starts or holds (glance phase in or hold) while it is over 75 degrees off the heading
//     (the ease out of a glance at a target walked past may finish),
//   - the look layer's yaw turns faster than 150 degrees a second of sim between samples (a snap).
// `window.__glanceTag` names the shots (default p7_226; the before sheet ran with p7_226_before). `window.__glanceOld`
// true runs the look rules before P7-226 (`lookGlance {old: true}`, the negative control: it must FAIL).
const D = window.__nezumi.debug;
const S = window.__sim;
// Negative control: NEZUMI_QUERY=glanceold=1 (the URL's glanceold) runs the old rules and names the shots p7_226_before.
const oldRules = window.__glanceOld === true || new URLSearchParams(location.search).get('glanceold') === '1';
const tag = window.__glanceTag || (oldRules ? 'p7_226_before' : 'p7_226');
const log = [];
const problems = [];
const player = () => D.state().player;
const E = Math.PI / 2;
const CASES = [
  { id: 'toward', label: 'toward, from the front', feet: [-0.5, 0, 3.55], yaw: E, obj: [1.9, 0, 3.55], cam: [0.5, 0.1, 0.18], aim: [0, 0.05, 0] },
  { id: 'past', label: 'walking past, side on', feet: [-0.6, 0, 3.25], yaw: E, obj: [0.6, 0, 3.85], cam: [0.12, 0.12, 0.55], aim: [0.04, 0.05, 0] },
  { id: 'behind', label: 'objective beside, then behind', feet: [0.0, 0, 3.6], yaw: E, obj: [0.0, 0, 4.25], cam: [0.45, 0.11, -0.3], aim: [0, 0.05, 0] },
  { id: 'wall', label: 'objective behind a wall', feet: [-0.15, 0, 4.22], yaw: E, obj: [0.6, 0, 4.62], cam: [-0.1, 0.1, 0.5], aim: [0.04, 0.05, 0], stopX: 1.15 },
];
const SHOTS = 8;
const EVERY = 0.35;
const PROBE = 0.1;
const r2 = (x) => Math.round(x * 100) / 100;
const files = [];
try {
  await S.until('the rat on the ground', () => player() && player().grounded, 10);
  D.hud(false);
  D.region('lookGlance', { old: oldRules });
  const rows = [];
  for (const c of CASES) {
    D.input('move', [0, 0]);
    D.region('lookGlance', { objective: c.obj });
    D.region('cameraPlace', { feet: c.feet, yaw: c.yaw, pitch: 0.2 });
    await S.waitSim(0.6);
    const lines = [];
    const shots = [];
    const tops = [];
    const yaws = [];
    D.input('move', [0, 1]);
    let prevTurn = null;
    let prevT = 0;
    let prevPos = null;
    let maxTurn = 0;
    let maxStep = 0;
    let wallLook = 0;
    let behindLook = 0;
    const total = SHOTS * EVERY;
    let nextShot = 0;
    for (let t = 0; t <= total + 1e-6; t += PROBE) {
      const L = D.region('lookGlance');
      const p = player();
      // The wall case stops at the wall's east end (it stands there, the goal still hidden, before a box beyond it).
      if (c.stopX !== undefined && p.pos[0] > c.stopX) D.input('move', [0, 0]);
      const dx = c.obj[0] - p.pos[0];
      const dz = c.obj[2] - p.pos[2];
      let off = Math.atan2(dx, dz) - L.facing;
      off -= Math.PI * 2 * Math.round(off / (Math.PI * 2));
      const offDeg = Math.round((off * 180) / Math.PI);
      const onObj = L.kind === 'objective';
      if (onObj && c.id === 'wall') wallLook++;
      const turn = L.turn[0];
      if (onObj && Math.abs(offDeg) > 75 && (L.glance.phase === 'in' || L.glance.phase === 'hold')) behindLook++;
      maxTurn = Math.max(maxTurn, Math.abs(turn));
      const now = D.clock().t;
      const speed = prevPos && now - prevT > 1e-4 ? Math.hypot(p.pos[0] - prevPos[0], p.pos[2] - prevPos[2]) / (now - prevT) : 0;
      prevPos = p.pos;
      if (prevTurn !== null && now - prevT > 1e-4) maxStep = Math.max(maxStep, Math.abs(turn - prevTurn) / (now - prevT));
      prevTurn = turn;
      prevT = now;
      lines.push(`${c.id} t ${t.toFixed(1)} pos ${r2(p.pos[0])},${r2(p.pos[2])} objOff ${offDeg} kind ${L.kind ?? '-'} glance ${L.glance.phase} ${L.glance.w.toFixed(2)} str ${L.strength.toFixed(2)} turn ${L.turn[0]},${L.turn[1]} head ${L.head[0]},${L.head[1]} simT ${D.clock().t.toFixed(2)}`);
      if (t + 1e-6 >= nextShot && shots.length < SHOTS) {
        const q = p.pos;
        const f = [Math.sin(c.yaw), Math.cos(c.yaw)];
        const side = [f[1], -f[0]];
        // The camera offset is in the case's heading frame: [ahead, up, right] (right of a rat facing +x is -z).
        const o = c.cam;
        const pos = [q[0] + f[0] * o[0] + side[0] * o[2], q[1] + o[1], q[2] + f[1] * o[0] + side[1] * o[2]];
        const tgt = [q[0] + f[0] * c.aim[0], q[1] + c.aim[1], q[2] + f[1] * c.aim[0]];
        D.setCamera({ pos, target: tgt });
        await D.frames(2);
        const name = `${tag}_${c.id}_${String(shots.length).padStart(2, '0')}`;
        await S.shot(name);
        shots.push(name);
        // From straight above (a little behind): the head's turn against the body reads plainly.
        // The rat moves on while the camera settles (about 0.075 s of sim): lead it by its speed.
        const lead = 0.05 + 0.075 * speed;
        D.setCamera({ pos: [q[0] + f[0] * (lead - 0.04), q[1] + 0.75, q[2] + f[1] * (lead - 0.04)], target: [q[0] + f[0] * lead, q[1], q[2] + f[1] * lead] });
        await D.frames(2);
        await S.shot(`${name}_top`);
        tops.push(`${name}_top`);
        yaws.push(`${Math.round(L.head[0])}`);
        nextShot += EVERY;
      }
      await S.waitSim(PROBE);
    }
    D.input('move', [0, 0]);
    log.push(`${c.id}: max look turn ${maxTurn.toFixed(1)} deg, fastest turn ${maxStep.toFixed(0)} deg/s, objective looks through the wall ${wallLook}, glances held past 75 deg off the heading ${behindLook}`);
    files.push({ name: `${tag}_${c.id}.log`, text: lines.join('\n') });
    log.push(...lines.filter((_, i) => i % 3 === 0));
    if (maxTurn > 45) problems.push(`${c.id}: the look turned the head ${maxTurn.toFixed(1)} deg (over 45)`);
    if (maxStep > 150) problems.push(`${c.id}: the look yaw turned ${maxStep.toFixed(0)} deg/s (over 150: a snap)`);
    if (wallLook > 0) problems.push(`wall: the head looked at the objective through the wall in ${wallLook} samples`);
    if (behindLook > 0) problems.push(`${c.id}: a glance at the objective eased in or held over 75 deg off the heading in ${behindLook} samples`);
    rows.push({ label: c.label, sub: `max turn ${maxTurn.toFixed(0)} deg, fastest ${maxStep.toFixed(0)} deg/s`, shots, crop: [0.2, 0.18, 0.6, 0.64], gap: rows.length > 0 });
    rows.push({ label: `${c.id}, from above`, sub: `head yaw: ${yaws.join(' ')}`, shots: tops, crop: [0.3, 0.04, 0.4, 0.92] });
  }
  D.region('lookGlance', { objective: null, old: false });
  const sheets = [{ name: `sheet_${tag}`, title: `P7-226 head glance at the objective (${tag})`, subtitle: 'move_course, walk, the objective staged with lookGlance', times: Array.from({ length: SHOTS }, (_, k) => `${(k * EVERY).toFixed(2)} s`), rows }];
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; ') || undefined, log, summary: { sheets, files } };
} catch (e) {
  D.input('move', [0, 0]);
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary: { sheets: [], files } };
}
