// Rat anatomy (P2-051). Page-side: the body of an async function, run in rat_lab. For every variant it reads
// debug.region('anatomy', {variant}) and FAILS on a rig outside GAME.md "Rat anatomy" (bones, 60k triangles, 3 draw calls,
// 4 influences, tail 0.9 to 1.1 BL with a tip 20% of the base or less), then shoots a tail close-up (idle), side and three
// quarter stills (idle) and a running side still: `<prefix>_<variant>_<view>.png`, prefix `rat_anat` (window.__ratShotPrefix
// overrides it, e.g. for a before set).
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prefix = window.__ratShotPrefix || 'rat_anat';
const variants = window.__ratShotVariants || ['haru', 'tetsu', 'ginko', 'gonzo', 'kobu', 'dobu'];
const log = [];
const problems = [];
const shots = [
  { name: 'tail', hero: { state: 'idle', view: 'tail', steps: 150, hold: true } },
  { name: 'side', hero: { state: 'idle', view: 'side', steps: 150, hold: true } },
  { name: 'three_quarter', hero: { state: 'idle', view: 'three_quarter', steps: 150, hold: true } },
  { name: 'run_side', hero: { state: 'run', view: 'side', steps: 104, hold: true } },
];
const anatomy = {};
try {
  for (const v of variants) {
    const a = D.region('anatomy', { variant: v });
    if (!a || !Array.isArray(a.bones)) {
      problems.push(`${v}: no anatomy report`);
      continue;
    }
    const kinds = a.counts || {};
    const names = a.bones.map((b) => b.name);
    const need = (ok, what) => {
      if (!ok) problems.push(`${v}: ${what}`);
    };
    need(names.includes('skull') && names.includes('jaw') && names.includes('hips'), 'skull, jaw or hips missing');
    need((kinds.neck ?? 0) >= 2, `neck bones ${kinds.neck}`);
    need((kinds.spine ?? 0) >= (v === 'haru' ? 6 : 5), `spine bones ${kinds.spine}`);
    need((kinds.shoulder ?? 0) === 2, `shoulders ${kinds.shoulder}`);
    need((kinds.frontLeg ?? 0) === 6, `front leg bones ${kinds.frontLeg}`);
    need((kinds.hindLeg ?? 0) === 8, `hind leg bones ${kinds.hindLeg}`);
    need((kinds.tail ?? 0) >= (v === 'haru' ? 12 : 10), `tail bones ${kinds.tail}`);
    need(a.bones.length <= 64, `${a.bones.length} bones`);
    need(a.triangles <= 60000, `${a.triangles} triangles`);
    need(a.drawCalls <= 3, `${a.drawCalls} draw calls`);
    need(a.maxInfluences <= 4, `${a.maxInfluences} influences`);
    need(a.tail.lengthBL >= 0.9 && a.tail.lengthBL <= 1.1, `tail ${a.tail.lengthBL} BL`);
    need(a.tail.tipRatio <= 0.2, `tail tip ${a.tail.tipRatio} of the base`);
    need(a.tail.verletPoints >= 12, `tail verlet points ${a.tail.verletPoints}`);
    anatomy[v] = { bones: a.bones.length, spine: kinds.spine, tail: kinds.tail, triangles: a.triangles, drawCalls: a.drawCalls, tailBL: a.tail.lengthBL, tipRatio: a.tail.tipRatio };
    log.push(`${v}: ${a.bones.length} bones (spine ${kinds.spine}, tail ${kinds.tail}), ${a.triangles} tris, ${a.drawCalls} calls, tail ${a.tail.lengthBL} BL tip ${a.tail.tipRatio}`);
    for (const s of shots) {
      D.region('hero', { variant: v, ...s.hero });
      await sleep(250);
      if (typeof window.__shot === 'function') await window.__shot(`${prefix}_${v}_${s.name}`);
    }
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log, anatomy } : { ok: true, log, anatomy };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
