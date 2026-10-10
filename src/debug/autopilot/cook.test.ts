import { describe, expect, it } from 'vitest';
import { CookingRun, dishById, type Dir } from '../../systems/cooking';
import { cookBot, type CookDebug } from './cook';

/**
 * A fake page for the cook bot: debug.input sets action values, each `frames(1)` is one render frame the way the cooking
 * overlay runs it (a button going down is a press, interact or confirm held is a hold, move.x steers, ui directions point),
 * and the final card closes on a confirm press once it may.
 */
function fakePage(dishId: string, seed: number): CookDebug & { run: CookingRun; closed: boolean; injected: string[] } {
  const run = new CookingRun(dishById(dishId)!, seed);
  const vals = new Map<string, unknown>();
  const prev = new Map<string, boolean>();
  const injected: string[] = [];
  let lastDt = 0;
  const page = {
    run,
    closed: false,
    injected,
    input(action: string, value: boolean | number | null | [number, number]) {
      injected.push(action);
      vals.set(action, value);
    },
    cooking() {
      return page.closed ? { open: false } : { open: true, ...run.describe(), dt: lastDt };
    },
    async frames(n: number) {
      for (let k = 0; k < n && !page.closed; k++) {
        const down = (a: string) => vals.get(a) === true;
        const edge = (a: string) => {
          const d = down(a);
          const e = d && !prev.get(a);
          prev.set(a, d);
          return e;
        };
        const press = edge('interact') || edge('ui_confirm');
        const dirs = (['up', 'right', 'down', 'left'] as Dir[]).filter((d) => edge(`ui_${d}`));
        const mv = vals.get('move');
        const axis = Array.isArray(mv) ? (mv[0] as number) : 0;
        if (run.phase === 'done' && press && run.canClose) {
          page.closed = true;
          return;
        }
        lastDt = 1 / 60;
        run.update(lastDt, { press, hold: down('interact') || down('ui_confirm'), axis, dirs, pick: null });
      }
    },
  };
  return page;
}

describe('cook bot (autopilot step)', () => {
  it('cooks through the action layer only and gets the grade it aims for', async () => {
    for (const [dish, grade, want] of [
      ['cheese_rind_ramen', 'A', ['A', 'S']],
      ['sake_rice_ball', 'C', ['C']],
      ['oath_feast', 'B', ['B']],
      ['menma_crunch', 'S', ['S']],
    ] as const) {
      const page = fakePage(dish, 21);
      const r = await cookBot(page, grade);
      expect(r.ok, `${dish} ${grade}: ${r.reason}`).toBe(true);
      expect(want as readonly string[]).toContain(r.grade);
      expect(page.closed).toBe(true);
      expect(new Set(page.injected)).toEqual(new Set(page.injected.filter((a) => ['interact', 'ui_confirm', 'ui_up', 'ui_down', 'ui_left', 'ui_right', 'move'].includes(a))));
    }
  });
  it('reports a cooking that never opens', async () => {
    const r = await cookBot({ input: () => undefined, cooking: () => ({ open: false }), frames: async () => undefined }, 'A', { waitOpenFrames: 5 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/never opened/);
  });
});
