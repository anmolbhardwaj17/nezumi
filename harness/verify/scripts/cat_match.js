// P4-054 cat art match stills, in shiro_lab. SHOT script: each 3D cat staged the way its delivered art shows it, for the
// side by side sheets (harness/bin/catmatch.mjs puts the art beside them). Config window.__catMatch = { looks: ['shiro',
// 'shiro_wet', 'kit_shiro', 'market'], prefix: 'cat_match' } (`shiro_wet` is Shiro in the wet coat, P6-062). Per look:
//   <prefix>_<look>_front34   standing, three quarter from his right front, a little under head height
//   <prefix>_<look>_side      standing, from his left side (Shiro's notched ear side)
//   <prefix>_<look>_face      the face close, three quarter from his right front (the portraits' angle)
//   <prefix>_<look>_sit       seated (the M23 key art pose), from low in front
//   <prefix>_<look>_trueside  P6-077 round 3: a true side view at cat height on a plain background, for the silhouette
//   P6-062:
//   <prefix>_<look>_rear      walking away, from behind and a little above (keyart_m49_shiro_leaves)
//   <prefix>_<look>_stride    the walk at mid stride (the frame with the fore and hind paws of his left side furthest
//                             apart), from his left side
//   <prefix>_<look>_ratcam    standing, from a rat's play camera: low (0.1 m), 0.6 m off his right front
// Also checks the model budget (at most 40k triangles and 3 draw calls a cat).
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = window.__catMatch || {};
const pre = cfg.prefix || 'cat_match';
const looks = cfg.looks || ['shiro', 'shiro_wet', 'kit_shiro', 'market'];
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
try {
  D.hud(false);
  // The lab's own Shiro steps out of the frame.
  D.region('catRemove', { id: 'shiro' });
  // P6-065: moved off the perch post's line (it stood behind the head in the side view).
  const P = [-1.07, 0, -0.59];
  const YAW = 2.6;
  const fwd = [Math.sin(YAW), Math.cos(YAW)];
  const left = [Math.cos(YAW), -Math.sin(YAW)];
  // Camera direction from the cat: a share of front and of his right (-left).
  const dirOf = (a) => [fwd[0] * Math.cos(a) - left[0] * Math.sin(a), fwd[1] * Math.cos(a) - left[1] * Math.sin(a)];
  // The walk lane (the cat_seq_walk lane): east along z -3.1.
  const WALK = { from: [-3.6, 0, -3.1], yaw: Math.PI / 2, to: [4.6, 0, -3.1] };
  const wf = [Math.sin(WALK.yaw), Math.cos(WALK.yaw)];
  const wl = [Math.cos(WALK.yaw), -Math.sin(WALK.yaw)];
  // P6-065: near white pixels inside the eye opening, other than the catch light. A frame as it is, then the same frame
  // with the opening drawn magenta and the catch light green (region('catEyeMask')), so the mask is what the camera sees.
  const grab = async () => {
    await D.frames(1);
    const src = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, 0, 0);
    return { w: c.width, h: c.height, px: g.getImageData(0, 0, c.width, c.height).data };
  };
  const eyeWhite = async (id, name) => {
    const a = await grab();
    D.region('catEyeMask', { id, on: true });
    await S.frames(4);
    const b = await grab();
    D.region('catEyeMask', { id, on: false });
    await S.frames(1);
    const { w, h } = a;
    const glint = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (b.px[i + 1] - b.px[i] < 70 || b.px[i + 1] - b.px[i + 2] < 70) continue;
        // The catch light and a 2 px ring round it (its soft edge).
        for (let v = Math.max(0, y - 2); v <= Math.min(h - 1, y + 2); v++) for (let u = Math.max(0, x - 2); u <= Math.min(w - 1, x + 2); u++) glint[v * w + u] = 1;
      }
    }
    let open = 0;
    let white = 0;
    for (let k = 0; k < w * h; k++) {
      const i = k * 4;
      if (glint[k] || b.px[i] - b.px[i + 1] < 70 || b.px[i + 2] - b.px[i + 1] < 70) continue;
      open++;
      const r = a.px[i] / 255;
      const gr = a.px[i + 1] / 255;
      const bl = a.px[i + 2] / 255;
      const luma = 0.2126 * r + 0.7152 * gr + 0.0722 * bl;
      const mx = Math.max(r, gr, bl);
      const sat = mx > 1e-6 ? (mx - Math.min(r, gr, bl)) / mx : 0;
      if (luma > 0.8 && sat < 0.12) white++;
    }
    const share = open ? white / open : NaN;
    log.push(`${pre} ${name}: eye opening ${open} px, near white ${white} (${(share * 100).toFixed(2)}%)`);
    return { open, white, share };
  };
  // P6-077: the eye's real shape, measured from the magenta opening the camera sees, head on. Each eye: the outer and inner
  // corners (the far ends in x, a few rows averaged), width over the height across that line, and the outer corner's rise.
  const eyeShape = async (id, name, mid) => {
    D.region('catEyeMask', { id, on: true });
    await S.frames(4);
    const f = await grab();
    D.region('catEyeMask', { id, on: false });
    await S.frames(1);
    const rows = [[], []];
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const i = (y * f.w + x) * 4;
        const mag = f.px[i] - f.px[i + 1] > 70 && f.px[i + 2] - f.px[i + 1] > 70;
        const gl = f.px[i + 1] - f.px[i] > 70 && f.px[i + 1] - f.px[i + 2] > 70;
        if (mag || gl) rows[x < mid ? 0 : 1].push([x, y]);
      }
    }
    const out = [];
    for (let side = 0; side < 2; side++) {
      const p = rows[side];
      if (p.length < 40) return null;
      const xs = p.map((q) => q[0]);
      const lo = Math.min(...xs);
      const hi = Math.max(...xs);
      const end = (x0, sign) => {
        const near = p.filter((q) => (q[0] - x0) * sign >= 0 && (q[0] - x0) * sign <= 2);
        return [x0, near.reduce((a, q) => a + q[1], 0) / near.length];
      };
      const outer = side === 0 ? end(lo, 1) : end(hi, -1);
      const inner = side === 0 ? end(hi, -1) : end(lo, 1);
      const dx = outer[0] - inner[0];
      const dy = inner[1] - outer[1];
      const w = Math.hypot(dx, dy);
      const perp = p.map((q) => ((q[0] - inner[0]) * -dy - (inner[1] - q[1]) * dx) / w);
      out.push({ aspect: w / (Math.max(...perp) - Math.min(...perp) + 1), tilt: (Math.atan2(dy, Math.abs(dx)) * 180) / Math.PI, w });
    }
    const m = (k) => (out[0][k] + out[1][k]) / 2;
    log.push(`${pre} ${name}: measured eye (pixels, head on) aspect ${m('aspect').toFixed(2)}, tilt ${m('tilt').toFixed(1)} deg, width ${m('w').toFixed(0)} px`);
    return { aspect: m('aspect'), tilt: m('tilt') };
  };
  // Targets (cat_anatomy_targets.json eye_aspect, eye_tilt) as the camera sees them.
  const EYE_RANGE = { shiro: { aspect: [1.4, 2.0], tilt: [4, 25] }, market: { aspect: [1.4, 2.0], tilt: [4, 25] }, kit_shiro: { aspect: [1.1, 1.35], tilt: [0, 15] } };
  for (const name of looks) {
    const wet = name === 'shiro_wet';
    const look = wet ? 'shiro' : name;
    const id = `cm_${name}`;
    const w = D.region('catSpawn', { id, look, at: P, yaw: YAW, ...(wet ? { wet: true } : {}) });
    if (!w) return fail(`could not spawn a ${name} cat`);
    D.region('catPlace', { id, at: P, yaw: YAW });
    D.region('catHold', { id, on: true });
    await S.frames(2);
    const pb = D.region('catProbe', { id });
    log.push(`${name}: ${JSON.stringify(pb.stats)} head ${JSON.stringify(pb.head)} eyes ${JSON.stringify(pb.eyes)}`);
    if (pb.stats.triangles > 40000 || pb.stats.drawCalls > 3) return fail(`${name} is over budget ${JSON.stringify(pb.stats)}`);
    // The cat's size against Shiro's head height (P6-077: 0.335 m on the forward neck; over 0.3 the stride camera went
    // behind the lab's south wall).
    const k = pb.head[1] / 0.335;
    const eyes = pb.eyes;
    const body = [P[0] + fwd[0] * 0.03 * k, 0.17 * k, P[2] + fwd[1] * 0.03 * k];
    if (!cfg.faceOnly) {
      const d = dirOf(0.62);
      D.setCamera({ pos: [body[0] + d[0] * 0.95 * k, 0.24 * k, body[2] + d[1] * 0.95 * k], target: body });
      await S.frames(4);
      await S.shot(`${pre}_${name}_front34`);
    }
    if (!cfg.faceOnly) {
      // P6-077: turned to face west for this one shot, so the camera looks at the bare south wall: at YAW the crate tower and the beam stood behind his head.
      const SY = -Math.PI / 2;
      D.region('catPlace', { id, at: P, yaw: SY });
      await S.frames(2);
      const sf = [Math.sin(SY), Math.cos(SY)];
      const sl = [Math.cos(SY), -Math.sin(SY)];
      const sb = [P[0] + sf[0] * 0.03 * k, 0.17 * k, P[2] + sf[1] * 0.03 * k];
      D.setCamera({ pos: [sb[0] + sl[0] * 0.95 * k, 0.2 * k, sb[2] + sl[1] * 0.95 * k], target: sb });
      await S.frames(4);
      await S.shot(`${pre}_${name}_side`);
      {
        // P6-077 round 3: the camera far off at cat height (near no perspective), a plain wall and floor behind and under him.
        const d2 = 1.0 * k;
        const py = 0.18 * k;
        const camPos = [sb[0] + sl[0] * d2, py, sb[2] + sl[1] * d2];
        D.region('catBackdrop', { id, on: true, at: [P[0] - sl[0] * 0.28, 0, P[2] - sl[1] * 0.28], toCam: sl });
        D.setCamera({ pos: camPos, target: [sb[0], py, sb[2]] });
        await S.frames(4);
        await S.shot(`${pre}_${name}_trueside`);
        D.region('catBackdrop', { id, on: false });
      }
      D.region('catPlace', { id, at: P, yaw: YAW });
      await S.frames(2);
    }
    if (!cfg.faceOnly) {
      // A rat's eye view in play: the follow camera hangs about 0.1 m over the floor; the cat looms 0.6 m off.
      const d = dirOf(0.5);
      D.setCamera({ pos: [body[0] + d[0] * 0.6 * k, 0.1, body[2] + d[1] * 0.6 * k], target: [body[0], 0.2 * k, body[2]] });
      await S.frames(4);
      await S.shot(`${pre}_${name}_ratcam`);
    }
    {
      const d = dirOf(0.5);
      const tgt = [eyes[0], eyes[1] - 0.012 * k, eyes[2]];
      D.setCamera({ pos: [tgt[0] + d[0] * 0.3 * k, tgt[1] + 0.004 * k, tgt[2] + d[1] * 0.3 * k], target: tgt });
      await S.frames(4);
      await S.shot(`${pre}_${name}_face`);
      if (!wet) {
        const e = await eyeWhite(id, name);
        if (!(e.open > 150)) return fail(`${name}: the eye mask found only ${e.open} px of opening`);
        if (e.share > 0.02) return fail(`${name}: ${(e.share * 100).toFixed(1)}% of the eye opening is near white (limit 2%)`);
        // Head on, level with the eyes.
        D.setCamera({ pos: [eyes[0] + fwd[0] * 0.26 * k, eyes[1], eyes[2] + fwd[1] * 0.26 * k], target: [eyes[0], eyes[1], eyes[2]] });
        await S.frames(4);
        await S.shot(`${pre}_${name}_facefront`);
        const src = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
        const sh = await eyeShape(id, name, src.width / 2);
        if (!sh) return fail(`${name}: no eye opening in the head on view`);
        const rg = EYE_RANGE[name];
        if (rg && !cfg.faceOnly) {
          if (sh.aspect < rg.aspect[0] || sh.aspect > rg.aspect[1]) return fail(`${name}: measured eye aspect ${sh.aspect.toFixed(2)} out of ${rg.aspect}`);
          if (sh.tilt < rg.tilt[0] || sh.tilt > rg.tilt[1]) return fail(`${name}: measured eye tilt ${sh.tilt.toFixed(1)} out of ${rg.tilt}`);
        }
      }
    }
    if (!cfg.faceOnly) {
      const h = D.region('catHeld', { id, at: P, yaw: YAW, hold: 'sit', t: 1.2 });
      if (!h) return fail(`${name} would not sit`);
      await S.frames(2);
      const ps = D.region('catProbe', { id });
      const c = [P[0] + fwd[0] * 0.02 * k, ps.head[1] * 0.6, P[2] + fwd[1] * 0.02 * k];
      const d = dirOf(0.45);
      D.setCamera({ pos: [c[0] + d[0] * 1.0 * k, 0.1 * k, c[2] + d[1] * 1.0 * k], target: c });
      await S.frames(4);
      await S.shot(`${pre}_${name}_sit`);
    }
    if (!cfg.faceOnly) {
      // The walk: the mid stride frame (his left fore and hind paws furthest apart along the walk) between 1.4 and 1.9 s.
      let best = { t: 1.6, spread: -1 };
      for (let t = 1.4; t <= 1.9 + 1e-6; t += 0.04) {
        D.region('catStage', { id, at: WALK.from, yaw: WALK.yaw, to: WALK.to, gait: 'walk', t });
        const q = D.region('catProbe', { id });
        const a = q.paws.LF.toe;
        const b = q.paws.LH.toe;
        const spread = (a[0] - b[0]) * wf[0] + (a[2] - b[2]) * wf[1];
        if (spread > best.spread) best = { t, spread };
      }
      const st = D.region('catStage', { id, at: WALK.from, yaw: WALK.yaw, to: WALK.to, gait: 'walk', t: best.t });
      if (!st || st.mode !== 'move') return fail(`${name} would not walk on the lane (${st && st.mode})`);
      const c = [st.pos[0], 0.15 * k, st.pos[2]];
      D.setCamera({ pos: [c[0] + wl[0] * 0.95 * k, 0.2 * k, c[2] + wl[1] * 0.95 * k], target: c });
      await S.frames(4);
      await S.shot(`${pre}_${name}_stride`);
      log.push(`${name}: mid stride at ${best.t.toFixed(2)} s, left paws ${best.spread.toFixed(3)} m apart`);
      // Walking away: the same walk a moment on, from behind and a little above.
      const away = D.region('catStage', { id, at: WALK.from, yaw: WALK.yaw, to: WALK.to, gait: 'walk', t: best.t + 0.3 });
      const ca = [away.pos[0] + wf[0] * 0.08 * k, 0.15 * k, away.pos[2] + wf[1] * 0.08 * k];
      D.setCamera({ pos: [away.pos[0] - wf[0] * 0.75 * k, 0.24 * k, away.pos[2] - wf[1] * 0.75 * k], target: ca });
      await S.frames(4);
      await S.shot(`${pre}_${name}_rear`);
    }
    D.region('catRemove', { id });
  }
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.hud(true);
}
