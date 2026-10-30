import { describe, expect, it } from 'vitest';
import { budgetRule, budgetVerdict } from './budget';

describe('autopilot budget (P5-044)', () => {
  const rule = { budgetMs: 1000, stallMs: 500, slowCap: 3 };
  const mark = (at: number) => ({ n: 4, label: 'step 4 goto', at });

  it('goes on within the budget, mark or not', () => {
    expect(budgetVerdict(rule, 900, 900, null)).toEqual({ go: true, over: false });
  });
  it('past the budget goes on only with a fresh mark', () => {
    expect(budgetVerdict(rule, 1500, 1500, mark(1200))).toEqual({ go: true, over: true });
    const v = budgetVerdict(rule, 1500, 1500, mark(900));
    expect(v.go).toBe(false);
    expect(!v.go && v.why).toMatch(/^stalled: no progress for 1 s past the 1000 ms budget, last mark 4 step 4 goto/);
    const none = budgetVerdict(rule, 1001, 1001, null);
    expect(!none.go && none.why).toMatch(/no progress marks/);
  });
  it('never past the cap', () => {
    const v = budgetVerdict(rule, 3000, 3000, mark(2990));
    expect(!v.go && v.why).toMatch(/still progressing at the 3000 ms cap/);
  });
  it('a run with no timeout has no budget; the defaults fill the rest', () => {
    expect(budgetRule({})).toBeNull();
    expect(budgetRule({ timeoutMs: 300000 })).toEqual({ budgetMs: 300000, stallMs: 150000, slowCap: 3 });
  });
});
