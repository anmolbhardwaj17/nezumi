import type { Vec3Tuple } from '../core/events';
import type { CatSystem } from '../actors/cat/cat';
import type { CatGaitWant } from '../actors/cat/catMover';
import type { CatWalker } from '../actors/cat/catWalker';

/**
 * P4-035: a moving cat staged by a cutscene (`do: 'stage'` with `{cat: {...}}`, handled by the region runtime for any region
 * with a cat system): Shiro in CH3_end. The mission's own walker is taken over (M30's white cat, held after the trap); with
 * none (a debug play of the cutscene) one is spawned and taken out again at the cutscene's end. Every field is optional:
 *  - `id` (default `shiro`), `look` (default `shiro`, for a spawned one; P7-358: `market`, the hired market cat's look, M38_intro);
 *  - `at`: an anchor name or a world point, placed there standing (`yaw` rad, default the anchor's), held still;
 *  - `face`: turn on the spot toward an anchor, a world point or `haru` (the player rat);
 *  - `crouch`: the hunting crouch where he stands (true), `tell` 0..1;
 *  - `go`: an anchor or a world point, walked to on the cat nav at `gait` (default walk), `pace` times his speeds; on an
 *    instant apply (a skip) he is put there;
 *  - `pin`: a fore paw (`leg`, default `RF`) held down on `haru` (the player's feet plus `pinHeight` m, default 0.065), an
 *    anchor or a world point; null lifts it;
 *  - `head`: the head's look relative to the body (rad, `{yaw, pitch}`, pitch + down), null back to his own;
 *  - `hidden`: drawn or not (he walked out of the shot for good).
 * `null` (the cutscene's end) lifts the pin and hands the head back; a spawned cat is taken out.
 */
export interface CutsceneCatHost {
  cats(): CatSystem | null;
  anchor(name: string): { pos: Vec3Tuple; yaw: number } | null;
  playerFeet(): Vec3Tuple | null;
  /** Patches a new walker's materials for the see-through dither (the region's own cats have it). */
  patch?(w: CatWalker): void;
}

export interface CutsceneCatArgs {
  id?: string;
  look?: 'shiro' | 'kit_shiro' | 'market';
  at?: string | Vec3Tuple;
  yaw?: number;
  face?: string | Vec3Tuple;
  crouch?: boolean;
  tell?: number;
  go?: string | Vec3Tuple;
  gait?: CatGaitWant;
  pace?: number;
  pin?: string | Vec3Tuple | null;
  leg?: 'LF' | 'RF';
  pinHeight?: number;
  head?: { yaw: number; pitch: number } | null;
  hidden?: boolean;
}

const isV3 = (v: unknown): v is Vec3Tuple => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** The cats a cutscene staged (ids it spawned itself, taken out at the end). */
export class CutsceneCats {
  private readonly spawned = new Set<string>();
  private readonly touched = new Set<string>();

  constructor(private readonly host: CutsceneCatHost) {}

  private point(p: string | Vec3Tuple | undefined): Vec3Tuple | null {
    if (p === undefined) return null;
    if (isV3(p)) return [p[0], p[1], p[2]];
    if (p === 'haru') return this.host.playerFeet();
    return this.host.anchor(p)?.pos ?? null;
  }

  /** One stage call: `{cat: {...}}` (else nothing). Returns true when it staged a cat. */
  stage(raw: unknown, o: { instant?: boolean } = {}): boolean {
    const cats = this.host.cats();
    if (!cats || !raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const a = raw as CutsceneCatArgs;
    const id = typeof a.id === 'string' ? a.id : 'shiro';
    let w = cats.walker(id);
    if (!w) {
      const at = this.point(a.at) ?? this.point(a.go);
      if (!at) return false;
      const yaw = a.yaw ?? (typeof a.at === 'string' ? (this.host.anchor(a.at)?.yaw ?? 0) : 0);
      w = cats.spawnWalker({ id, look: a.look ?? 'shiro', at, yaw }) ?? undefined;
      if (!w) return false;
      this.host.patch?.(w);
      this.spawned.add(id);
    }
    this.touched.add(id);
    // Off any hunt: a staged cat is the cutscene's.
    if (cats.hunter(id)) cats.stopHunt(id);
    w.frozen = false;
    const face = a.face !== undefined ? this.point(a.face) : null;
    const at = a.at !== undefined ? this.point(a.at) : null;
    if (at) {
      // Placed at a cut: facing at once (the anchor's yaw, `yaw`, or toward `face`).
      const yaw = face ? Math.atan2(face[0] - at[0], face[2] - at[2]) : (a.yaw ?? (typeof a.at === 'string' ? (this.host.anchor(a.at)?.yaw ?? w.yaw) : w.yaw));
      w.place(at, yaw);
      w.halt(null);
    } else if (face) w.halt(Math.atan2(face[0] - w.pos[0], face[2] - w.pos[2]));
    else if (a.yaw !== undefined) w.halt(a.yaw);
    if (a.crouch === true) w.crouch(null, a.tell ?? 0);
    else if (a.crouch === false) w.halt(null);
    if (typeof a.pace === 'number' && a.pace > 0) w.mover.pace = a.pace;
    if (a.go !== undefined) {
      const to = this.point(a.go);
      if (to) {
        if (o.instant) {
          w.place(to, typeof a.go === 'string' ? (this.host.anchor(a.go)?.yaw ?? w.yaw) : w.yaw);
          w.halt(null);
        } else w.go(to, a.gait ?? 'walk');
      }
    }
    if (a.pin !== undefined) {
      if (a.pin === null) w.pin = null;
      else {
        const p = this.point(a.pin);
        if (p) w.pin = { leg: a.leg ?? 'RF', at: [p[0], p[1] + (a.pin === 'haru' ? (a.pinHeight ?? 0.065) : (a.pinHeight ?? 0)), p[2]] };
      }
    }
    if (a.head !== undefined) w.look = a.head;
    if (typeof a.hidden === 'boolean') w.object.visible = !a.hidden;
    return true;
  }

  /** The cutscene's end: pins lifted, heads handed back; cats it spawned are taken out. */
  reset(): void {
    const cats = this.host.cats();
    for (const id of this.touched) {
      const w = cats?.walker(id);
      if (!w) continue;
      w.pin = null;
      w.look = null;
    }
    for (const id of this.spawned) cats?.removeWalker(id);
    this.touched.clear();
    this.spawned.clear();
  }
}
