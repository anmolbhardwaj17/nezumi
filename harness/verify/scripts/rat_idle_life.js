// Haru's idles in the running game (P6-003), stealth lab, no mission. Page-side: the body of an async function. The rat is driven
// only through debug.input; region('ratIdle') reads the idle and sets the wet coat.
//   A  stands still away from the cook: he grooms inside 15 s; move cancels it on the next step
//   B  a soaked coat: he stops, shakes within 2 s, the coat falls, two sprays leave it
//   C  sneak held: no idle starts in 16 s
//   D  the cook near: he goes tense, watches the threat, no relaxed idle
//   E  no noise event with source player in any of it while standing
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const idle = () => D.region('ratIdle');
const pos = () => D.state().player.pos;
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const noises = (t) => since(t).filter((e) => e.type === 'noise:emit' && e.data.source === 'player');
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const dist = () => {
  const c = cook();
  const p = pos();
  return c ? Math.hypot(c.pos[0] - p[0], c.pos[2] - p[2]) : Infinity;
};
const problems = [];
/** A shot from the game camera, then a close one from in front of his left cheek (the follow camera sees his back). */
const shots = async (name) => {
  await window.__shot(`rat_idle_${name}`);
  const p = pos();
  const f = D.state().player.yaw ?? 0;
  const fwd = [Math.sin(f), Math.cos(f)];
  const left = [Math.cos(f), -Math.sin(f)];
  D.setCamera({ pos: [p[0] + fwd[0] * 0.3 + left[0] * 0.22, p[1] + 0.1, p[2] + fwd[1] * 0.3 + left[1] * 0.22], target: [p[0] + fwd[0] * 0.05, p[1] + 0.06, p[2] + fwd[1] * 0.05] });
  await S.frames(2);
  await window.__shot(`rat_idle_${name}_close`);
};
try {
  note(`start at ${pos().map((x) => x.toFixed(2))} cook ${dist().toFixed(2)} m, idle ${JSON.stringify(idle())}`);
  // A: the groom.
  let t0 = mark();
  await S.until('a groom', () => idle().act === 'groom', 17, { ctx: () => JSON.stringify(idle()) });
  note(`groom started, face ${idle().face}, cook ${dist().toFixed(2)} m`);
  await S.waitSim(1.4);
  if (idle().face !== 'sleepy') problems.push(`face while washing is ${idle().face}`);
  await shots('groom');
  if (noises(t0).length) problems.push(`${noises(t0).length} noise events from the groom`);
  const c0 = idle().cancelled;
  D.input('move', [0, 1]);
  await S.frames(2);
  if (idle().act !== null || idle().cancelled !== c0 + 1) problems.push(`move did not cancel: ${JSON.stringify(idle())}`);
  note(`cancelled by move, act ${idle().act}`);
  await S.waitSim(0.5);
  D.input('move', [0, 0]);
  // B: wet.
  await S.until('standing', () => D.state().player.speed === undefined || D.state().player.speed < 0.05, 3);
  D.region('ratIdle', { wet: 1 });
  t0 = mark();
  await S.until('a shake', () => idle().act === 'shake', 3, { ctx: () => JSON.stringify(idle()) });
  note(`shake started, wet ${idle().wet}`);
  const t1 = mark();
  await S.waitSim(0.55);
  await shots('shake');
  await S.waitSim(0.5);
  const sprays = since(t0).filter((e) => e.type === 'player:idle' && e.data.phase === 'spray').length;
  if (sprays !== 2) problems.push(`${sprays} sprays`);
  if (idle().wet >= 0.35) problems.push(`coat still wet after the shake: ${idle().wet}`);
  note(`before the shake ${JSON.stringify(noises(t0).map((e) => [e.t, e.data.kind, e.data.radius]))}`);
  if (noises(t1).length) problems.push(`noise from the shake: ${JSON.stringify(noises(t1).map((e) => [e.t, e.data.kind, e.data.radius]))}`);
  await S.until('the shake over', () => idle().act === null, 3);
  // C: sneak held.
  D.region('ratIdle', { wet: 0 });
  D.input('sneak', true);
  const g0 = idle().groom;
  await S.waitSim(16);
  if (idle().groom !== g0 || idle().act !== null) problems.push(`an idle played in sneak: ${JSON.stringify(idle())}`);
  D.input('sneak', false);
  note(`sneak held 16 s: no idle, cook ${dist().toFixed(2)} m`);
  // D: the cook near. He patrols; walk at him until the tense range, then stand.
  const walk = async () => {
    for (let i = 0; i < 1200 && dist() > 2.2; i++) {
      const c = cook();
      const p = pos();
      const dx = c.pos[0] - p[0];
      const dz = c.pos[2] - p[2];
      const yaw = D.region('cameraYaw');
      const fwd = [Math.sin(yaw), Math.cos(yaw)];
      const right = [-Math.cos(yaw), Math.sin(yaw)];
      const l = Math.hypot(dx, dz) || 1;
      D.input('move', [((dx * right[0] + dz * right[1]) / l) * 0.6, ((dx * fwd[0] + dz * fwd[1]) / l) * 0.6]);
      await S.frames(1);
    }
    D.input('move', [0, 0]);
  };
  await walk();
  note(`beside the cook: ${dist().toFixed(2)} m`);
  t0 = mark();
  await S.until('tense', () => idle().tense, 3, { ctx: () => `${JSON.stringify(idle())} cook ${dist().toFixed(2)} m` });
  await S.waitSim(0.5);
  note(`tense: ${JSON.stringify(idle())}`);
  if (idle().face !== 'scared') problems.push(`tense face ${idle().face}`);
  if (!idle().threat) problems.push('no threat watched');
  await shots('tense');
  const g1 = idle().groom;
  await S.waitSim(1.5);
  if (idle().groom !== g1) problems.push('a groom started near a threat');
  if (noises(t0).length) problems.push(`${noises(t0).length} noise events while tense`);
  return { ok: problems.length === 0, reason: problems.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message), log };
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
}
