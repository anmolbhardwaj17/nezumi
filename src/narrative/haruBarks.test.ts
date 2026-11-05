import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import file from '../data/dialogue/HARU.json';
import { defsFromFile } from './dialogueData';
import { HARU_BARK, HARU_REACTIONS, HaruBarks, isNearMiss } from './haruBarks';
import { escortBarkId, escortBarkTakeIds } from './barks';

function rig(active = true) {
  const bus = new EventBus<GameEvents>();
  let t = 0;
  const said: string[] = [];
  bus.on('escort:bark', (e) => said.push(e.state));
  const h = new HaruBarks(bus, { now: () => t, active: () => active });
  return { bus, h, said, at: (s: number) => void (t = s) };
}

describe('P6-003 Haru reaction barks', () => {
  it('each event earns its reaction', () => {
    const r = rig();
    r.bus.emit('ai:state', { id: 'g', from: 'investigate', to: 'return', reason: 'searched' });
    r.at(30);
    r.bus.emit('player:land', { height: HARU_BARK.longFall, kind: 'crouch', pos: [0, 0, 0] });
    r.at(60);
    r.bus.emit('player:swim', { swimming: true, reason: 'swim_in' });
    r.at(90);
    r.bus.emit('fight:end', { id: 'f', outcome: 'won' });
    r.at(120);
    r.bus.emit('player:combat', { act: 'dodge', phase: 'perfect', pos: [0, 0, 0] });
    expect(r.said).toEqual(['near_miss', 'long_fall', 'cold_water', 'fight_won', 'perfect_dodge']);
  });

  it('events that earn nothing stay silent', () => {
    const r = rig();
    r.bus.emit('ai:state', { id: 'g', from: 'patrol', to: 'suspicious', reason: 'seen' });
    r.bus.emit('player:land', { height: 0.5, kind: 'normal', pos: [0, 0, 0] });
    r.bus.emit('player:swim', { swimming: false, reason: 'swim_out' });
    r.bus.emit('fight:end', { id: 'f', outcome: 'fled' });
    r.bus.emit('player:combat', { act: 'dodge', phase: 'start', pos: [0, 0, 0] });
    expect(r.said).toEqual([]);
    expect(isNearMiss({ from: 'alert', to: 'search' })).toBe(false);
  });

  it('at most one every 20 s, and the same reaction not again for 90 s', () => {
    const r = rig();
    expect(HARU_BARK.gap).toBe(20);
    expect(r.h.react('long_fall')).toBe(true);
    r.at(19.9);
    expect(r.h.react('near_miss')).toBe(false);
    r.at(20);
    expect(r.h.react('long_fall')).toBe(false);
    expect(r.h.react('near_miss')).toBe(true);
    r.at(90);
    expect(r.h.react('long_fall')).toBe(true);
  });

  it('silent with no mission and under a cutscene', () => {
    const off = rig(false);
    expect(off.h.react('near_miss')).toBe(false);
    const r = rig();
    r.bus.emit('cutscene:start', { id: 'x' } as GameEvents['cutscene:start']);
    expect(r.h.react('near_miss')).toBe(false);
    r.bus.emit('cutscene:end', { id: 'x' } as GameEvents['cutscene:end']);
    expect(r.h.react('near_miss')).toBe(true);
  });

  it('HARU.json has three takes of every reaction, in plain English with a voice id and no em dash', () => {
    const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
    for (const k of HARU_REACTIONS) {
      const base = escortBarkId('HARU', 'haru', k);
      const takes = escortBarkTakeIds(base).filter((id) => defs.has(id));
      expect(takes.length, k).toBe(3);
      for (const id of takes) {
        const l = defs.get(id)?.lines[0];
        expect(l?.speaker).toBe('haru');
        expect(l?.voice).toBe(id.replace('HARU_bark', 'vo_bark'));
        expect(l?.text).not.toContain('—');
      }
    }
  });
});
