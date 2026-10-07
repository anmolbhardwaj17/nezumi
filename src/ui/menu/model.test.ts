import { describe, expect, it } from 'vitest';
import { MenuStack, snapSlider, type MenuItem, type MenuPage } from './model';

const btn = (id: string, run = (): void => undefined, disabled = false): MenuItem => ({ kind: 'button', id, label: id, run, disabled });

describe('snapSlider', () => {
  it('snaps to the grid and clamps', () => {
    const s = { min: 0, max: 1, step: 0.05 };
    expect(snapSlider(s, 0.73)).toBeCloseTo(0.75);
    expect(snapSlider(s, 4)).toBe(1);
    expect(snapSlider(s, -4)).toBe(0);
    expect(snapSlider({ min: 0.2, max: 3, step: 0.1 }, 1.04)).toBeCloseTo(1);
  });
});

describe('MenuStack navigation', () => {
  const page = (items: MenuItem[]): (() => MenuPage) => () => ({ id: 'p', title: 'P', items });

  it('starts on the first focusable row and skips headings and disabled rows, wrapping around', () => {
    const m = new MenuStack(page([{ kind: 'heading', id: 'h', label: 'H' }, btn('a'), btn('off', () => undefined, true), btn('b')]));
    expect(m.focused?.id).toBe('a');
    m.down();
    expect(m.focused?.id).toBe('b');
    m.down();
    expect(m.focused?.id).toBe('a');
    m.up();
    expect(m.focused?.id).toBe('b');
  });

  it('confirm runs a button and never a disabled one', () => {
    let ran = 0;
    const m = new MenuStack(page([btn('a', () => void ran++), btn('off', () => void ran++, true)]));
    m.confirm();
    expect(ran).toBe(1);
    expect(m.focusId('off')).toBe(false);
  });

  it('slider, toggle and choice change with left, right and confirm', () => {
    let vol = 0.5;
    let on = false;
    let q = 'medium';
    const items: MenuItem[] = [
      { kind: 'slider', id: 'vol', label: 'Vol', min: 0, max: 1, step: 0.1, get: () => vol, set: (v) => (vol = v) },
      { kind: 'toggle', id: 't', label: 'T', get: () => on, set: (v) => (on = v) },
      { kind: 'choice', id: 'q', label: 'Q', options: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }], get: () => q, set: (v) => (q = v) },
    ];
    const m = new MenuStack(page(items));
    m.right();
    expect(vol).toBeCloseTo(0.6);
    for (let i = 0; i < 10; i++) m.right();
    expect(vol).toBe(1);
    m.left();
    expect(vol).toBeCloseTo(0.9);
    m.down();
    m.confirm();
    expect(on).toBe(true);
    m.left();
    expect(on).toBe(false);
    m.down();
    m.right();
    expect(q).toBe('high');
    m.right();
    expect(q).toBe('low');
    m.confirm();
    expect(q).toBe('medium');
  });

  it('push and cancel keep focus per page and report the root', () => {
    const second = (): MenuPage => ({ id: 's', title: 'S', items: [btn('x'), btn('y')] });
    const m = new MenuStack(() => ({ id: 'r', title: 'R', items: [btn('a'), btn('go', () => m.push(second)), btn('c')] }));
    m.down();
    m.confirm();
    expect(m.page.id).toBe('s');
    m.down();
    expect(m.focused?.id).toBe('y');
    expect(m.cancel()).toBe('back');
    expect(m.page.id).toBe('r');
    expect(m.focused?.id).toBe('go');
    expect(m.cancel()).toBe('root');
    expect(m.depth).toBe(1);
  });

  it('refresh keeps the focused row by id when rows shift', () => {
    let extra = false;
    const m = new MenuStack(() => ({ id: 'r', title: 'R', items: [...(extra ? [btn('new')] : []), btn('a'), btn('b')] }));
    m.down();
    expect(m.focused?.id).toBe('b');
    extra = true;
    m.refresh();
    expect(m.focused?.id).toBe('b');
  });

  it('reset returns to the root page with focus on the first row', () => {
    const second = (): MenuPage => ({ id: 's', title: 'S', items: [btn('x')] });
    const m = new MenuStack(() => ({ id: 'r', title: 'R', items: [btn('a'), btn('go', () => m.push(second))] }));
    m.down();
    m.confirm();
    m.reset();
    expect(m.page.id).toBe('r');
    expect(m.focused?.id).toBe('a');
  });

  it('a rebind row starts capture on confirm', () => {
    let began = 0;
    const m = new MenuStack(page([{ kind: 'rebind', id: 'r', label: 'Jump', keyLabel: () => 'Space', padLabel: () => 'A', begin: () => void began++ }]));
    m.confirm();
    expect(began).toBe(1);
  });
});
