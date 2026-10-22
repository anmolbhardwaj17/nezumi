import { describe, expect, it } from 'vitest';
import { nextMode, noSense, PLAYER_MODES, type ModeSense, type PlayerMode } from './playerMode';

const sense = (p: Partial<ModeSense> = {}): ModeSense => ({ ...noSense(), ...p });
const step = (m: PlayerMode, p: Partial<ModeSense>): string => {
  const r = nextMode(m, sense(p));
  return `${r.mode}:${r.reason}`;
};

describe('player mode: ground', () => {
  it('stays on the ground when nothing happens', () => {
    expect(step('ground', { grounded: true })).toBe('ground:stay');
  });
  it('jumps only while grounded', () => {
    expect(step('ground', { grounded: true, jumpPressed: true })).toBe('air:jump');
    expect(step('ground', { grounded: false, jumpPressed: true })).toBe('air:fall');
  });
  it('walking off an edge becomes air', () => {
    expect(step('ground', { grounded: false })).toBe('air:fall');
  });
  it('gnaws when held next to a target, but not with a full mouth', () => {
    expect(step('ground', { grounded: true, gnawHeld: true, gnawTarget: true })).toBe('gnaw:gnaw_start');
    expect(step('ground', { grounded: true, gnawHeld: true, gnawTarget: true, carrying: true })).toBe('ground:stay');
    expect(step('ground', { grounded: true, gnawHeld: true, gnawTarget: false })).toBe('ground:stay');
  });
  it('squeezes into a gap mouth, which beats climbing and jumping', () => {
    expect(step('ground', { grounded: true, squeezeEntry: true, climbEntry: true, jumpPressed: true })).toBe('squeeze:squeeze_in');
  });
  it('a refused squeeze (entry false, for example bulky carry) does nothing', () => {
    expect(step('ground', { grounded: true, squeezeEntry: false })).toBe('ground:stay');
  });
  it('attaches to a climbable', () => {
    expect(step('ground', { grounded: true, climbEntry: true })).toBe('climb:climb_start');
  });
  it('gnaw beats squeeze and climb', () => {
    expect(step('ground', { grounded: true, gnawHeld: true, gnawTarget: true, squeezeEntry: true, climbEntry: true })).toBe('gnaw:gnaw_start');
  });
});

describe('player mode: hide', () => {
  it('tucks in when a spot was chosen on the ground, which beats squeezing and climbing', () => {
    expect(step('ground', { grounded: true, hideEntry: true })).toBe('hide:hide_in');
    expect(step('ground', { grounded: true, hideEntry: true, squeezeEntry: true, climbEntry: true })).toBe('hide:hide_in');
    expect(step('ground', { grounded: false, hideEntry: true })).toBe('air:fall');
  });
  it('stays hidden until the player moves or acts', () => {
    expect(step('hide', { grounded: true })).toBe('hide:stay');
    expect(step('hide', { grounded: true, jumpPressed: true })).toBe('hide:stay');
    expect(step('hide', { grounded: true, hideLeave: true })).toBe('ground:hide_out');
  });
  it('falls out of hiding when the floor goes', () => {
    expect(step('hide', { grounded: false })).toBe('air:fall');
  });
});

describe('player mode: air, ledge and mantle', () => {
  it('lands', () => {
    expect(step('air', { grounded: true })).toBe('ground:land');
    expect(step('air', {})).toBe('air:stay');
  });
  it('grabs a ledge in reach, which beats landing', () => {
    expect(step('air', { ledge: true })).toBe('hang:grab_ledge');
    expect(step('air', { ledge: true, grounded: true })).toBe('hang:grab_ledge');
  });
  it('a climbable in reach wins over a ledge', () => {
    expect(step('air', { ledge: true, climbEntry: true })).toBe('climb:climb_start');
  });
  it('hang: pull up becomes mantle, drop becomes air, otherwise hold', () => {
    expect(step('hang', { hangPull: true })).toBe('mantle:pull_up');
    expect(step('hang', { hangDrop: true })).toBe('air:let_go');
    expect(step('hang', {})).toBe('hang:stay');
    expect(step('hang', { hangPull: true, hangDrop: true })).toBe('mantle:pull_up');
    // P2-109: a jump with the stick held away from the wall kicks back off it, before a pull up or a drop.
    expect(step('hang', { hangKick: true })).toBe('air:hang_jump');
    expect(step('hang', { hangKick: true, hangPull: true, hangDrop: true })).toBe('air:hang_jump');
  });
  it('mantle finishes on the ground', () => {
    expect(step('mantle', {})).toBe('mantle:stay');
    expect(step('mantle', { mantleDone: true })).toBe('ground:mantle_done');
  });
});

describe('player mode: climb', () => {
  it('stays on the wall', () => {
    expect(step('climb', { climbEntry: true })).toBe('climb:stay');
  });
  it('jumping lets go', () => {
    expect(step('climb', { jumpPressed: true })).toBe('air:climb_jump');
  });
  it('top becomes a mantle, bottom becomes ground', () => {
    expect(step('climb', { climbTop: true })).toBe('mantle:climb_top');
    expect(step('climb', { climbBottom: true })).toBe('ground:climb_bottom');
  });
});

describe('player mode: squeeze and gnaw', () => {
  it('squeeze continues until done, ignoring jump and gnaw', () => {
    expect(step('squeeze', { jumpPressed: true, gnawHeld: true })).toBe('squeeze:stay');
    expect(step('squeeze', { squeezeDone: true })).toBe('ground:squeeze_out');
  });
  it('gnaw continues while held on a target, ends on release or loss of target', () => {
    expect(step('gnaw', { grounded: true, gnawHeld: true, gnawTarget: true })).toBe('gnaw:stay');
    expect(step('gnaw', { grounded: true, gnawHeld: false, gnawTarget: true })).toBe('ground:gnaw_end');
    expect(step('gnaw', { grounded: true, gnawHeld: true, gnawTarget: false })).toBe('ground:gnaw_end');
  });
});

describe('player mode: totality', () => {
  it('every mode returns a valid mode for random senses and never throws', () => {
    let seed = 12345;
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const keys = Object.keys(noSense()) as Array<keyof ModeSense>;
    for (let n = 0; n < 2000; n++) {
      const s = noSense();
      for (const k of keys) s[k] = rnd() < 0.4;
      for (const m of PLAYER_MODES) expect(PLAYER_MODES).toContain(nextMode(m, s).mode);
    }
  });

  it('a scripted course walk visits the modes in order', () => {
    const seq: Array<[Partial<ModeSense>, string]> = [
      [{ grounded: true }, 'ground'],
      [{ grounded: true, jumpPressed: true }, 'air'],
      [{ ledge: true }, 'hang'],
      [{ hangPull: true }, 'mantle'],
      [{ mantleDone: true }, 'ground'],
      [{ grounded: true, climbEntry: true }, 'climb'],
      [{ climbTop: true }, 'mantle'],
      [{ mantleDone: true }, 'ground'],
      [{ grounded: true, gnawHeld: true, gnawTarget: true }, 'gnaw'],
      [{ grounded: true }, 'ground'],
      [{ grounded: true, squeezeEntry: true }, 'squeeze'],
      [{ squeezeDone: true }, 'ground'],
    ];
    let m: PlayerMode = 'ground';
    for (const [p, expected] of seq) {
      m = nextMode(m, sense(p)).mode;
      expect(m).toBe(expected);
    }
  });
});

describe('player mode: swing (P2-063)', () => {
  it('a cord touched in the air is grabbed (after a climbable, before a ledge or a landing), never from the ground', () => {
    expect(step('air', { swingEntry: true })).toBe('swing:swing_grab');
    expect(step('air', { swingEntry: true, ledge: true, grounded: true })).toBe('swing:swing_grab');
    expect(step('air', { swingEntry: true, climbEntry: true })).toBe('climb:climb_start');
    expect(step('ground', { grounded: true, swingEntry: true })).toBe('ground:stay');
  });
  it('swinging: a jump lets go with the swing, sneak at the bottom drops, else it holds on', () => {
    expect(step('swing', {})).toBe('swing:stay');
    expect(step('swing', { grounded: true })).toBe('swing:stay');
    expect(step('swing', { jumpPressed: true })).toBe('air:swing_jump');
    expect(step('swing', { swingDrop: true })).toBe('air:swing_drop');
    expect(step('swing', { jumpPressed: true, swingDrop: true })).toBe('air:swing_jump');
  });
});

describe('player mode: Thread-Line (P3-017)', () => {
  it('the line reaching a hook takes the rat onto it from the ground, the air or a balance line, before anything else', () => {
    expect(step('ground', { grounded: true, hookGrab: true })).toBe('swing:hook_grab');
    expect(step('ground', { grounded: true, hookGrab: true, jumpPressed: true, gnawHeld: true, gnawTarget: true })).toBe('swing:hook_grab');
    expect(step('air', { hookGrab: true, ledge: true, grounded: true })).toBe('swing:hook_grab');
    expect(step('balance', { hookGrab: true, jumpPressed: true })).toBe('swing:hook_grab');
    expect(step('hang', { hookGrab: true })).toBe('hang:stay');
  });
  it('on a hook the gadget lets go (after a jump and the drop at the bottom)', () => {
    expect(step('swing', { gadgetRelease: true })).toBe('air:hook_release');
    expect(step('swing', { gadgetRelease: true, jumpPressed: true })).toBe('air:swing_jump');
  });
  it('a zip line: caught from the ground, the air or a balance line; jump, the gadget or its end drops off', () => {
    expect(step('ground', { grounded: true, zipGrab: true })).toBe('zip:zip_grab');
    expect(step('air', { zipGrab: true })).toBe('zip:zip_grab');
    expect(step('balance', { zipGrab: true })).toBe('zip:zip_grab');
    expect(step('zip', {})).toBe('zip:stay');
    expect(step('zip', { grounded: true })).toBe('zip:stay');
    expect(step('zip', { jumpPressed: true, gadgetRelease: true, zipEnd: true })).toBe('air:zip_jump');
    expect(step('zip', { gadgetRelease: true, zipEnd: true })).toBe('air:zip_drop');
    expect(step('zip', { zipEnd: true })).toBe('air:zip_end');
  });
  it('P2-064 a slide: caught from the ground or the air; a jump leaves it, its end runs out or drops off', () => {
    expect(step('ground', { grounded: true, slideEntry: true, jumpPressed: true })).toBe('slide:slide_on');
    expect(step('air', { grounded: true, slideEntry: true })).toBe('slide:slide_on');
    expect(step('slide', {})).toBe('slide:stay');
    expect(step('slide', { jumpPressed: true, slideEnd: true })).toBe('air:jump');
    expect(step('slide', { slideEnd: true })).toBe('ground:slide_end');
    expect(step('slide', { slideOff: true })).toBe('air:slide_off');
  });
  it('P2-064 a spring launcher: a landing on its pad or a jump on it throws the rat (air to air too)', () => {
    expect(step('air', { grounded: true, launch: true })).toBe('air:launch');
    expect(step('ground', { grounded: true, launch: true, jumpPressed: true })).toBe('air:launch');
    expect(step('ground', { grounded: false, launch: true })).toBe('air:fall');
    expect(step('air', { grounded: false, launch: true })).toBe('air:stay');
  });
  it('P4-012 swimming: deep water floats a walking or falling rat; no jumps; climbs out, grabs a climbable or stands up', () => {
    expect(step('ground', { grounded: true, swimEntry: true, jumpPressed: true })).toBe('swim:swim_in');
    expect(step('ground', { grounded: false, swimEntry: true })).toBe('swim:swim_in');
    expect(step('air', { swimEntry: true })).toBe('swim:swim_in');
    expect(step('swim', { jumpPressed: true, grounded: true })).toBe('swim:stay');
    expect(step('swim', { swimOut: true, swimFloor: true })).toBe('mantle:swim_out');
    expect(step('swim', { climbEntry: true, swimOut: true })).toBe('climb:climb_start');
    expect(step('swim', { swimFloor: true })).toBe('ground:swim_stand');
  });
});
