// human_seated (P4-044): every human that sits or dozes, seen from the back, the side, the back three quarter and rat height
// behind him (like sento_view_changing_room). Page-side script (async function body), window.__nezumi.debug only. The shots go
// into one sheet (harness/bin/seatsheet.mjs). Checks: a smooth back (no hump), hips on the seat, feet on the floor.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = (cmd, args) => D.region(cmd, args);
const log = [];
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };
const shot = async (name, wait = 300) => { await S.waitSim(wait / 1000); await S.shot(name); };
// [name, humanPose args]
const SEATED = [
  ['bather_doze', { variant: 'bather', pose: 'doze', amount: 1 }],
  ['bather_awake', { variant: 'bather', pose: 'doze', amount: 0, look: 0 }],
  ['night_cook_sit', { variant: 'night_cook', pose: 'sit', bareHands: true }],
  ['bagman_count', { variant: 'bagman', pose: 'sit', desk: true, count: 0 }],
  ['customer_sit', { variant: 'customer', pose: 'sit' }],
  ['mori_bath_sit', { variant: 'mori_bath', pose: 'sit' }],
];
// Views in the subject's frame (he faces +z): behind, behind high, side, back three quarter, rat height behind (sento view).
const VIEWS = [
  ['back', { pos: [0, 1.25, -2.1], look: [0, 0.88, 0], fov: 36 }],
  ['back_34', { pos: [-1.4, 1.35, -1.55], look: [0, 0.88, 0], fov: 36 }],
  ['side', { pos: [2.15, 1.0, 0.15], look: [0, 0.85, 0.15], fov: 38 }],
  ['rat_back', { pos: [-1.1, 0.1, -1.25], look: [0, 0.78, 0], fov: 55 }],
];
// A dev run can shoot only some: index.html?debug=1#seated=bather_doze,bagman_count
const only = ((location.hash.match(/seated=([\w,]+)/) || [])[1] || '').split(',').filter(Boolean);
try {
  for (const [name, args] of SEATED) {
    if (only.length && !only.includes(name)) continue;
    const r = await R('humanPose', { ...args, view: 'side', steps: 150 });
    need(r && (r.pose === args.pose), `${name}: ${JSON.stringify(r)}`);
    const inf = await R('humanInfo');
    const h = inf && inf.humans && inf.humans[0];
    if (h && h.seated) {
      log.push(`${name}: ${JSON.stringify(h.seated)}`);
      for (const p of h.seated.problems || []) problems.push(`${name}: ${p}`);
    }
    for (const [view, cam] of VIEWS) {
      await R('humanView', cam);
      await shot(`seated_${name}_${view}`, 250);
    }
  }
  await R('humanLineup', { view: 'rat', pose: 'idle' });
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log };
