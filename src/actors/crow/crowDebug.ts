import type { Vec3Tuple } from '../../core/events';
import type { CrowSpawn } from '../ai/spawn';
import type { KarasuIdleKind } from './crowPose';
import type { CrowSystem } from './crows';
import { CROW, crowSwoopDebug } from './tuning';

/**
 * `region('crows', args)` (P4-006). With no `op`: a read only snapshot (every crow: mode, lock, cooldown, position, the
 * dive's spot and shadow, the last strike; Karasu's idle) plus the tuning numbers. Staging ops for scenarios and stills
 * (never whitelisted for the autopilot):
 *   spawn {spec}                      a crow (`CrowSpawn`) now
 *   remove {id}                       one crow, or every crow without `id`
 *   stage {id, mode, t, theta, from, spot, center, alt}   hold a crow in a dive `t` s in, on its circle, or roosting
 *   release {id}                      let a held crow fly on (every crow without `id`)
 *   reset {id, theta}                 back on its home circle at angle `theta` (rad), height and centre, no cooldown, flying
 *   karasu {id, idle, t, side}        hold Karasu in an idle (still, tilt, preen, hop, look) at `t` s; `idle: null` lets go
 *   talk {id, side, dist, y}          the dialogue framing camera pose for a perched NPC: {pos, target} (y: camera height)
 *   oldSwoop {on}                     P7-437 negative control: the old swoop (no line up, late vertical drop, no sky framing)
 */
export function crowDebug(a: Record<string, unknown>, sys: CrowSystem, ctx: { player(): Vec3Tuple | null }): unknown {
  const id = typeof a['id'] === 'string' ? a['id'] : undefined;
  const num = (k: string): number | undefined => (typeof a[k] === 'number' ? (a[k] as number) : undefined);
  const vec = (k: string): Vec3Tuple | undefined => {
    const v = a[k];
    return Array.isArray(v) && v.length === 3 ? [Number(v[0]), Number(v[1]), Number(v[2])] : undefined;
  };
  switch (a['op']) {
    case undefined:
      return { crows: sys.info(id), rat: ctx.player(), tuning: { lock: CROW.lock, dive: CROW.dive.time, aimFix: CROW.dive.aimFix, hitRadius: CROW.hit.radius, cooldown: CROW.cooldown, across: CROW.sight.across, cover: CROW.sight.cover, line: CROW.line } };
    case 'oldSwoop':
      crowSwoopDebug.old = a['on'] === true;
      return { ok: true, old: crowSwoopDebug.old };
    case 'spawn': {
      const spec = a['spec'] as CrowSpawn | undefined;
      if (!spec || spec.kind !== 'crow') return { ok: false, why: 'spec must be a CrowSpawn' };
      const r = sys.spawn(spec);
      return { ok: r.crow !== null, missing: r.missing };
    }
    case 'remove': {
      if (id) return { ok: sys.remove(id) };
      for (const c of [...sys.crows]) sys.remove(c.id);
      return { ok: true };
    }
    case 'stage': {
      const mode = a['mode'];
      if (mode !== 'dive' && mode !== 'circle' && mode !== 'roost') return { ok: false, why: 'mode: dive | circle | roost' };
      const from = vec('from');
      const spot = vec('spot') ?? (mode === 'dive' ? (ctx.player() ?? undefined) : undefined);
      const c = a['center'];
      const t = num('t');
      const theta = num('theta');
      const alt = num('alt');
      const ok = sys.stage(id, {
        mode,
        ...(t !== undefined ? { t } : {}),
        ...(theta !== undefined ? { theta } : {}),
        ...(from ? { from } : {}),
        ...(spot ? { spot } : {}),
        ...(Array.isArray(c) ? { center: [Number(c[0]), Number(c[1])] as [number, number] } : {}),
        ...(alt !== undefined ? { alt } : {}),
      });
      return { ok, crow: sys.info(id)[0] ?? null };
    }
    case 'reset': {
      const c = sys.get(id);
      if (!c?.brain) return { ok: false, why: 'no flying crow' };
      const h = c.brain.home;
      sys.stage(c.id, { mode: 'circle', theta: num('theta') ?? c.brain.theta, center: [h.center[0], h.center[2]], alt: h.height });
      c.brain.cooldown = 0;
      c.brain.last = null;
      c.held = false;
      return { ok: true, crow: c.info() };
    }
    case 'release': {
      for (const c of sys.crows) if (!id || c.id === id) c.held = false;
      return { ok: true };
    }
    case 'karasu': {
      const c = sys.get(id ?? 'karasu');
      if (!c?.idle) return { ok: false, why: 'no perched NPC crow' };
      const idle = a['idle'];
      const side = a['side'] === -1 ? -1 : 1;
      if (idle === null || idle === undefined) {
        c.idle.stage(null);
        c.held = false;
      } else {
        c.idle.stage(idle as KarasuIdleKind, num('t') ?? 0.5, side);
        c.held = true;
      }
      c.sync(1);
      return { ok: true, crow: c.info() };
    }
    case 'talk': {
      const c = sys.get(id ?? 'karasu');
      if (!c) return null;
      // Rat height: 0.22 m over the rat's floor (or over the perch with no rat).
      const rat = ctx.player();
      return c.talkFrame(num('side') ?? 0.7, num('dist') ?? 1.1, num('y') ?? (rat ? rat[1] + 0.22 : undefined));
    }
    default:
      return { ok: false, why: `unknown op ${String(a['op'])}` };
  }
}
