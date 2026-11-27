import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../core/events';
import { validateCutscene, type CutsceneDef } from './cutscene';
import type { DialogueLine } from './dialogue';
import { barsEnd, CutscenePlayer, START_HOLD, type CastHost, type CutsceneHost } from './cutscenePlayer';

/** A fake world: two anchors, a probe that blocks nothing, and a log of everything the sequencer asks for. */
function rig(confirm: { down: boolean } = { down: false }) {
  const calls: string[] = [];
  const bus = new EventBus<GameEvents>();
  const events: string[] = [];
  bus.onAny((type, data) => events.push(`${type} ${JSON.stringify(data)}`));
  const dlg = { active: false, currentId: null as string | null };
  let feet: Vec3Tuple = [0, 0, 0];
  const anchors: Record<string, { pos: [number, number, number]; yaw: number }> = { a: { pos: [0, 0, 0], yaw: 0 }, b: { pos: [2, 0, 0], yaw: Math.PI / 2 } };
  const host: CutsceneHost = {
    bus,
    regionId: () => 'den',
    regionExists: () => true,
    anchor: (n) => anchors[n] ?? null,
    probe: () => ({ inside: false, lineBlocked: false, hit: null }),
    setCamera: (p) => calls.push(p ? `cam ${p.pos.map((n) => n.toFixed(2)).join(',')}` : 'cam off'),
    player: {
      feet: () => feet,
      place: (a) => {
        calls.push(`place ${a}`);
        feet = [...(anchors[a]?.pos ?? [0, 0, 0])];
        return true;
      },
      pose: (s) => !!calls.push(`pose ${s}`),
      lookAt: (p) => void calls.push(`look ${p ? p.join(',') : 'off'}`),
      equip: (slot, id) => !!calls.push(`equip ${slot} ${id}`),
      moveYaw: () => 0,
    },
    input: {
      mute: (on) => void calls.push(`mute ${on}`),
      script: (a, v) => {
        if (v !== null) calls.push(`script ${a}`);
      },
      confirmDown: () => confirm.down,
    },
    dialogue: {
      play: async (id) => {
        calls.push(`say ${id}`);
        dlg.active = true;
        dlg.currentId = id;
        return true;
      },
      playLines: async (id) => !!calls.push(`lines ${id}`),
      stop: () => {
        calls.push('stop lines');
        dlg.active = false;
        dlg.currentId = null;
      },
      get active() {
        return dlg.active;
      },
      get currentId() {
        return dlg.currentId;
      },
    },
    linesFor: async (s) => (s.dialogue ? [{ id: `${s.id}_1`, speaker: 'ginko', text: 'Hi.', duration: 1 } as DialogueLine] : []),
    chapterCard: async (n) => void calls.push(`card ${n}`),
    view: { show: () => calls.push('view on'), hide: () => calls.push('view off'), setBars: () => undefined, setFade: () => undefined, setStill: () => undefined, setSkip: () => undefined },
    hud: (on) => void calls.push(`hud ${on}`),
    imageUrl: () => null,
  };
  return { host, calls, events, dlg, feet: () => feet };
}

const DEF: CutsceneDef = {
  id: 'T',
  region: 'den',
  shots: [
    { id: 's1', place: { anchor: 'a' }, duration: 2, dialogue: 'D1', actors: [{ who: 'haru', do: 'place', anchor: 'a' }, { who: 'haru', do: 'walk', anchor: 'b', t: 1 }] },
    { id: 's2', place: { anchor: 'b' }, duration: 2, actors: [{ who: 'haru', do: 'place', anchor: 'b' }, { who: 'haru', do: 'equip', slot: 'head', cosmetic: 'bandana', t: 1.5 }, { who: 'miso', action: 'stirs the pot' }] },
  ],
};

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

const run = (p: CutscenePlayer, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    p.step(1 / 60);
    p.frame(1, 1 / 60);
  }
};

describe('CutscenePlayer (P2-032)', () => {
  it('plays shots on the sim clock: camera per shot, line after the delay, actions at their time, then hands everything back', async () => {
    const { host, calls, events, dlg } = rig();
    const p = new CutscenePlayer(host);
    let result: unknown = null;
    void p.play(DEF).then((r) => (result = r));
    await flush();
    expect(p.playing).toBe(true);
    expect(calls.slice(0, 3)).toEqual(['mute true', 'hud false', 'view on']);
    expect(calls).toContain('place a');
    expect(calls.filter((c) => c.startsWith('say'))).toEqual([]); // the line waits for the shot's line delay
    run(p, 0.6);
    expect(calls).toContain('say D1');
    run(p, 0.6);
    expect(calls).toContain('script move'); // walking toward b
    dlg.active = false; // the line is over
    run(p, 1.0);
    expect(p.describe()['shot']).toBe('s2');
    expect(calls.filter((c) => c === 'equip head bandana')).toHaveLength(0);
    run(p, 1.6);
    expect(calls).toContain('equip head bandana');
    run(p, 1);
    expect(p.playing).toBe(false);
    await flush();
    expect(result).toEqual({ id: 'T', skipped: false });
    expect(calls.slice(-5)).toEqual(['pose null', 'cam off', 'view off', 'mute false', 'hud true']);
    expect(events.filter((e) => e.startsWith('cutscene:shot')).map((e) => JSON.parse(e.slice(14)).shot)).toEqual(['s1', 's2']);
    expect(events.some((e) => e.startsWith('cutscene:end') && e.includes('"skipped":false'))).toBe(true);
  });

  it('P7-435: an inset card shows while its line is on screen (the painted still, else its fallback), and goes with it', async () => {
    const { host } = rig();
    let lineId: string | null = null;
    Object.defineProperty(host.dialogue, 'lineId', { get: () => lineId });
    const insets: Array<{ id: string; url: string | null; side: string } | null> = [];
    host.view.setInset = (v) => void insets.push(v);
    host.imageUrl = (id) => (id === 'portrait_ginko' ? '/assets/portraits/portrait_ginko.webp' : null);
    const p = new CutscenePlayer(host);
    void p.play({ ...DEF, insets: [{ line: 'G_1', image: 'keyart_m22_ginko_watch', fallback: 'portrait_ginko' }] });
    await flush();
    run(p, 0.3);
    expect(insets.at(-1)).toBeNull();
    lineId = 'G_1';
    run(p, 0.2);
    expect(insets.at(-1)).toEqual({ id: 'G_1', url: '/assets/portraits/portrait_ginko.webp', side: 'left' });
    host.imageUrl = (id) => (id === 'keyart_m22_ginko_watch' ? '/assets/keyart/keyart_m22_ginko_watch.webp' : null);
    run(p, 0.1);
    expect(insets.at(-1)?.url).toBe('/assets/keyart/keyart_m22_ginko_watch.webp');
    lineId = 'other';
    run(p, 0.1);
    expect(insets.at(-1)).toBeNull();
    expect(validateCutscene({ ...DEF, insets: [{ line: 'G_1', image: 'tex_x' }] }).some((m) => m.includes('keyart or portrait'))).toBe(true);
  });

  it('P7-255: a shot with lift false keeps its own aim under its lines (no subtitle lift asked)', async () => {
    const { host } = rig();
    const lifts: boolean[] = [];
    host.setCamera = (pose, o) => void (pose && lifts.push(o?.lines === true));
    const p = new CutscenePlayer(host);
    void p.play({ ...DEF, shots: [{ ...(DEF.shots[0] as CutsceneDef['shots'][number]), lift: false }, DEF.shots[1] as CutsceneDef['shots'][number]] });
    await flush();
    run(p, 1);
    expect(lifts.length).toBeGreaterThan(10);
    expect(lifts.every((l) => !l)).toBe(true);
    const q = new CutscenePlayer(host);
    lifts.length = 0;
    void q.play(DEF);
    await flush();
    run(q, 1);
    expect(lifts.some((l) => l)).toBe(true);
  });

  it('P7-305: the clock waits for the cover at the start (at most START_HOLD s); the lens layer and the opening warm run for a 3D shot', async () => {
    const { host, calls } = rig();
    let covered = true;
    host.covered = () => covered;
    const lens: Array<number | null> = [];
    host.view.setLens = (l) => void lens.push(l ? l.time : null);
    let warms = 0;
    host.warmCut = () => void warms++;
    // The page is on another region: the first shot loads the den (a switch), so the opening warm runs once.
    let region = 'test';
    host.regionId = () => region;
    host.loadRegion = async (id) => {
      calls.push(`load ${id}`);
      region = id;
      return true;
    };
    const p = new CutscenePlayer(host);
    void p.play({ ...DEF, shots: [{ ...(DEF.shots[0] as CutsceneDef['shots'][number]), lens: { rain: 0.5, bokeh: 4 } }, DEF.shots[1] as CutsceneDef['shots'][number]] });
    await flush();
    expect(calls).toContain('load den');
    expect(warms).toBe(1);
    run(p, 1);
    expect(p.describe()['t']).toBe(0); // under the cover: the clock waits
    covered = false;
    run(p, 0.5);
    expect(p.describe()['t'] as number).toBeCloseTo(0.5, 1);
    expect(lens.at(-1)).toBeCloseTo(0.5, 1);
    // Attempt 2: the region loaded before the cutscene started (New Game loads the intro's first region under its loading
    // screen): no switch, but the opening shot is still warmed (and its lines' chatter prepared) under that cover.
    const prepared: string[] = [];
    host.prepareLines = (ls) => void prepared.push(...ls.map((l) => l.id ?? l.text));
    covered = true;
    const r = new CutscenePlayer(host);
    void r.play(DEF);
    await flush();
    expect(warms).toBe(2);
    expect(prepared.length).toBeGreaterThan(0);
    // Uncovered and already in the region: no warm.
    covered = false;
    const u = new CutscenePlayer(host);
    void u.play(DEF);
    await flush();
    expect(warms).toBe(2);
    covered = true;
    // A cover that never leaves holds at most START_HOLD s.
    covered = true;
    const q = new CutscenePlayer(host);
    void q.play(DEF);
    await flush();
    run(q, START_HOLD + 0.5);
    expect(q.describe()['t'] as number).toBeGreaterThan(0.3);
    // No lens on a shot without one.
    lens.length = 0;
    run(q, 0.1);
    expect(lens.every((l) => l === null)).toBe(true);
  });

  it('P7-305 attempt 3: a plain cut draws the next view once ahead, re-places no rat on his anchor, and the opening prepares its captions', async () => {
    const { host, calls } = rig();
    const views: string[] = [];
    host.prewarmView = (pose) => {
      views.push(pose.pos.map((n) => n.toFixed(1)).join(','));
      return 1;
    };
    host.covered = () => calls.includes('view on') && !calls.includes('uncover');
    const caps: string[] = [];
    host.view.prepareCaptions = (list) => void caps.push(...list.map((c) => c.text));
    host.warmCut = () => undefined;
    // s1 and s2 both on anchor a, same region (the den), s2 with its own camera.
    const def: CutsceneDef = {
      id: 'T3',
      region: 'den',
      shots: [
        { id: 's1', place: { anchor: 'a' }, duration: 2, captions: [{ t: 0.5, kind: 'place', ja: '黒浜', text: 'KUROHAMA' }], actors: [{ who: 'haru', do: 'place', anchor: 'a' }] },
        { id: 's2', place: { anchor: 'a' }, duration: 2, captions: [{ t: 0.4, kind: 'rule', text: 'Stay unseen.' }], camera: { from: { at: [3, 1, 0], look: { at: [0, 0, 0] }, fov: 50 } }, actors: [{ who: 'haru', do: 'place', anchor: 'a' }] },
        { id: 's3', place: { anchor: 'b' }, duration: 2, actors: [{ who: 'haru', do: 'place', anchor: 'b' }] },
      ],
    };
    const p = new CutscenePlayer(host);
    void p.play(def);
    await flush();
    expect(caps).toEqual(['KUROHAMA', 'Stay unseen.']);
    calls.push('uncover');
    run(p, 1.4);
    expect(views).toEqual([]);
    run(p, 0.2); // into s1's last 0.5 s: s2's first view drawn once
    expect(views).toEqual(['3.0,1.0,0.0']);
    run(p, 0.5);
    expect(p.describe()['shot']).toBe('s2');
    expect(views).toHaveLength(1);
    expect(calls.filter((c) => c === 'place a')).toHaveLength(1); // s2 found him on a: not placed again
    run(p, 2);
    expect(p.describe()['shot']).toBe('s3');
    expect(calls).toContain('place b');
    expect((p.describe()['prewarmed'] as Array<{ next: string }>).map((x) => x.next)).toEqual(['s2', 's3']);
  });

  it('a shot holds while its dialogue still talks past the planned end', async () => {
    const { host } = rig();
    const p = new CutscenePlayer(host);
    void p.play(DEF);
    await flush();
    run(p, 3); // the fake line never ends by itself
    expect(p.describe()['shot']).toBe('s1');
  });

  it('holding confirm for a second skips and applies the end state of every shot not played yet', async () => {
    const confirm = { down: false };
    const { host, calls, feet } = rig(confirm);
    const p = new CutscenePlayer(host);
    let result: unknown = null;
    void p.play(DEF).then((r) => (result = r));
    await flush();
    run(p, 0.2);
    confirm.down = true;
    run(p, 0.5);
    expect(p.playing).toBe(true);
    expect(p.describe()['skipProgress']).toBeGreaterThan(0.4);
    run(p, 0.6);
    expect(p.playing).toBe(false);
    await flush();
    expect(result).toEqual({ id: 'T', skipped: true });
    expect(feet()).toEqual([2, 0, 0]); // s2 placed Haru on b
    expect(calls).toContain('equip head bandana');
    expect(calls).toContain('stop lines');
  });

  it('P6-026: a cast rat walks at its time; a shot cut short puts it there at once', async () => {
    const walks: string[] = [];
    const noop = (): boolean => true;
    const cast: CastHost = { warm: () => undefined, place: noop, pose: noop, lookAt: noop, face: noop, remove: noop, prop: noop, hideProp: noop, human: noop, act: noop, step: () => undefined, clear: () => undefined, walkTo: (who, pos, mode, instant) => !!walks.push(`${who} ${pos.join(',')} ${mode} ${instant ? 'instant' : 'walks'}`) };
    for (const [t, want] of [[0.2, 'tetsu 1,0,2 walk walks'], [1.5, 'tetsu 1,0,2 walk instant']] as const) {
      walks.length = 0;
      const def: CutsceneDef = {
        id: 'W',
        shots: [
          { id: 's1', place: { anchor: 'a' }, duration: 1, actors: [{ who: 'tetsu', do: 'walk', at: [1, 0, 2], mode: 'walk', t }] },
          { id: 's2', place: { anchor: 'a' }, duration: 1 },
        ],
      };
      const p = new CutscenePlayer({ ...rig().host, cast });
      void p.play(def);
      await flush();
      run(p, 1.5);
      await flush();
      expect(walks).toEqual([want]);
    }
  });

  it('P3-036: a stage action hands its args to the region at its time (instant when its shot is cut short); the end resets it', async () => {
    const { host, calls } = rig();
    const staged: string[] = [];
    host.stage = (args, o) => void staged.push(args === null ? 'reset' : `${JSON.stringify(args)}${o?.instant ? ' instant' : ''}`);
    const p = new CutscenePlayer(host);
    const def: CutsceneDef = {
      id: 'S',
      region: 'den',
      shots: [
        { id: 's1', place: { anchor: 'a' }, duration: 1, actors: [{ who: 'gonzo', do: 'stage', stage: { gonzo: { rise: 0, to: 1, over: 2 } } }, { who: 'gonzo', do: 'stage', stage: { dive: true }, t: 5 }] },
        { id: 's2', place: { anchor: 'b' }, duration: 1 },
      ],
    };
    void p.play(def);
    await flush();
    expect(staged).toEqual(['{"gonzo":{"rise":0,"to":1,"over":2}}']);
    run(p, 1.2);
    // The t 5 action of a 1 s shot runs as the shot is left, at once.
    expect(staged[1]).toBe('{"dive":true} instant');
    run(p, 1.2);
    expect(p.playing).toBe(false);
    expect(staged[staged.length - 1]).toBe('reset');
    expect(calls).toContain('cam off');
  });
});

describe('P7-191 letterbox before a chapter card', () => {
  const shot = (id: string, start: number, end: number, card = false) => ({ id, index: 0, start, end, lines: [], card: card ? { chapter: 1, kind: 'start' as const } : null, still: false });
  it('the bars are gone just before the trailing cards, else at the end', () => {
    expect(barsEnd({ shots: [shot('a', 0, 5), shot('b', 5, 9)], total: 9 })).toBe(9);
    expect(barsEnd({ shots: [shot('a', 0, 5), shot('b', 5, 9), shot('card', 9, 13, true)], total: 13 })).toBeCloseTo(8.8);
    expect(barsEnd({ shots: [shot('a', 0, 5), shot('c1', 5, 9, true), shot('c2', 9, 13, true)], total: 13 })).toBeCloseTo(4.8);
  });
});
