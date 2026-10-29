import { describe, expect, it } from 'vitest';
import m30Dialogue from '../../data/dialogue/M30.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { ShiroInfo } from '../../actors/cat/shiro';
import { ROOFTOPS_ALL_ANCHORS } from '../../world/regions/rooftops/eastLayout';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import type { MissionScriptHost, MissionShiroOp } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { BAY, EV, KARASU_HELP, KEEP, M30, NO_PELLET, ORDER, SWOOP_BLIND } from './data';
import fs from 'node:fs';
import { parseCutscene, validateCutscene, withoutEndCards } from '../../narrative/cutscene';
import { isOneShotStem } from '../../audio/placeholderMusic';
import { isKnownWord } from '../../world/signage/words';
import ch3End from '../../data/cutscenes/CH3_end.json';
import { BOSS_TRACK, composeKarasu, createM30Script, CUTSCENE_EVENTS, FINALE_CUTSCENE, NO_PELLET_LINE, TRAP_MAX, TRAP_SETTLE, withNoPelletLine } from './script';

/** A fake host for the M30 director: the objective (advanced by `complete`), the feet, the white cat's ops and snapshot. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean; feet?: Vec3Tuple } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  const music: Array<string | null> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  bus.on('music:boss', (e) => music.push(e.track));
  const st = {
    current: (opts.current ?? M30.karasu) as string | null,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: (opts.feet ?? [...(ROOFTOPS_ALL_ANCHORS['karasu_nest']?.pos as Vec3Tuple)]) as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    shiroOps: [] as MissionShiroOp[],
    shiro: null as ShiroInfo | null,
    completed: [] as string[],
    marker: null as Vec3Tuple | null,
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: { active: false, play: (): Promise<boolean> => Promise.resolve(true) },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => ROOFTOPS_ALL_ANCHORS[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'karasu_nest',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'rooftops',
    done: () => st.done,
    complete: (id) => {
      if (st.current !== id) return;
      st.completed.push(id);
      st.done = [...st.done, id];
      const next = ORDER[ORDER.indexOf(id as (typeof ORDER)[number]) + 1] ?? null;
      st.current = next;
      bus.emit('mission:event', { type: 'objective_complete', data: { id, source: 'mission' } });
      if (next) bus.emit('mission:event', { type: 'objective_start', data: { id: next, source: 'mission' } });
    },
    shiro: (op) => {
      st.shiroOps.push(op);
      return true;
    },
    shiroInfo: () => st.shiro,
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    setMarker: (p) => void (st.marker = p),
  };
  const script = createM30Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  const raised = (type: string) => events.filter((e) => e.type === type);
  const shiroEv = (type: string, o: Partial<GameEvents['ai:shiro']> = {}): void => bus.emit('ai:shiro', { id: 'shiro', type, pos: [30, 0, 9], ...o });
  return { bus, st, script, step, events, raised, music, shiroEv };
}

const at = (n: string): Vec3Tuple => [...(ROOFTOPS_ALL_ANCHORS[n]?.pos as Vec3Tuple)];
const info = (o: Partial<ShiroInfo>): ShiroInfo => ({ id: 'shiro', state: 'stalk', stateTime: 0, pos: [30, 0, 9], yaw: 0, mode: 'move', sight: 0, rate: 0, seen: false, unseen: 0, known: null, spot: null, atSpot: false, lured: false, aim: null, leap: null, queue: [], qi: 0, blind: 0, ratDist: 5, memory: {}, considered: [], eye: { state: 'idle', meter: 0 }, caught: false, ...o });
const DONE_TO = (id: string): string[] => ORDER.slice(0, ORDER.indexOf(id as (typeof ORDER)[number])) as string[];

describe('M30 director (P4-034)', () => {
  it('every trigger of M30.json is a real event: a beat, start, idle, or an event the script, the hunter or the region raises', () => {
    const real = new Set(['start', 'beat:1', 'beat:2', 'beat:3', 'beat:4', 'idle:30', 'event:detected', 'event:sign_tilt', ...Object.values(EV).map((e) => `event:${e}`), 'event:shiro_stalking_2', 'event:shiro_stalking_3']);
    const all = Object.keys(triggersOf(m30Dialogue));
    expect(all.length).toBeGreaterThan(10);
    for (const t of all) expect(real.has(t), t).toBe(true);
    for (const b of (m30Dialogue as { barks: Array<{ trigger: string }> }).barks) expect(real.has(b.trigger), b.trigger).toBe(true);
  });

  it("composes Karasu's talk (the opening and the warning); a run with no pellet ends CH3_end on Ginko's no pellets line", () => {
    const k = composeKarasu(m30Dialogue).lines.map((l) => l.id);
    expect(k[0]).toBe('M30_010');
    expect(k).toContain('M30_070');
    const def = parseCutscene(ch3End);
    expect(def).not.toBeNull();
    if (!def) return;
    const lines = (d: typeof def): string[] => d.shots.flatMap((sh) => sh.lines ?? []);
    expect(lines(def)).not.toContain(NO_PELLET_LINE);
    const edited = withNoPelletLine(def);
    expect(edited.shots.find((sh) => sh.id === 'CH3_end_s7')?.lines?.at(-1)).toBe(NO_PELLET_LINE);
    expect(lines(withNoPelletLine(edited)).filter((l) => l === NO_PELLET_LINE)).toHaveLength(1);
    expect(edited.shots.filter((sh) => sh.card)).toEqual(def.shots.filter((sh) => sh.card));
  });

  it('phase 1: the white cat appears held at the tanks with the boss music; his line starts the hunt; a missed pounce ends it with Karasu\'s swoop', () => {
    const t = setup({ current: M30.cross, done: DONE_TO(M30.cross), feet: at('m30_d_entry') });
    t.step();
    t.st.done = [...t.st.done, M30.cross];
    t.st.current = M30.tanks;
    t.bus.emit('mission:event', { type: 'objective_start', data: { id: M30.tanks, source: 'mission' } });
    t.step();
    expect(t.st.shiroOps[0]).toMatchObject({ op: 'appear', anchor: 'm30_shiro_appear' });
    expect(t.music.at(-1)).toBe(BOSS_TRACK);
    expect(t.raised(EV.appears)).toHaveLength(1);
    expect(t.st.shiroOps.some((o) => o.op === 'hunt')).toBe(false);
    t.bus.emit('dialogue:line', { speaker: 'shiro', text: '', index: 0, total: 1, line: 'M30_090', seconds: 2 });
    t.step(2.2);
    expect(t.st.shiroOps.find((o) => o.op === 'hunt')).toMatchObject({ op: 'hunt', state: 'stalk' });
    t.shiroEv('state', { from: 'ambush', to: 'pounce' });
    expect(t.raised(EV.ambush)).toHaveLength(1);
    expect(t.raised(EV.pounceTell)).toHaveLength(1);
    t.shiroEv('land', { data: { hit: false } });
    expect(t.st.completed).toEqual([M30.tanks]);
    expect(t.st.shiroOps.find((o) => o.op === 'swoop')).toEqual({ op: 'swoop', seconds: SWOOP_BLIND, crow: KARASU_HELP });
    expect(t.raised(EV.crowHelp)).toHaveLength(1);
    expect(t.st.current).toBe(M30.maze);
  });

  it('phase 2: his lose ends the maze; he is held where he lost Haru; a restart in phase 2 brings him back stalking', () => {
    const t = setup({ current: M30.maze, done: DONE_TO(M30.maze), feet: at('maze_mid'), fresh: false, kept: [KEEP.ran] });
    t.step();
    expect(t.raised(EV.retry)).toHaveLength(1);
    expect(t.st.shiroOps[0]).toMatchObject({ op: 'appear', anchor: 'm30_amb_nw' });
    t.step(2.5);
    expect(t.st.shiroOps.find((o) => o.op === 'hunt')).toEqual({ op: 'hunt', state: 'stalk' });
    t.shiroEv('lose');
    expect(t.st.completed).toEqual([M30.maze]);
    expect(t.raised(EV.lost)).toHaveLength(1);
    expect(t.st.shiroOps.at(-1)).toEqual({ op: 'hold' });
  });

  it('phase 3: on the sign he comes back and is lured to the bay; the sign down on him traps him (the end)', () => {
    const t = setup({ current: M30.sign, done: DONE_TO(M30.sign), feet: at('d_leg_foot') });
    t.step();
    t.st.feet = at('neon_sign');
    t.st.done = [...t.st.done, M30.sign];
    t.st.current = M30.lure;
    t.bus.emit('mission:event', { type: 'objective_start', data: { id: M30.lure, source: 'mission' } });
    t.step();
    const ops = t.st.shiroOps.map((o) => o.op);
    expect(ops).toEqual(['appear', 'hunt', 'lure']);
    expect(t.st.shiroOps[2]).toEqual({ op: 'lure', anchor: BAY, yaw: 0 });
    t.st.shiro = info({ state: 'ambush', pos: [35.0, 2.6, 1.9], yaw: Math.PI / 2, lured: true, spot: BAY });
    t.step();
    expect(t.raised(EV.onCatwalk)).toHaveLength(1);
    t.shiroEv('arrived', { data: { spot: BAY } });
    t.step();
    expect(t.st.marker).not.toBeNull();
    const bay = at(BAY);
    t.st.shiro = info({ state: 'ambush', pos: bay, yaw: 0, lured: true, spot: BAY, atSpot: true });
    t.bus.emit('mission:event', { type: 'sign_tilt', data: { id: 'neon_sign' } });
    expect(t.st.shiroOps.at(-1)).toEqual({ op: 'hold' });
    expect(t.raised(EV.trapped)).toHaveLength(1);
    expect(t.music.at(-1)).toBeNull();
    // P4-035: the lure ends once the sign has settled and Haru stands still (then CH3_end starts), not at the tilt.
    expect(t.st.completed).toEqual([]);
    t.step(TRAP_SETTLE - 0.2);
    expect(t.st.completed).toEqual([]);
    t.step(0.4);
    expect(t.st.completed).toEqual([M30.lure]);
    expect(t.st.current).toBe(M30.end);
    // The optional is raised before the lure completes (a run left with only the finale is saved and scored at once).
    const idx = (type: string, id?: string): number => t.events.findIndex((e) => e.type === type && (id === undefined || e.data['id'] === id));
    expect(idx(NO_PELLET.id)).toBeGreaterThanOrEqual(0);
    expect(idx(NO_PELLET.id)).toBeLessThan(idx('objective_complete', M30.lure));
    // The end: no pellet thrown: the optional. The finale's shots raise the pin and Haru alone (never the queue).
    t.step();
    expect(t.raised(NO_PELLET.id)).toHaveLength(1);
    expect(t.raised(EV.early)).toHaveLength(0);
    expect(t.raised(EV.pin)).toHaveLength(0);
    for (const [shot, ev] of Object.entries(CUTSCENE_EVENTS)) {
      t.bus.emit('cutscene:shot', { id: FINALE_CUTSCENE, shot, index: 0, still: false, fallback: 'none', clear: true });
      expect(t.raised(ev), shot).toHaveLength(1);
    }
  });

  it('a Haru still moving after the trap holds the lure open until he stands, at most TRAP_MAX s', () => {
    const t = setup({ current: M30.lure, done: DONE_TO(M30.lure), feet: at('neon_sign') });
    t.step();
    t.st.shiro = info({ state: 'ambush', pos: at(BAY), yaw: 0, lured: true, spot: BAY, atSpot: true });
    t.bus.emit('mission:event', { type: 'sign_tilt', data: { id: 'neon_sign' } });
    for (let i = 0; i < Math.round((TRAP_MAX - 0.1) * 60); i++) {
      t.st.feet = [t.st.feet[0] + 0.002, t.st.feet[1], t.st.feet[2]];
      t.step();
    }
    expect(t.st.completed).toEqual([]);
    t.step(0.2);
    expect(t.st.completed).toEqual([M30.lure]);
  });

  it('the stay gnawed before he is under the sign: not trapped, the fail sign_early (the def fails the run)', () => {
    const t = setup({ current: M30.lure, done: DONE_TO(M30.lure), feet: at('neon_sign') });
    t.step();
    t.st.shiro = info({ state: 'ambush', pos: [28.6, 0, 3.4], yaw: Math.PI / 2, lured: true, spot: BAY });
    t.bus.emit('mission:event', { type: 'sign_tilt', data: { id: 'neon_sign' } });
    expect(t.st.completed).toEqual([]);
    expect(t.raised(EV.early).length).toBeGreaterThanOrEqual(1);
    expect(t.events.some((e) => e.type === EV.early && e.data['source'] === 'm30')).toBe(true);
  });

  it('a pellet thrown loses the optional and Ginko\'s line from the end', () => {
    const t = setup({ current: M30.lure, done: DONE_TO(M30.lure), feet: at('neon_sign') });
    t.bus.emit('throw:event', { phase: 'toss', item: 'pepper_pellet', at: [0, 0, 0] });
    t.st.current = M30.end;
    t.bus.emit('mission:event', { type: 'objective_start', data: { id: M30.end, source: 'mission' } });
    t.step();
    expect(t.raised(NO_PELLET.id)).toHaveLength(0);
    expect(t.st.kept.has(KEEP.pellet)).toBe(true);
    expect(FINALE_CUTSCENE).toBe('CH3_end');
  });
});

describe('CH3_end, the Chapter 3 finale (P4-035)', () => {
  const def = parseCutscene(ch3End);
  const lineText = new Map<string, string>();
  for (const d of defsFromFile(m30Dialogue)) for (const l of d.lines) if (l.id) lineText.set(l.id, l.text);
  const trig = triggersOf(m30Dialogue);

  it('is valid, all on the rooftops, plays the tilt and the end lines in order, and each event shot says its first line', () => {
    expect(def).not.toBeNull();
    if (!def) return;
    expect(validateCutscene(def)).toEqual([]);
    const shots = def.shots.filter((s) => !s.card);
    expect(shots).toHaveLength(7);
    for (const s of shots) expect(s.place?.region, s.id).toBe('rooftops');
    expect(shots.flatMap((s) => s.lines ?? [])).toEqual(['M30_200', 'M30_210', 'M30_220', 'M30_230', 'M30_240', 'M30_250', 'M30_260', 'M30_270', 'M30_280']);
    for (const s of shots) for (const id of s.lines ?? []) expect(lineText.has(id), `${s.id} ${id}`).toBe(true);
    for (const [shot, ev] of Object.entries(CUTSCENE_EVENTS)) {
      const first = (trig[`event:${ev}`] ?? [])[0];
      const lines = defsFromFile(m30Dialogue).find((d) => d.id === first)?.lines.map((l) => l.id) ?? [];
      expect(lines.length, ev).toBeGreaterThan(0);
      expect(shots.find((x) => x.id === shot)?.lines?.[0], `${shot} ${ev}`).toBe(lines[0]);
    }
    // The opening shot is the payoff: the sign tilted and the white cat staged under it; he is staged in every pin shot.
    const stage = (id: string): Record<string, unknown>[] => (shots.find((s) => s.id === id)?.actors ?? []).filter((a) => a.do === 'stage').map((a) => a.stage ?? {});
    expect(stage('CH3_end_s1')[0]).toMatchObject({ sign: 'tilted', cat: { at: 'm30_bay', crouch: true } });
    expect(stage('CH3_end_s2')[0]).toMatchObject({ cat: { at: 'cut_pin_shiro', leg: 'RF' } });
    expect((stage('CH3_end_s5')[0]?.['cat'] as { pin?: unknown }).pin).toBeNull();
    expect(stage('CH3_end_s6')[0]).toMatchObject({ cat: { go: 'catwalk_end' } });
    for (const a of ['cut_sign_top', 'cut_pin_haru', 'cut_pin_shiro', 'cut_alone', 'm30_bay', 'catwalk_end']) expect(ROOFTOPS_ALL_ANCHORS[a], a).toBeDefined();
  });

  it("says Shiro's line exactly as STORY.md has it, has its sting, and its Chapter 3 complete and Chapter 4 cards come after the results", () => {
    const key = 'Tell Tetsu I remember the flood.';
    expect(fs.readFileSync('harness/design/STORY.md', 'utf8')).toContain(`"${key}"`);
    expect(lineText.get('M30_250')).toBe(key);
    expect(def?.shots.find((s) => s.id === 'CH3_end_s5')?.lines).toEqual(['M30_240', 'M30_250']);
    expect(def?.music).toBe('mus_ch3_finale_sting');
    expect(isOneShotStem('mus_ch3_finale_sting')).toBe(true);
    expect(def?.cardsAfterResults).toBe(true);
    const cards = (def?.shots ?? []).filter((s) => s.card).map((s) => s.card);
    expect(cards).toEqual([{ chapter: 3, kind: 'complete' }, { chapter: 4, kind: 'start' }]);
    if (def) expect(withoutEndCards(def).cards).toEqual(cards);
    for (const c of (ch3End as { cards: Array<{ title: { ja: string } }> }).cards) expect(isKnownWord(c.title.ja), c.title.ja).toBe(true);
  });
});
