// Rat anatomy (P2-051, P2-052). Page-side: the body of an async function, run in rat_lab. For every variant it reads
// debug.region('anatomy', {variant}) and FAILS on a rig outside GAME.md "Rat anatomy" (bones, 60k triangles, 3 draw calls,
// 4 influences, tail 0.9 to 1.1 BL with a tip 20% of the base or less) or, for Haru, a body outside the shape rows (back
// 0.06 to 0.075 m, belly 0.02 m or less at a walk, hips 1.4x the shoulders, ears 0.022 to 0.03 m, 8 or more whiskers a side
// 0.035 to 0.05 m, 4 fingers and a thumb, hind foot 1.6x the paw and flat); every variant must keep the pear and the
// whiskers. Then it shoots tail close-up, side, three quarter, front, top and rear stills (idle) and a running side still:
// `<prefix>_<variant>_<view>.png`, prefix `rat_anat` (window.__ratShotPrefix overrides it, e.g. for a before set;
// window.__ratShotViews picks views).
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const prefix = window.__ratShotPrefix || 'rat_anat';
const variants = window.__ratShotVariants || ['haru', 'tetsu', 'ginko', 'gonzo', 'kobu', 'dobu', 'miso'];
const log = [];
const problems = [];
const shots = [
  { name: 'tail', hero: { state: 'idle', view: 'tail', steps: 150, hold: true } },
  { name: 'side', hero: { state: 'idle', view: 'side', steps: 150, hold: true } },
  { name: 'three_quarter', hero: { state: 'idle', view: 'three_quarter', steps: 150, hold: true } },
  { name: 'front', hero: { state: 'idle', view: 'front', steps: 150, hold: true } },
  { name: 'top', hero: { state: 'idle', view: 'top', steps: 150, hold: true } },
  { name: 'rear', hero: { state: 'idle', view: 'rear', steps: 150, hold: true } },
  { name: 'run_side', hero: { state: 'run', view: 'side', steps: 104, hold: true } },
].filter((s) => !window.__ratShotViews || window.__ratShotViews.includes(s.name));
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
    need(a.tail.lengthBL >= 0.9 && a.tail.lengthBL <= 1.1, `visible tail ${a.tail.lengthBL} BL`);
    need(a.tail.tipRatio <= 0.2, `tail tip ${a.tail.tipRatio} of the base`);
    need(a.tail.verletPoints >= 12, `tail verlet points ${a.tail.verletPoints}`);
    const sh = a.shape;
    if (!sh) problems.push(`${v}: no shape measurements`);
    else {
      need(sh.hipToShoulder >= 1.4, `hips only ${sh.hipToShoulder}x the shoulders`);
      need(sh.whiskers.perSide >= 8, `${sh.whiskers.perSide} whiskers a side`);
      need(sh.footToPaw >= 1.6, `hind foot only ${sh.footToPaw}x the front paw`);
      need(sh.fingers === 4 && sh.thumb, `${sh.fingers} fingers, thumb ${sh.thumb}`);
      if (v === 'haru') {
        need(sh.backHeight >= 0.06 && sh.backHeight <= 0.075, `back height ${sh.backHeight}`);
        need(sh.belly.walkMax <= 0.02, `belly ${sh.belly.walkMax} off the ground at a walk`);
        need(sh.ear.whole >= 0.022 && sh.ear.whole <= 0.03, `ears ${sh.ear.whole} tall`);
        need(sh.whiskers.minLength >= 0.035 && sh.whiskers.maxLength <= 0.05, `whiskers ${sh.whiskers.minLength} to ${sh.whiskers.maxLength}`);
        need(Math.abs(sh.hindFootTilt) < 6 && sh.hindFootGap < 0.0015 && sh.hindFootGap > -0.001, `hind foot tilt ${sh.hindFootTilt} gap ${sh.hindFootGap}`);
      }
    }
    anatomy[v] = { bones: a.bones.length, spine: kinds.spine, tail: kinds.tail, triangles: a.triangles, drawCalls: a.drawCalls, tailBL: a.tail.lengthBL, tipRatio: a.tail.tipRatio, shape: sh };
    log.push(`${v}: ${a.bones.length} bones (spine ${kinds.spine}, tail ${kinds.tail}), ${a.triangles} tris, ${a.drawCalls} calls, tail ${a.tail.lengthBL} BL visible (${a.tail.visible} of ${a.tail.length} m) tip ${a.tail.tipRatio}`);
    if (sh) log.push(`${v} shape: back ${sh.backHeight} belly(walk) ${sh.belly.walkMax} hips ${sh.hipWidth} shoulders ${sh.shoulderWidth} (${sh.hipToShoulder}x) ears ${sh.ear.whole} eye r ${sh.eyeRadius} whiskers ${sh.whiskers.perSide}/side ${sh.whiskers.minLength}-${sh.whiskers.maxLength} paw ${sh.frontPawLength} foot ${sh.hindFootLength} (${sh.footToPaw}x) foot tilt ${sh.hindFootTilt} deg crawl ${sh.crawlHeight} height ${sh.height}`);
    for (const s of shots) {
      D.region('hero', { variant: v, ...s.hero });
      await S.frames(3);
      if (typeof window.__shot === 'function') await window.__shot(`${prefix}_${v}_${s.name}`);
    }
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log, anatomy } : { ok: true, log, anatomy };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
