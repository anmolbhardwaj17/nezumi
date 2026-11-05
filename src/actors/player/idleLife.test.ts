import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { CLIPS } from '../rat/clips';
import { IDLE } from '../rat/idleBehaviour';
import { IDLE_CLIP, IdleLife, IDLE_SFX, type IdleLifeSense } from './idleLife';

const DT = 1 / 60;

function rig() {
  const bus = new EventBus<GameEvents>();
  const clips: string[] = [];
  const faces: string[] = [];
  const noise: unknown[] = [];
  const sounds: string[] = [];
  bus.on('noise:emit', (e) => noise.push(e));
  bus.on('sfx:play', (e) => sounds.push(e.id));
  const life = new IdleLife({ clips: { play: (n) => clips.push(`+${n}`), stop: (n) => clips.push(`-${n}`) }, face: { setPreset: (p) => faces.push(p) }, bus: () => bus, feet: () => [0, 0, 0], facing: () => 0 });
  const sense = (o: Partial<IdleLifeSense> = {}): IdleLifeSense => ({ free: true, swimming: false, wetFloor: () => false, threats: () => [], at: [0, 0, 0], scale: 1, ...o });
  return { life, clips, faces, noise, sounds, sense };
}

const run = (r: ReturnType<typeof rig>, sec: number, o: Partial<IdleLifeSense> = {}): void => {
  for (let t = 0; t < sec; t += DT) r.life.step(DT, r.sense(o));
};

describe('P6-003 idle life on the player', () => {
  it('the director lengths match the clips', () => {
    expect(CLIPS.groom.keys.at(-1)?.t).toBeCloseTo(IDLE.groomSec, 1);
    expect(CLIPS.shake_off.keys.at(-1)?.t).toBeCloseTo(IDLE.shakeSec, 1);
    expect(Object.values(IDLE_CLIP)).toEqual(['groom', 'shake_off']);
  });

  it('a long stand plays a groom with its sound and face, and never a noise a guard could hear', () => {
    const r = rig();
    run(r, 60);
    expect(r.clips).toContain('+groom');
    expect(r.sounds).toContain(IDLE_SFX.groom);
    expect(r.faces).toContain('sleepy');
    expect(r.faces.at(-1)).toBe('neutral');
    expect(r.noise).toEqual([]);
  });

  it('input stops the clip on that step and the face goes back', () => {
    const r = rig();
    run(r, 16);
    expect(r.life.director.act).toBe('groom');
    r.life.step(DT, r.sense({ free: false }));
    expect(r.clips.at(-1)).toBe('-groom');
    expect(r.faces.at(-1)).toBe('neutral');
  });

  it('a swim leaves him wet: he shakes on the shore and the coat is down', () => {
    const r = rig();
    run(r, 0.5, { swimming: true, free: false });
    expect(r.life.coat.wet).toBe(true);
    run(r, 3);
    expect(r.clips).toContain('+shake_off');
    expect(r.life.coat.wet).toBe(false);
    expect(r.noise).toEqual([]);
  });

  it('a threat brings the tense pose and face and it watches the threat; a line blocks idles and sets the face', () => {
    const r = rig();
    const threats = () => [{ pos: [2, 0, 0] as const, alert: false, ambient: false, sitting: false }];
    run(r, 1, { threats });
    expect(r.clips).toEqual(['+tense_idle']);
    expect(r.faces.at(-1)).toBe('scared');
    expect(r.life.threat?.[0]).toBe(2);
    run(r, 1);
    expect(r.clips.at(-1)).toBe('-tense_idle');
    r.life.say('smug', 20);
    run(r, 18);
    expect(r.faces.at(-1)).toBe('smug');
    expect(r.clips).not.toContain('+groom');
    r.life.hush();
    run(r, 16);
    expect(r.clips).toContain('+groom');
  });

  it('a reset stops his clip, dries him and brings the face back', () => {
    const r = rig();
    run(r, 16);
    r.life.coat.level = 1;
    r.life.reset();
    expect(r.clips.at(-1)).toBe('-groom');
    expect(r.life.coat.level).toBe(0);
    expect(r.life.director.act).toBeNull();
    expect(r.faces.at(-1)).toBe('neutral');
  });
});
