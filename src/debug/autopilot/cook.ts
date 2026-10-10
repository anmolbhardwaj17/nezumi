import type { Grade } from '../../meta/save';
import { CookBrain } from '../../systems/cooking/bot';
import type { CookingRunState } from '../../systems/cooking/recipe';

/** What the cook bot may touch: the action layer, the minigame's read only state and the frame clock. */
export interface CookDebug {
  input(action: string, value: boolean | number | null | [number, number]): void;
  /** `ui('cooking')`: the run's state, `{open: false}` when closed. */
  cooking(): unknown;
  frames(n: number): Promise<unknown>;
}

export interface CookBotResult {
  ok: boolean;
  grade: Grade | null;
  score: number | null;
  steps: Array<{ kind: string; score: number; grade: string }>;
  frames: number;
  reason?: string;
}

type Open = CookingRunState & { open: true; dt: number };

const isOpen = (s: unknown): s is Open => typeof s === 'object' && s !== null && (s as { open?: unknown }).open === true;

/**
 * The autopilot's `cook({grade})` (P2-016, VERIFY.md autopilot rules): once per render frame it reads the minigame's state
 * and presses through the action layer only (interact for presses and heat holds, move.x for stir, the ui directions for
 * the plate, confirm to close the final card). It aims for the grade; it never touches the run.
 */
export async function cookBot(d: CookDebug, grade: Grade, opts: { waitOpenFrames?: number; maxFrames?: number } = {}): Promise<CookBotResult> {
  const brain = new CookBrain(grade);
  const out: CookBotResult = { ok: false, grade: null, score: null, steps: [], frames: 0 };
  let waited = 0;
  while (!isOpen(d.cooking())) {
    if (waited++ > (opts.waitOpenFrames ?? 240)) return { ...out, reason: 'the cooking never opened' };
    await d.frames(1);
  }
  let held = false;
  let axis = 0;
  let tapped: string | null = null;
  let finished: Open | null = null;
  const maxFrames = opts.maxFrames ?? 60 * 240;
  try {
    for (;;) {
      const s = d.cooking();
      if (!isOpen(s)) {
        if (!finished) return { ...out, reason: 'the cooking closed before the dish was done' };
        return { ok: true, grade: finished.grade, score: finished.score, steps: finished.results.map((r) => ({ kind: r.kind, score: r.score, grade: r.grade })), frames: out.frames };
      }
      if (s.phase === 'done') finished = s;
      if (out.frames++ > maxFrames) return { ...out, reason: `still cooking after ${maxFrames} frames (phase ${s.phase}, step ${s.index})` };
      const i = brain.decide(s, s.dt > 0 ? s.dt : 1 / 60);
      // A one frame tap goes up again on the next frame.
      if (tapped) {
        d.input(tapped, false);
        tapped = null;
      }
      const wantHeld = i.press || i.hold;
      if (wantHeld !== held) {
        d.input('interact', wantHeld);
        held = wantHeld;
      }
      if (Math.abs(i.axis - axis) > 1e-3) {
        d.input('move', [i.axis, 0]);
        axis = i.axis;
      }
      if (i.dir) tapped = `ui_${i.dir}`;
      else if (i.close) tapped = 'ui_confirm';
      if (tapped) d.input(tapped, true);
      await d.frames(1);
    }
  } finally {
    for (const a of ['interact', 'ui_confirm', 'ui_up', 'ui_down', 'ui_left', 'ui_right']) d.input(a, false);
    d.input('move', [0, 0]);
  }
}
