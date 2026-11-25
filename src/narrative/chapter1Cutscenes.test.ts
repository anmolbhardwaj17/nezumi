import { describe, expect, it } from 'vitest';
import intro from '../data/cutscenes/CH1_intro.json';
import ending from '../data/cutscenes/CH1_end.json';
import wrapper from '../data/cutscenes/M09_wrapper.json';
import { CUT_EXPOSURE_MAX, CUT_GAIN_MAX, CUT_KEY_MAX, CUT_KEY_SIDE_MAX } from '../render/look';
import ch1 from '../data/dialogue/CH1.json';
import m10 from '../data/dialogue/M10.json';
import { RAT_VARIANTS } from '../actors/rat/params';
import { isKnownWord } from '../world/signage/words';
import { EventBus, type GameEvents, type Vec3Tuple } from '../core/events';
import { buildTimeline, cardOf, castHumansOf, castOf, isCastName, parseCutscene, pushBack, validateCutscene, type CutsceneDef } from './cutscene';
import { liftOverSubtitle } from './cutsceneFrame';
import { CutscenePlayer, type CastHost, type CutsceneHost } from './cutscenePlayer';
import { defsFromFile } from './dialogueData';
import type { DialogueLine } from './dialogue';

/** The CAST_PROPS list of cutsceneCast.ts (kept here so this pure test does not build three objects). */
const PROP_KINDS = ['thimble', 'sake_cap', 'sake_stream', 'tin_lid', 'chain_coil', 'candle_stub', 'map', 'capsule_chewed'];
const allLines = new Map<string, DialogueLine>();
for (const f of [ch1, m10]) for (const d of defsFromFile(f)) for (const l of d.lines) if (l.id) allLines.set(l.id, l);
const linesOf = (s: CutsceneDef['shots'][number]): DialogueLine[] => (s.lines ?? []).map((id) => allLines.get(id)).filter((l): l is DialogueLine => !!l);

describe('Chapter 1 cutscene files (P2-121, P2-035)', () => {
  const i = parseCutscene(intro) as CutsceneDef;
  const e = parseCutscene(ending) as CutsceneDef;

  it('both validate; every cast rat is a rat variant and every prop a known kind; every line exists', () => {
    for (const d of [i, e]) {
      expect(validateCutscene(d)).toEqual([]);
      for (const s of d.shots) {
        for (const a of s.actors ?? []) {
          if (a.do === 'place' && isCastName(a.who)) expect(a.who in RAT_VARIANTS, a.who).toBe(true);
          if (a.do === 'prop' && !a.hide) expect(PROP_KINDS, a.prop).toContain(a.prop);
        }
        for (const id of s.lines ?? []) expect(allLines.has(id), id).toBe(true);
      }
    }
    // P7-395: the opening's den is Haru asleep alone (Kobu at the shrine is cut with the cup).
    expect(castOf(i).sort()).toEqual([]);
    expect(castOf(e).sort()).toEqual(['denki', 'ginko', 'kobu', 'miso', 'tetsu']);
    // P7-225: the intro's officer body is made ahead with the cast.
    expect(castHumansOf(i)).toEqual(['officer']);
  });

  it('the intro: the street, the den (one load each), 40 to 45 s, ending on the follow framing, then the Chapter 1 card', () => {
    // P7-255: a real 3D shot opens it (no painted still left; the Chapter 1 card shows the kitchen art at its end). P7-305: a
    // close, low dolly down the shotengai in the rain onto Haru, the same region as the next shot (P7-395: s4, a plain cut, no
    // load), rain on the lens.
    expect(i.shots.filter((s) => s.place?.image || s.stillFx)).toEqual([]);
    const s1 = i.shots[0];
    expect(s1?.place?.region).toBe('shotengai');
    expect(i.shots[1]?.place?.region).toBe('shotengai');
    expect(s1?.lens?.rain).toBeGreaterThan(0);
    expect(s1?.rain).toBeGreaterThan(0);
    expect(s1?.lines).toEqual(['CH1_intro_010']);
    expect(s1?.captions?.[0]).toMatchObject({ kind: 'place', text: 'KUROHAMA' });
    expect(s1?.duration).toBe(6.2);
    // The officer (staged behind s1's camera for the cut s2; s1 is kept as it is, P7-305) stays in s1.
    expect(s1?.actors?.some((a) => a.do === 'human' && a.who === 'officer')).toBe(true);
    const regions = i.shots.filter((s) => !s.card && !s.place?.image).map((s) => s.place?.region);
    expect([...new Set(regions)]).toEqual(['shotengai', 'den']);
    // P7-395: about 20 s before the card (P7-362 was 40 to 45), timed to the voice files (every kept line has its voice length
    // plus a tail).
    const tl = buildTimeline(i, linesOf);
    const scene = tl.shots.find((s) => s.card)?.start ?? tl.total;
    expect(scene).toBeGreaterThanOrEqual(17);
    expect(scene).toBeLessThanOrEqual(21);
    for (const id of i.shots.flatMap((s) => s.lines ?? [])) expect(allLines.get(id)?.duration, id).toBeGreaterThan(0);
    const last = i.shots.at(-2);
    expect(last?.id).toBe('CH1_intro_s8');
    expect(last?.handover).toBe(true);
    expect(last?.camera?.to).toMatchObject({ follow: true });
    expect(last?.actors?.find((a) => a.do === 'place' && a.who === 'haru')?.anchor).toBe('spawn_nest');
    expect(i.shots.at(-1)?.card).toEqual({ chapter: 1, kind: 'start' });
    // The last shot's lines end in time for the tilt to ease out (1.2 s) before the card.
    const ts = tl.shots.find((s) => s.id === 'CH1_intro_s8');
    expect((ts?.end ?? 0) - (ts?.lines.at(-1)?.end ?? 0)).toBeGreaterThanOrEqual(1.2);
  });

  it('P7-222 the cinematic intro (P7-395 cut): the kept lines in order, short shots, the rule typed over a live 3D shot, moving cameras', () => {
    const lines = i.shots.flatMap((s) => s.lines ?? []);
    // P7-395: three lines kept (the city, the clan and its home, his name and the drip). The wiretaps, the couriers, the cup and
    // the boy who wants it are told in play (the M04 intro; M01 at the shrine).
    expect(lines).toEqual(['CH1_intro_010', 'CH1_intro_050', 'CH1_intro_150']);
    const tl = buildTimeline(i, linesOf);
    const scene = tl.shots.filter((s) => !s.card);
    expect(scene.map((s) => s.id)).toEqual(['CH1_intro_s1', 'CH1_intro_s4', 'CH1_intro_s8']);
    for (const s of scene) expect(s.end - s.start, s.id).toBeLessThanOrEqual(9);
    // Every kept line plays whole inside its shot.
    for (const s of scene) for (const l of s.lines) expect(l.end, l.id ?? s.id).toBeLessThanOrEqual(s.end + 1e-6);
    const rules = i.shots.flatMap((s) => (s.captions ?? []).filter((c) => c.kind === 'rule').map((c) => ({ shot: s, text: c.text })));
    // P7-395: one rule card is left, over the kept shot of the clan's home (it costs no time).
    expect(rules.map((r) => r.text)).toEqual(['What you carry, you bring home.']); // P7-398: was "Bring it home." (no "it" yet)
    for (const r of rules) {
      // A live 3D shot (not a painted still) whose camera moves.
      expect(r.shot.place?.image, r.shot.id).toBeUndefined();
      expect(r.shot.camera?.to, r.shot.id).toBeDefined();
    }
    // The rat carries the capsule in the opening shot (the courier premise is told in the M04 intro).
    expect(i.shots[0]?.actors?.some((a) => a.do === 'carry' && a.prop === 'capsule')).toBe(true);
    // Every Japanese caption is a signage word; every 3D shot but the hand over drifts hand held.
    for (const s of i.shots) for (const c of s.captions ?? []) if (c.ja) expect(isKnownWord(c.ja), c.ja).toBe(true);
    for (const s of i.shots) if (!s.card && !s.place?.image && !s.handover) expect(s.camera?.sway ?? 0, s.id).toBeGreaterThan(0);
    // P7-255: the opening shot is a moving 3D camera in the rain (the region's own weather), its own aim kept under the line,
    // ending on Haru, with the city's name typed on.
    const first = i.shots[0];
    expect(first?.camera?.from?.at).toBeDefined();
    expect(first?.camera?.to?.at).toBeDefined();
    expect(first?.lift).toBe(false);
    expect(first?.actors?.some((a) => a.who === 'haru' && a.do === 'place')).toBe(true);
    expect(first?.captions?.[0]?.text).toBe('KUROHAMA');
    expect(i.variant?.weather).toBe('rain');
  });

  it('the finale: the key line, the gold chain kept, the cut to the arcade inside the mission, both chapter cards with real Japanese', () => {
    expect(e.freeRegions).toBe(true);
    const drink = e.shots.find((s) => s.lines?.includes('M10_220'));
    expect(allLines.get('M10_220')?.text).toBe('Drink, Haru. From tonight the gutter is your family, and your family is the gutter.');
    expect(drink?.id).toBe('CH1_end_s4');
    const equip = e.shots.flatMap((s) => s.actors ?? []).find((a) => a.do === 'equip');
    expect(equip).toMatchObject({ who: 'haru', slot: 'neck', cosmetic: 'chain', keep: true });
    const arcade = e.shots.filter((s) => s.place?.region === 'shotengai');
    expect(arcade.map((s) => s.id)).toEqual(['CH1_end_s7', 'CH1_end_s8']);
    expect(arcade[0]?.actors?.find((a) => a.do === 'human')).toMatchObject({ who: 'mori', archetype: 'mori', anchor: 'mori_post' });
    expect(e.shots.filter((s) => s.lines?.includes('M10_290')).map((s) => s.id)).toEqual(['CH1_end_s8']);
    const cards = e.shots.filter((s) => s.card).map((s) => s.card);
    expect(cards).toEqual([
      { chapter: 1, kind: 'complete' },
      { chapter: 2, kind: 'start' },
    ]);
    expect(isKnownWord('溝生まれ')).toBe(true);
    expect(isKnownWord('提灯')).toBe(true);
  });

  it('the pour (P2-181): Tetsu sits up with the cap in his paws, its pour runs into the thimble; the arcade cut is lifted a little', () => {
    const s3 = e.shots.find((s) => s.id === 'CH1_end_s3');
    const acts = s3?.actors ?? [];
    expect(acts.find((a) => a.who === 'tetsu' && a.do === 'pose')).toMatchObject({ state: 'sit' });
    const pour = acts.find((a) => a.do === 'hold' && a.hold?.pour);
    expect(pour).toMatchObject({ who: 'tetsu', hold: { item: 'cap', pour: { prop: 'pour' } } });
    const thimble = e.shots[0]?.actors?.find((a) => a.who === 'thimble');
    // The stream ends on the sake in the thimble (its surface 2 cm over the cup's foot).
    expect(pour?.hold?.pour?.to[0]).toBeCloseTo(thimble?.at?.[0] ?? 0, 3);
    expect(pour?.hold?.pour?.to[2]).toBeCloseTo(thimble?.at?.[2] ?? 0, 3);
    expect((pour?.hold?.pour?.to[1] ?? 0) - (thimble?.at?.[1] ?? 0)).toBeCloseTo(0.0207, 3);
    // The next shot lets go and puts Tetsu back on four feet clear of the thimble.
    const s4 = e.shots.find((s) => s.id === 'CH1_end_s4')?.actors ?? [];
    expect(s4.find((a) => a.do === 'hold')).toMatchObject({ who: 'tetsu', hold: { item: null } });
    expect((s4.find((a) => a.who === 'tetsu' && a.do === 'place')?.at?.[2] ?? 0) - (thimble?.at?.[2] ?? 0)).toBeGreaterThan(0.12);
    const s7 = e.shots.find((s) => s.id === 'CH1_end_s7');
    expect(s7?.exposure).toBeGreaterThan(1);
    expect(validateCutscene({ id: 'x', shots: [{ id: 'a', camera: { from: { at: [0, 0, 0], look: { at: [1, 0, 0] } } }, exposure: 3, actors: [{ who: 'haru', do: 'hold', hold: { item: 'cap' } }] }] } as unknown as CutsceneDef)).toEqual([
      'a: hold needs a cast rat and an item (or item null)',
      'a: exposure 3 is outside 0.5 to 1.2',
    ]);
  });

  it('P2B-023: the finale arcade shots are in the rain, keyed on Mori, and lift at most 20 percent over the gameplay look', () => {
    for (const id of ['CH1_end_s7', 'CH1_end_s8']) {
      const s = e.shots.find((x) => x.id === id);
      expect(s?.rain ?? 0).toBeGreaterThan(0);
      expect(s?.key?.at).toHaveLength(3);
      expect(s?.exposure ?? 1).toBeLessThanOrEqual(CUT_EXPOSURE_MAX);
      for (const g of s?.grade?.gain ?? []) expect(g).toBeLessThanOrEqual(CUT_GAIN_MAX);
    }
    // Every cutscene file keeps its shots inside the limits.
    for (const d of [i, e, parseCutscene(wrapper) as CutsceneDef]) expect(validateCutscene(d)).toEqual([]);
    const bad = { id: 'x', shots: [{ id: 'a', camera: { from: { at: [0, 0, 0], look: { at: [1, 0, 0] } } }, grade: { gain: [1.3, 1.3, 1.3] }, rain: 2, key: { at: [0, 1], scale: 9 } }] } as unknown as CutsceneDef;
    expect(validateCutscene(bad)).toEqual([`a: grade gain over ${CUT_GAIN_MAX}`, 'a: rain 2 is outside 0 to 1', 'a: key needs a point at [x, y, z]', `a: key scale 9 is outside 0 to ${CUT_KEY_MAX}`]);
  });

  it('P7-269: a shot key may swing off the camera axis, within CUT_KEY_SIDE_MAX', () => {
    const shot = (side: number) => ({ id: 'x', shots: [{ id: 'a', camera: { from: { at: [0, 0, 0], look: { at: [1, 0, 0] } } }, key: { at: [0, 0, 0], scale: 0.6, side } }] }) as unknown as CutsceneDef;
    expect(validateCutscene(shot(-0.9))).toEqual([]);
    expect(validateCutscene(shot(2))).toEqual([`a: key side 2 is outside -${CUT_KEY_SIDE_MAX} to ${CUT_KEY_SIDE_MAX}`]);
  });

  it('a card reads its chapter and kind from its heading; a card may follow a card', () => {
    expect(cardOf({ heading: 'Chapter 1 complete' })).toEqual({ chapter: 1, kind: 'complete' });
    expect(cardOf({ heading: 'Chapter 2' })).toEqual({ chapter: 2, kind: 'start' });
    expect(cardOf({ chapter: 3, kind: 'complete', heading: 'Chapter 1' })).toEqual({ chapter: 3, kind: 'complete' });
    const d = parseCutscene({ id: 'X', shots: [{ id: 'a', place: { anchor: 'x' } }], cards: [{ id: 'c2', after: 'c1', heading: 'Chapter 2' }, { id: 'c1', after: 'a', heading: 'Chapter 1 complete' }] }) as CutsceneDef;
    expect(d.shots.map((s) => s.id)).toEqual(['a', 'c1', 'c2']);
  });

  it('pushBack moves a pose back along its line and up; the subtitle lift scales', () => {
    const p = { pos: [0, 0, 1] as Vec3Tuple, target: [0, 0, 0] as Vec3Tuple, fov: 50 };
    expect(pushBack(p, 0.5, 0.1).pos).toEqual([0, 0.1, 1.5]);
    const low = { pos: [0, 0.3, 1] as Vec3Tuple, target: [0, 0.3, 0] as Vec3Tuple, fov: 50 };
    const box: Vec3Tuple[] = [
      [0, 0, 0],
      [0, 0.05, 0],
    ];
    const full = liftOverSubtitle(low, box, 16 / 9);
    expect(full.tilt).toBeGreaterThan(0);
    expect(liftOverSubtitle(low, box, 16 / 9, undefined, 0.5).tilt).toBeCloseTo(full.tilt * 0.5);
    expect(liftOverSubtitle(low, box, 16 / 9, undefined, 0).tilt).toBe(0);
  });
});

/** A fake host with a cast, a follow pose and a region loader that log what the sequencer asks for. */
function rig(confirm = { down: false }) {
  const calls: string[] = [];
  const bus = new EventBus<GameEvents>();
  let region = 'den';
  const cast: CastHost = {
    warm: (n) => void calls.push(`warm ${[...n].sort().join(',')}`),
    place: (w, p, y) => !!calls.push(`cast place ${w} ${p.join(',')} ${y.toFixed(2)}`),
    pose: (w, s, r) => !!calls.push(`cast pose ${w} ${s} ${r}`),
    lookAt: (w) => !!calls.push(`cast look ${w}`),
    face: (w, f) => !!calls.push(`cast face ${w} ${f}`),
    remove: (w) => !!calls.push(`cast remove ${w}`),
    prop: (id, k) => !!calls.push(`prop ${id} ${k}`),
    hideProp: (id) => !!calls.push(`hide ${id}`),
    human: (w, a, an) => !!calls.push(`human ${w} ${a} ${an}`),
    act: (w, a) => !!calls.push(`act ${w} ${a?.state}`),
    step: () => undefined,
    clear: () => void calls.push('cast clear'),
  };
  const host: CutsceneHost = {
    bus,
    regionId: () => region,
    regionExists: () => true,
    loadRegion: async (id, o) => {
      calls.push(`load ${id} ${JSON.stringify(o)}`);
      region = id;
      return true;
    },
    painted: async () => void calls.push('painted'),
    followPose: (o) => {
      calls.push(`follow ${JSON.stringify(o)}`);
      return { pos: [0, 0.3, 1], target: [0, 0.2, 0.7], fov: 60 };
    },
    anchor: (n) => (n === 'a' || n === 'b' ? { pos: [1, 0, 1], yaw: 0 } : null),
    probe: () => ({ inside: false, lineBlocked: false, hit: null }),
    setCamera: (p, o) => void calls.push(p ? `cam ${p.pos.map((n) => n.toFixed(2)).join(',')} tilt ${o?.tilt ?? 1}` : 'cam off'),
    player: {
      feet: () => [0, 0, 0],
      place: (a) => !!calls.push(`place ${a}`),
      pose: (s) => !!calls.push(`pose ${s}`),
      lookAt: () => undefined,
      equip: (slot, id, keep) => !!calls.push(`equip ${slot} ${id} ${keep === true}`),
      moveYaw: () => 0,
      face: (f) => !!calls.push(`face ${f}`),
    },
    cast,
    input: { mute: () => undefined, script: () => undefined, confirmDown: () => confirm.down },
    dialogue: { play: async () => true, playLines: async () => true, stop: () => undefined, active: false, currentId: null },
    linesFor: async () => [],
    chapterCard: async (n, k, o) => void calls.push(`card ${n} ${k} last ${o?.last}`),
    view: { show: () => undefined, hide: () => undefined, setBars: () => undefined, setFade: (a) => void (a >= 1 && calls.push('black')), setStill: () => undefined, setSkip: () => undefined },
    hud: () => undefined,
    imageUrl: () => null,
  };
  return { host, calls };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const run = (p: CutscenePlayer, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    p.step(1 / 60);
    p.frame(1, 1 / 60);
  }
};

const DEF: CutsceneDef = {
  id: 'F',
  region: 'den',
  freeRegions: true,
  variant: { time: 'night' },
  shots: [
    { id: 's1', place: { region: 'den', anchor: 'a' }, duration: 2, actors: [{ who: 'tetsu', do: 'place', anchor: 'a' }, { who: 'cup', do: 'prop', prop: 'thimble', at: [1, 0, 1] }, { who: 'tetsu', do: 'pose', rear: true, state: 'idle', t: 1 }] },
    { id: 's2', place: { region: 'den', anchor: 'a' }, duration: 2, actors: [{ who: 'haru', do: 'equip', slot: 'neck', cosmetic: 'chain', keep: true, t: 1.5 }] },
    { id: 's3', place: { region: 'shotengai', anchor: 'b', variant: { weather: 'rain' } }, duration: 2, actors: [{ who: 'mori', do: 'human', archetype: 'mori', anchor: 'b' }, { who: 'mori', do: 'act', act: { state: 'reach' }, t: 0.5 }] },
    { id: 's4', place: { region: 'den', anchor: 'a' }, duration: 2, camera: { from: { follow: true, back: 0.3 }, to: { follow: true, subtitle: true } }, handover: true, actors: [{ who: 'haru', do: 'place', anchor: 'a' }, { who: 'haru', do: 'face', face: 'sleepy' }] },
  ],
  cards: [
    { id: 'k1', after: 's4', chapter: 1, kind: 'complete' },
    { id: 'k2', after: 'k1', chapter: 2, kind: 'start' },
  ],
};

describe('CutscenePlayer cast, loads, follow framing and skips (P2-121, P2-035)', () => {
  it('drives the cast, loads another region behind a black dip with its look, frames the follow camera and shows both cards', async () => {
    const { host, calls } = rig();
    const p = new CutscenePlayer(host);
    let result: unknown = null;
    void p.play(parseCutscene(DEF) as CutsceneDef).then((r) => (result = r));
    await flush();
    expect(calls).toContain('warm tetsu');
    expect(calls).toContain('cast place tetsu 1,0,1 0.00');
    expect(calls).toContain('prop cup thimble');
    run(p, 1.2);
    expect(calls).toContain('cast pose tetsu idle true');
    run(p, 3.0);
    expect(calls).toContain('equip neck chain true');
    await flush();
    const load = calls.findIndex((c) => c.startsWith('load shotengai'));
    expect(calls[load]).toBe('load shotengai {"variant":{"weather":"rain"},"free":true}');
    expect(calls.slice(0, load)).toContain('cast clear'); // the cast goes before its region does
    expect(calls.slice(0, load)).toContain('painted'); // the black is on screen first
    await flush();
    run(p, 0.6);
    expect(calls).toContain('human mori mori b');
    expect(calls).toContain('act mori reach');
    run(p, 1.6);
    await flush();
    expect(calls).toContain('follow {"subtitle":true}');
    expect(calls).toContain('face sleepy');
    run(p, 2.2);
    await flush();
    run(p, 0.1);
    await flush();
    expect(calls.filter((c) => c.startsWith('card'))).toEqual(['card 1 complete last false', 'card 2 start last true']);
    expect(p.playing).toBe(false);
    expect(result).toEqual({ id: 'F', skipped: false });
    expect(calls.at(-1)).toBe('cam off');
  });

  it('a skip jumps to the cards (the chain still kept); stop() ends at once with no card', async () => {
    const confirm = { down: false };
    const { host, calls } = rig(confirm);
    const p = new CutscenePlayer(host);
    let result: unknown = null;
    void p.play(parseCutscene(DEF) as CutsceneDef).then((r) => (result = r));
    await flush();
    run(p, 0.2);
    confirm.down = true;
    run(p, 1.1);
    await flush();
    expect(calls).toContain('equip neck chain true');
    expect(calls.some((c) => c.startsWith('load'))).toBe(false); // no region is loaded for shots left out
    run(p, 0.1);
    await flush();
    run(p, 0.1);
    await flush();
    expect(calls.filter((c) => c.startsWith('card'))).toEqual(['card 1 complete last false', 'card 2 start last true']);
    expect(result).toEqual({ id: 'F', skipped: true });

    const r2 = rig();
    const p2 = new CutscenePlayer(r2.host);
    let res2: unknown = null;
    void p2.play(parseCutscene(DEF) as CutsceneDef).then((r) => (res2 = r));
    await flush();
    p2.stop();
    await flush();
    expect(r2.calls.some((c) => c.startsWith('card'))).toBe(false);
    expect(res2).toEqual({ id: 'F', skipped: true });
  });
});

describe('CutscenePlayer look ahead (P7-258)', () => {
  it("builds the next shot's region 1.5 s (or 30% of a short shot) into the shot before it, with the cut's look, and waits for it under the black", async () => {
    const { host, calls } = rig();
    let release: (v: boolean) => void = () => undefined;
    host.preloadRegion = (id, o) => {
      calls.push(`ahead ${id} ${JSON.stringify(o)}`);
      return new Promise<boolean>((r) => (release = r));
    };
    host.dropPreloaded = () => void calls.push('drop ahead');
    const p = new CutscenePlayer(host);
    void p.play(parseCutscene(DEF) as CutsceneDef);
    await flush();
    run(p, 2.5); // s1 (same region next) asks nothing; s2 (a 2 s shot: it asks at 30%, 0.6 s) is 0.5 s in
    expect(calls.some((c) => c.startsWith('ahead'))).toBe(false);
    run(p, 0.2); // s2 at 0.7 s: s3 plays in the shotengai
    expect(calls.filter((c) => c.startsWith('ahead'))).toEqual(['ahead shotengai {"variant":{"weather":"rain"},"free":true}']);
    run(p, 1.4); // the cut: the black is up, the load waits for the look ahead
    await flush();
    expect(calls).toContain('painted');
    expect(calls.some((c) => c.startsWith('load shotengai'))).toBe(false);
    release(true);
    await flush();
    expect(calls.some((c) => c.startsWith('load shotengai'))).toBe(true);
    // s3 asks for the den (s4) once it is a second in; each region once.
    await flush();
    run(p, 1.2);
    expect(calls.filter((c) => c.startsWith('ahead den'))).toHaveLength(1);
    release(true);
    for (let i = 0; i < 40 && p.playing; i++) {
      run(p, 0.2);
      await flush();
    }
    expect(p.playing).toBe(false);
    expect(calls).not.toContain('drop ahead'); // both were used: nothing left to drop at the end
  });

  it('a skip drops the look ahead; no host support keeps the old load', async () => {
    const confirm = { down: false };
    const { host, calls } = rig(confirm);
    host.preloadRegion = async (id) => !!calls.push(`ahead ${id}`);
    host.dropPreloaded = () => void calls.push('drop ahead');
    const p = new CutscenePlayer(host);
    void p.play(parseCutscene(DEF) as CutsceneDef);
    await flush();
    run(p, 3.2);
    expect(calls).toContain('ahead shotengai');
    confirm.down = true;
    run(p, 1.1);
    await flush();
    expect(calls).toContain('drop ahead');

    const r2 = rig();
    const p2 = new CutscenePlayer(r2.host);
    void p2.play(parseCutscene(DEF) as CutsceneDef);
    await flush();
    run(p2, 4.2);
    await flush();
    expect(r2.calls.some((c) => c.startsWith('load shotengai'))).toBe(true);
  });
});
