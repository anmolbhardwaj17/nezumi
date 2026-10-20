import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../events';
import { GamepadDevice, type PadLike } from './gamepad';
import { HIT_RUMBLE, HURT_RUMBLE, landingRumble, playRumble, RumbleSystem, scaleRumble, stompRumble, type RumblePad } from './rumble';

/** A stubbed actuator that records every effect it is asked to play. */
const stubPad = (): RumblePad & { calls: Array<{ type: string; params: Record<string, number> }> } => {
  const calls: Array<{ type: string; params: Record<string, number> }> = [];
  return { calls, vibrationActuator: { effects: ['dual-rumble'], playEffect: (type, params) => (calls.push({ type, params }), Promise.resolve('complete')) } };
};

function rig(opts: { enabled: boolean; padActive?: boolean; strength?: number }) {
  const bus = new EventBus<GameEvents>();
  const pad = stubPad();
  let landing: { height: number; kind: string } | null = null;
  let t = 0;
  const feet: Vec3Tuple = [0, 0, 0];
  const sys = new RumbleSystem(bus, {
    pad: () => pad,
    padActive: () => opts.padActive ?? true,
    enabled: () => opts.enabled,
    strength: () => opts.strength ?? 1,
    playerFeet: () => feet,
    landing: () => landing,
    now: () => (t += 1000),
  });
  const play = (): void => {
    landing = { height: 1.2, kind: 'roll' };
    bus.emit('player:mode', { from: 'air', to: 'ground', reason: 'land_roll' });
    bus.emit('ai:attack', { id: 'cook', phase: 'contact', spot: [0.5, 0, 0.3], hit: false });
    bus.emit('ai:state', { id: 'cook', from: 'investigate', to: 'alert', reason: 'spotted' });
    bus.emit('ai:attack', { id: 'cook', phase: 'contact', spot: [0, 0, 0], hit: true });
  };
  return { bus, pad, sys, play, setLanding: (l: typeof landing) => (landing = l) };
}

describe('rumble (P2-075)', () => {
  it('fires on a stomp, a landing, detection and a hit with the toggle on', () => {
    const r = rig({ enabled: true });
    r.play();
    expect(r.sys.log.map((l) => l.cause)).toEqual(['landing', 'stomp', 'detection', 'hit']);
    expect(r.pad.calls).toHaveLength(4);
    for (const c of r.pad.calls) {
      expect(c.type).toBe('dual-rumble');
      expect(c.params['duration']).toBeGreaterThan(0);
      expect(c.params['strongMagnitude']).toBeGreaterThan(0);
    }
    expect(r.pad.calls[3]?.params['strongMagnitude']).toBe(HIT_RUMBLE.strong);
  });
  it('P3-006: a lost health pip is a short hurt thump; the last pip is the knock out buzz only', () => {
    const r = rig({ enabled: true });
    r.bus.emit('player:hurt', { n: 1, source: 'bite:x', pips: 2, max: 3, pos: [0, 0, 0], knockout: false });
    r.bus.emit('player:hurt', { n: 1, source: 'bite:x', pips: 0, max: 3, pos: [0, 0, 0], knockout: true });
    r.bus.emit('player:knockout', { height: 0, cause: 'health', pos: [0, 0, 0] });
    expect(r.sys.log.map((l) => l.cause)).toEqual(['hurt', 'hit']);
    expect(r.pad.calls[0]?.params['strongMagnitude']).toBe(HURT_RUMBLE.strong);
  });
  it('does not fire with the toggle off, or while the keyboard is in use', () => {
    const off = rig({ enabled: false });
    off.play();
    expect(off.pad.calls).toHaveLength(0);
    expect(off.sys.skipped).toBe(4);
    const kb = rig({ enabled: true, padActive: false });
    kb.play();
    expect(kb.pad.calls).toHaveLength(0);
  });
  it('strength scales every effect; zero plays nothing', () => {
    const half = rig({ enabled: true, strength: 0.5 });
    half.play();
    expect(half.pad.calls[3]?.params['strongMagnitude']).toBe(0.5);
    const none = rig({ enabled: true, strength: 0 });
    none.play();
    expect(none.pad.calls).toHaveLength(0);
  });
  it('landing grows with the fall; steps and short hops do nothing; a far stomp is not felt', () => {
    expect(landingRumble(0.1)).toBeNull();
    const a = landingRumble(0.5);
    const b = landingRumble(2.0);
    expect(a && b && b.strong > a.strong && b.ms > a.ms).toBe(true);
    expect(landingRumble(3, 'hard')?.strong).toBeGreaterThan(b?.strong ?? 1);
    expect(landingRumble(7, 'knockout')).toEqual({ strong: 1, weak: 1, ms: 450 });
    expect(stompRumble(3)).toBeNull();
    expect((stompRumble(0.2)?.strong ?? 0) > (stompRumble(1.5)?.strong ?? 1)).toBe(true);
    const r = rig({ enabled: true });
    r.setLanding({ height: 0.1, kind: 'normal' });
    r.bus.emit('player:mode', { from: 'air', to: 'ground', reason: 'land' });
    expect(r.pad.calls).toHaveLength(0);
  });
  it('a contact hit then the caught event is one buzz; the Firefox pulse API works too; no actuator is safe', () => {
    const r = rig({ enabled: true });
    r.bus.emit('ai:attack', { id: 'c', phase: 'contact', hit: true });
    expect(r.pad.calls).toHaveLength(1);
    const pulses: number[][] = [];
    expect(playRumble({ hapticActuators: [{ pulse: (v, ms) => pulses.push([v, ms]) }] }, { strong: 0.4, weak: 0.6, ms: 100 })).toBe(true);
    expect(pulses).toEqual([[0.6, 100]]);
    expect(playRumble({}, HIT_RUMBLE)).toBe(false);
    expect(playRumble(null, HIT_RUMBLE)).toBe(false);
    expect(playRumble({ vibrationActuator: { playEffect: () => Promise.reject(new Error('busy')) } }, HIT_RUMBLE)).toBe(true);
    expect(scaleRumble(HIT_RUMBLE, 0.25)).toEqual({ strong: 0.25, weak: 0.2, ms: HIT_RUMBLE.ms });
  });
});

describe('GamepadDevice: several pads, the active one is the last pressed', () => {
  const mk = (id: string): PadLike & { buttons: Array<{ value: number; pressed: boolean }> } => ({ id, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })) });
  it('merges both pads and follows the last press', () => {
    const xbox = mk('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)');
    const ds = mk('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)');
    const dev = new GamepadDevice(() => [xbox, ds]);
    const f = new Map<string, number>();
    dev.poll(f);
    expect(dev.activePadIdString()).toBe(xbox.id); // first connected until one is used
    ds.buttons[0] = { value: 1, pressed: true };
    const f2 = new Map<string, number>();
    dev.poll(f2);
    expect(f2.get('pad:b0')).toBe(1);
    expect(dev.activePadIdString()).toBe(ds.id);
    expect(dev.activePad()).toBe(ds);
    // Holding it does not keep it active once the other pad is pressed.
    xbox.buttons[3] = { value: 1, pressed: true };
    dev.poll(new Map());
    expect(dev.activePadIdString()).toBe(xbox.id);
  });
});
