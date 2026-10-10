// Gait frame sequences (P2-054, P2-055). Page side: the body of an async function, run in rat_lab. Config
// window.__gaitSeq = { moves: [{ name, hero: {state, surface?, radius?, speed?, at?, variant?, climb?}, views: ['side', ...],
// frames: 6, every: <s>, steps?: 90 }] }. For each move and view, `frames` stills of the hero `every` seconds apart, each
// rebuilt from the same start (the hero's `steps` fixed steps, then `extra` seconds in sub steps), so a sequence is
// repeatable and spaced finer than a 60 Hz step. Shots `rat_seq_<name>_<view>_<n>.png`. Each still also measures the
// pose (debug.region('heroProbe')): it FAILS when a limb is more than 3 mm into the torso, a paw more than 2 mm under
// the ground or the tail more than 1 mm into it (the lab's own ground, so the ramp and the steps count; P2-054 attempt 3:
// walking down the ramp the tail sank into the slope). A climbing hero (P2-056, `climb: 'wall' | 'pole'`) also FAILS when
// its fur is more than 8 mm off the surface or 2 mm into it, or a paw or foot 3 mm into it (debug.region('climbProbe')).
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = window.__gaitSeq || {};
const log = [];
const problems = [];
try {
  const moves = cfg.moves || (cfg.name ? [cfg] : []);
  if (!moves.length) return { ok: false, reason: 'no moves in window.__gaitSeq', log };
  for (const mv of moves) {
    const views = mv.views || ['side', 'three_quarter'];
    const frames = mv.frames || 6;
    const every = mv.every || 0.02;
    for (const view of views) {
      for (let n = 0; n < frames; n++) {
        D.region('hero', { ...mv.hero, view, steps: mv.steps || 90, extra: n * every, hold: true });
        await S.frames(3);
        const p = D.region('heroProbe') || {};
        log.push(`${mv.name} ${view} ${n}: ${p.state} cycle ${p.cycle} feet ${p.feet} torso ${p.torsoDepth} paw ${p.pawMin} tail ${p.tailMin}`);
        if (p.torsoDepth > 0.003) problems.push(`${mv.name} ${view} ${n}: ${p.worst} ${(p.torsoDepth * 1000).toFixed(1)} mm into the torso`);
        if (p.pawMin < -0.002) problems.push(`${mv.name} ${view} ${n}: a paw ${(-p.pawMin * 1000).toFixed(1)} mm under the ground`);
        if (typeof p.tailMin === 'number' && p.tailMin < -0.001) problems.push(`${mv.name} ${view} ${n}: the tail ${(-p.tailMin * 1000).toFixed(1)} mm into the ground`);
        if (mv.hero.climb) {
          // P2-056: on the board or the pole the fur lies on the surface (within 8 mm) and never goes 2 mm into it.
          const c = D.region('climbProbe') || {};
          log.push(`  on the ${c.kind}: body ${c.body} paws ${c.pawFL} ${c.pawFR} feet ${c.footHL} ${c.footHR} weight ${c.climbWeight}`);
          if (!(c.climbWeight > 0.99)) problems.push(`${mv.name} ${view} ${n}: not on the ${mv.hero.climb} (weight ${c.climbWeight})`);
          if (c.body < -0.002 || c.body > 0.008) problems.push(`${mv.name} ${view} ${n}: the body is ${(c.body * 1000).toFixed(1)} mm from the ${c.kind} (want 0 to 8)`);
          for (const k of ['pawFL', 'pawFR', 'footHL', 'footHR']) if (c[k] < -0.003) problems.push(`${mv.name} ${view} ${n}: ${k} ${(-c[k] * 1000).toFixed(1)} mm into the ${c.kind}`);
        }
        if (typeof window.__shot === 'function') await window.__shot(`rat_seq_${mv.name}_${view}_${n}`);
      }
    }
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
