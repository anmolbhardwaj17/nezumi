// P4-008 Shiro's moves on the cat nav, in shiro_lab. Page side: the body of an async function. Orders go through
// region('catGo') (the hunter brain, P4-009, will give the same orders); the cat then moves on its own on the sim clock.
//   A  run: from the lane's west end to its east end at a run; speed over the middle 4 m must be 3.2 m/s (+-0.15)
//   B  jump: from the floor beside the 1.0 m crate stack onto its top (a jump link, rise 1.0)
//   C  leap: from pillar gap_1 to gap_2 across the 1.6 m gap (a leap link)
//   D  refuse the 2.2 m gap: gap_2 to gap_3 goes down and up again (drop, jump), never a leap; the nav lists the refusal
//   E  wire: the tower to the perch is no route (it needs the wire lab_wire); he stays put
//   F  squeeze: the floor to the pocket inside the cabinet is no route (it needs the squeeze pocket_gap)
//   G  ledge: box_one to the tower walks the 6 cm plank end to end: feet on its middle line, paws in one line under him
// Quotes every path (moves with gaps and rises) in the log. Shots shiro_moves_run, shiro_moves_leap, shiro_moves_beam,
// shiro_moves_wire.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const A = (n) => D.region('anchorPos', { name: n });
const W = () => D.region('catWalker', { id: 'shiro' })[0];
const r2 = (v) => Math.round(v * 100) / 100;
const quote = (label, p) => {
  if (!p) return log.push(`${label}: no path object`);
  const moves = (p.moves || []).map((m) => `${m.via}${m.gap !== undefined ? ` gap ${m.gap}` : ''}${m.rise !== undefined ? ` rise ${m.rise}` : ''} to ${m.surface} ${JSON.stringify(m.to)}`);
  log.push(`${label}: found ${p.found}${p.reason ? ` (${p.reason})` : ''}${moves.length ? `: ${moves.join(' > ')}` : ''}`);
};
const go = (to, gait) => D.region('catGo', { id: 'shiro', to, gait });
const place = (at, yaw) => D.region('catPlace', { id: 'shiro', at, yaw });
const arrive = async (what, sec = 12) => {
  await S.frames(2);
  await S.until(what, () => W().done, sec, { ctx: () => JSON.stringify({ pos: W().pos, mode: W().mode, speed: W().speed }) });
  return W();
};
try {
  D.hud(false);
  if (!W()) return fail('no moving cat shiro in the region');
  const nav = D.region('catNav');
  if (!nav) return fail('no cat nav');
  log.push(`nav: ${nav.surfaces.length} surfaces, ${nav.links.length} links, ${nav.refused.length} refused, narrow ${JSON.stringify(nav.narrow)}`);
  const beam = nav.surfaces.find((s) => s.id === 'beam');
  if (!beam || !beam.ledge) return fail('the plank is not a ledge surface');
  log.push(`ledge beam: ${r2((beam.max[1] - beam.min[1]) * 100)} cm wide, ${r2(beam.max[0] - beam.min[0])} m long`);

  // ---- A: the run speed.
  const L0 = A('shiro_start');
  const L1 = A('lane_end');
  place(L0, Math.PI / 2);
  await S.frames(2);
  const pA = go(L1, 'run');
  quote('A run', pA);
  const samples = [];
  await S.until('the run past x 2.2', () => {
    const w = W();
    samples.push({ t: D.clock().t, x: w.pos[0], v: w.speed });
    return w.pos[0] > 2.2 || w.done;
  }, 8);
  const inA = samples.filter((s) => s.x >= -2 && s.x <= 2);
  if (inA.length < 10) return fail(`too few run samples in the middle (${inA.length})`);
  const a0 = inA[0];
  const a1 = inA[inA.length - 1];
  const speed = (a1.x - a0.x) / (a1.t - a0.t);
  const vmax = Math.max(...samples.map((s) => s.v));
  log.push(`A run speed over x -2 to 2: ${speed.toFixed(3)} m/s (${(a1.x - a0.x).toFixed(2)} m in ${(a1.t - a0.t).toFixed(3)} s), top ${vmax.toFixed(3)}`);
  if (Math.abs(speed - 3.2) > 0.15) return fail(`run speed ${speed.toFixed(3)} m/s, want 3.2 +- 0.15`);
  // A still of the run (held, side on from the yard at rat height).
  D.region('catHold', { id: 'shiro', on: true });
  const pr = W().pos;
  D.setCamera({ pos: [pr[0] - 0.4, 0.12, pr[2] + 1.3], target: [pr[0], 0.2, pr[2]] });
  await S.frames(3);
  await S.shot('shiro_moves_run');
  D.region('catHold', { id: 'shiro', on: false });
  await arrive('the end of the lane', 6);

  // ---- B: onto the 1.0 m crate stack from the floor.
  place([-2.3, 0, -1.7], 0);
  const pB = go(A('box_one'), 'walk');
  quote('B jump', pB);
  let w = await arrive('the top of box_one');
  log.push(`B flown: ${JSON.stringify(w.flown.map((f) => [f.kind, f.rise, f.dist]))}, at ${JSON.stringify(w.pos)} on ${w.surface}`);
  if (!w.flown.some((f) => f.kind === 'jump' && f.rise >= 0.99)) return fail('B: no jump up of 1.0 m was flown');
  if (Math.abs(w.pos[1] - 1.0) > 0.01 || w.surface !== 'box_one') return fail(`B: he is not on top of box_one (${JSON.stringify(w.pos)} ${w.surface})`);

  // ---- C: leap the 1.6 m gap, gap_1 to gap_2.
  place(A('gap_1'), Math.PI / 2);
  const pC = go(A('gap_2'), 'walk');
  quote('C leap 1.6', pC);
  const leap = (pC.moves || []).find((m) => m.via === 'leap');
  if (!leap) return fail('C: the path has no leap');
  // A still in the air over the gap.
  await S.until('C in the air', () => W().mode === 'air' && W().progress > 0.4, 6);
  D.region('catHold', { id: 'shiro', on: true });
  const pc = W().pos;
  D.setCamera({ pos: [pc[0] + 0.3, 0.14, pc[2] - 2.4], target: [pc[0], 0.95, pc[2]] });
  await S.frames(3);
  await S.shot('shiro_moves_leap');
  D.region('catHold', { id: 'shiro', on: false });
  w = await arrive('gap_2');
  log.push(`C flown: ${JSON.stringify(w.flown.map((f) => [f.kind, f.rise, f.dist]))}, at ${JSON.stringify(w.pos)} on ${w.surface}`);
  if (w.surface !== 'gap_2' || !w.flown.some((f) => f.kind === 'leap' && f.dist > 1.5)) return fail(`C: did not leap onto gap_2 (${w.surface}, ${JSON.stringify(w.flown)})`);

  // ---- D: the 2.2 m gap is refused: down and up again.
  const ref = nav.refused.find((r) => r.from === 'gap_2' && r.to === 'gap_3');
  if (!ref) return fail('D: the nav does not list gap_2 to gap_3 as refused');
  log.push(`D refused gap_2 > gap_3: ${ref.reason}`);
  const pD = go(A('gap_3'), 'walk');
  quote('D gap 2.2', pD);
  if ((pD.moves || []).some((m) => m.via === 'leap' && m.gap > 1.8)) return fail('D: the path leaps more than 1.8 m');
  w = await arrive('gap_3', 16);
  log.push(`D flown: ${JSON.stringify(w.flown.map((f) => [f.kind, f.rise, f.dist]))}, at ${JSON.stringify(w.pos)} on ${w.surface}`);
  if (w.surface !== 'gap_3') return fail(`D: he did not get to gap_3 (${w.surface})`);
  if (w.flown.some((f) => f.kind === 'leap' && f.dist > 1.8)) return fail('D: he leapt over 1.8 m');
  if (!w.flown.some((f) => f.kind === 'drop') || !w.flown.some((f) => f.kind === 'jump')) return fail('D: he did not go down and up again');

  // ---- E: the wire to the perch.
  place(A('tower'), Math.PI / 2);
  await S.frames(2);
  const pE = go(A('perch'), 'walk');
  quote('E wire', pE);
  if (pE.found) return fail('E: a cat route to the perch exists');
  if (!(pE.needs || []).some((n) => n.startsWith('wire lab_wire'))) return fail(`E: the refusal does not name the wire (${JSON.stringify(pE.needs)})`);
  const e0 = W().pos;
  await S.waitSim(1.0);
  const e1 = W().pos;
  if (Math.hypot(e1[0] - e0[0], e1[2] - e0[2]) > 0.02) return fail('E: he moved toward the wire');
  const pt = A('tower');
  D.setCamera({ pos: [pt[0] - 0.9, 1.15, pt[2] - 1.5], target: [pt[0] + 0.6, 1.2, pt[2]] });
  await S.frames(3);
  await S.shot('shiro_moves_wire');

  // ---- F: the squeeze into the cabinet.
  place([4.1, 0, -0.6], Math.PI / 2);
  const pF = go(A('pocket_in'), 'walk');
  quote('F squeeze', pF);
  if (pF.found) return fail('F: a cat route into the pocket exists');
  if (!(pF.needs || []).some((n) => n.startsWith('squeeze pocket_gap'))) return fail(`F: the refusal does not name the squeeze (${JSON.stringify(pF.needs)})`);

  // ---- G: the 6 cm ledge, box_one to the tower.
  place(A('box_one'), Math.PI / 2);
  await S.frames(2);
  const pG = go(A('tower'), 'walk');
  quote('G ledge', pG);
  if (!(pG.moves || []).some((m) => m.surface === 'beam')) return fail('G: the path does not walk the plank');
  if ((pG.moves || []).some((m) => m.via !== 'walk')) return fail('G: the path jumps instead of walking the plank');
  const cz = (beam.min[1] + beam.max[1]) / 2;
  let onBeam = 0;
  let worst = 0;
  let probes = 0;
  let pawWorst = 0;
  await S.until('the tower', () => {
    const c = W();
    if (c.surface === 'beam' || (c.pos[0] > beam.min[0] + 0.05 && c.pos[0] < beam.max[0] - 0.05)) {
      onBeam++;
      worst = Math.max(worst, Math.abs(c.pos[2] - cz));
      if (Math.abs(c.pos[1] - 1.0) > 0.01) worst = Math.max(worst, 1);
      // Every 8th frame on the plank: the planted paws' toes are on it (within its half width of the middle line).
      if (onBeam % 8 === 4) {
        const p = D.region('catProbe', { id: 'shiro' });
        probes++;
        // Planted paws over the plank (not the hind paws still on box_one as he steps on, nor the fore paws on the tower).
        for (const [k, v] of Object.entries(p.paws)) if (v.stance && v.toe[0] > beam.min[0] + 0.03 && v.toe[0] < beam.max[0] - 0.03) {
          const off = Math.abs(v.toe[2] - cz);
          if (off > 0.03) log.push(`  G probe ${probes}: ${k} toe ${JSON.stringify(v.toe)} off ${(off * 100).toFixed(1)} cm, cat ${JSON.stringify(c.pos)} ${c.mode}`);
          pawWorst = Math.max(pawWorst, off);
        }
      }
    }
    return c.done;
  }, 12);
  w = W();
  log.push(`G on the plank ${onBeam} frames, feet at most ${(worst * 100).toFixed(1)} cm off its middle line, planted toes at most ${(pawWorst * 100).toFixed(1)} cm off it (${probes} probes); at ${JSON.stringify(w.pos)} on ${w.surface}`);
  if (onBeam < 30) return fail(`G: only ${onBeam} frames on the plank`);
  if (worst > 0.01) return fail(`G: his feet left the plank's middle line by ${(worst * 100).toFixed(1)} cm`);
  if (pawWorst > 0.035) return fail(`G: a planted paw is ${(pawWorst * 100).toFixed(1)} cm off the plank's middle (half width 3 cm)`);
  if (w.surface !== 'tower') return fail(`G: he did not reach the tower (${w.surface})`);
  // A still on the plank (rebuilt half way across).
  const mid = A('beam_mid');
  D.region('catStage', { id: 'shiro', at: A('box_one'), yaw: Math.PI / 2, to: A('tower'), gait: 'walk', t: 1.6 });
  D.setCamera({ pos: [mid[0] + 0.2, 0.75, mid[2] - 1.3], target: [mid[0] + 0.1, 1.08, mid[2]] });
  await S.frames(3);
  await S.shot('shiro_moves_beam');
  D.region('catHold', { id: 'shiro', on: false });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.hud(true);
}
