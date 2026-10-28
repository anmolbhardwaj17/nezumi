import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import type { CutsceneDef } from '../../narrative/cutscene';
import { judgeSpeaker, LOUD_SPEAKER_RANGE, nearestSpeaker, settleSpeaker, SPEAKER_RANGE, speakerIdsOf } from '../../narrative/speakers';
import { castWanted, leftSpot, MissionCastStage, type CastBody } from '../runtime/cast';
import { MISSION_DEFS } from '../defs/index';
import { auditFile, castIssues, cutsceneGaps, formatSpeakerTable, playersOf, type RawDialogueFile, type SpeakerRow } from './speakerAudit';

/**
 * P4-074 speaker audit: every in-world line of a playable mission has its speaker there (or is off screen by design), and
 * every mission cutscene line has its speaker on stage. `SPEAKER_AUDIT_OUT=<path>` also writes the markdown table (the
 * audit report docs/speaker_audit.md is made with `node harness/bin/speakeraudit.mjs`, which adds the runtime
 * evidence of `verify --mission` runs).
 */

const DIALOGUE = import.meta.glob<RawDialogueFile>('../../data/dialogue/*.json', { import: 'default', eager: true });
const CUTSCENES = import.meta.glob<CutsceneDef>('../../data/cutscenes/*.json', { import: 'default', eager: true });
const fileOf = (id: string): RawDialogueFile | undefined => DIALOGUE[`../../data/dialogue/${id}.json`];

/** The story missions that can be played (built defs M01 to M50). */
const PLAYABLE = Object.values(MISSION_DEFS).filter((d) => /^M\d\d$/.test(d.id));

/** Every line of every dialogue file by its id (a cutscene names lines by id). */
const LINES = new Map<string, { speaker?: string; offscreen?: unknown }>();
for (const f of Object.values(DIALOGUE)) {
  for (const d of Object.values(f.dialogues ?? {})) for (const l of d.lines ?? []) if (l.id) LINES.set(l.id, l);
  for (const b of f.barks ?? []) LINES.set(b.id, b);
}

describe('P4-074 speaker audit', () => {
  it('covers every playable mission (M01 to M30 built so far)', () => {
    expect(PLAYABLE.length).toBeGreaterThanOrEqual(19);
    for (const d of PLAYABLE) expect(fileOf(d.id), d.id).toBeDefined();
  });

  it('every in-world speaker of a playable mission is there, or the line is off screen by design', () => {
    const rows: SpeakerRow[] = [];
    const gaps: string[] = [];
    for (const def of PLAYABLE) {
      const r = auditFile(def.id, fileOf(def.id) ?? {}, playersOf(def));
      rows.push(...r.rows);
      gaps.push(...r.gaps, ...castIssues(def));
    }
    if (process.env['SPEAKER_AUDIT_OUT']) writeFileSync(process.env['SPEAKER_AUDIT_OUT'], `${formatSpeakerTable(rows)}\n`);
    expect(gaps).toEqual([]);
    expect(rows.filter((r) => r.inPerson > 0 && !r.how)).toEqual([]);
  });

  it('every line a mission cutscene plays is spoken by the player, an off screen voice, or someone on stage', () => {
    const gaps: string[] = [];
    for (const def of PLAYABLE) {
      for (const o of def.objectives) {
        if (o.type !== 'cutscene') continue;
        const cut = CUTSCENES[`../../data/cutscenes/${o.cutscene}.json`];
        if (!cut) continue;
        gaps.push(...cutsceneGaps(cut, playersOf(def), (id) => LINES.get(id) ?? null));
      }
    }
    expect(gaps).toEqual([]);
  });

  it('M07: Miso and Ginko stand at the nest for the walk home, and Ginko by the pipe for the brief', () => {
    const m = MISSION_DEFS['M07'];
    const at = (who: string, obj: string) => (m?.cast ?? []).filter((c) => c.who === who && castWanted(c, 'den', obj, false)).map((c) => c.at);
    expect(at('miso', 'm07_home')).toEqual(['cast_nest_a']);
    expect(at('ginko', 'm07_home')).toEqual(['cast_nest_b']);
    expect(at('ginko', 'm07_pipe')).toEqual(['cast_pipe']);
    expect(at('miso', 'm07_find')).toEqual([]);
  });
});

describe('P4-074 speaker presence (runtime half)', () => {
  const scene = new THREE.Scene();
  const rat = (name: string, pos: [number, number, number], tag?: string): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.name = name;
    if (tag) o.userData['speaker'] = tag;
    o.position.set(...pos);
    scene.add(o);
    return o;
  };
  rat('clan_miso', [1, 0, 0]);
  rat('escort_kobu', [0, 0, 3]);
  rat('guard:g1', [11, 0, 0], 'mori').userData['speakerRange'] = LOUD_SPEAKER_RANGE;
  rat('cat:shiro', [0, 0, -10]);
  const hidden = rat('cast_ginko', [0.5, 0, 0]);
  hidden.visible = false;
  scene.updateMatrixWorld(true);

  it('names actors by the speakers they draw', () => {
    expect(speakerIdsOf(scene.getObjectByName('cat:shiro') as THREE.Object3D)).toEqual(expect.arrayContaining(['shiro', 'white_cat']));
    const kit = new THREE.Object3D();
    kit.name = 'cat:m28_kit_shiro';
    expect(speakerIdsOf(kit)).toContain('kit_shiro');
  });

  it('finds the nearest drawn speaker within its voice range, never a hidden one', () => {
    expect(nearestSpeaker(scene, 'miso', [[0, 0, 0]])).toEqual({ dist: 1, range: SPEAKER_RANGE });
    expect(nearestSpeaker(scene, 'ginko', [[0, 0, 0]])).toBeNull();
    expect(nearestSpeaker(scene, 'mori', [[0, 0, 0]])?.range).toBe(LOUD_SPEAKER_RANGE);
    expect(nearestSpeaker(scene, 'white_cat', [[0, 0, 0]])).toEqual({ dist: 10, range: LOUD_SPEAKER_RANGE });
  });

  it('judges a line: the player and off screen voices pass, a speaker not in the scene fails', () => {
    const base = { dialogue: 'M07_end', players: ['haru'], hit: () => nearestSpeaker(scene, 'miso', [[0, 0, 0]]) };
    expect(judgeSpeaker({ ...base, speaker: 'haru' }).verdict).toBe('player');
    expect(judgeSpeaker({ ...base, speaker: 'ginko', offscreen: 'handler' }).verdict).toBe('handler');
    expect(judgeSpeaker({ ...base, speaker: 'miso' })).toEqual({ verdict: 'near', dist: 1 });
    expect(judgeSpeaker({ ...base, speaker: 'ginko', hit: () => nearestSpeaker(scene, 'ginko', [[0, 0, 0]]) }).verdict).toBe('absent');
    expect(judgeSpeaker({ ...base, speaker: 'kobu', hit: () => ({ dist: 9, range: SPEAKER_RANGE }) }).verdict).toBe('absent');
    expect(judgeSpeaker({ ...base, dialogue: 'CH1_bark_night_cook_alert', speaker: 'night_cook', hit: () => null }).verdict).toBe('bark');
  });

  it('P4-086: an in-person line marked away is near while its speaker is near, else that off screen voice, never absent', () => {
    expect(settleSpeaker(true, 'handler', false)).toBe('near');
    expect(settleSpeaker(false, 'handler', true)).toBe('handler');
    expect(settleSpeaker(false, undefined, true)).toBe('absent');
    expect(settleSpeaker(false, 'shouting', true)).toBe('absent');
    // P4-089: the away voice only once the rat has left the spot the stage stood the speaker on.
    expect(settleSpeaker(false, 'handler', false)).toBe('absent');
  });

  it('P4-089: the rat has left a cast spot only when the stage stood the speaker and the rat is in another region or far', () => {
    const spot = { region: 'den', at: [0, 0, 0] as [number, number, number] };
    expect(leftSpot(null, 'connector', [0, 0, 0], SPEAKER_RANGE)).toBe(false);
    expect(leftSpot(spot, 'connector', [0, 0, 0], SPEAKER_RANGE)).toBe(true);
    expect(leftSpot(spot, 'den', [3, 1, 0], SPEAKER_RANGE)).toBe(false);
    expect(leftSpot(spot, 'den', [SPEAKER_RANGE + 0.5, 0, 0], SPEAKER_RANGE)).toBe(true);
    expect(leftSpot(spot, 'den', null, SPEAKER_RANGE)).toBe(false);
    expect(leftSpot(spot, undefined, [20, 0, 0], SPEAKER_RANGE)).toBe(false);
  });

  it('the cast stage stands a rat only in its region and objectives, and takes it off on a cutscene or a load', () => {
    const added: string[] = [];
    let region = 'den';
    const body = (who: string): CastBody => ({ object: Object.assign(new THREE.Object3D(), { name: `clan_${who}` }), place: () => undefined, step: () => undefined, collider: () => ({ shape: 'box', pos: [0, 0, 0], half: [0.1, 0.1, 0.1] }), dispose: () => undefined });
    const stage = new MissionCastStage(
      {
        regionId: () => region,
        anchor: () => [0, 0, 0],
        playerFeet: () => [1, 0, 0],
        addObject: (o) => {
          added.push(o.name);
          return () => void added.splice(added.indexOf(o.name), 1);
        },
      },
      body,
    );
    stage.prepare('M07', MISSION_DEFS['M07']?.cast);
    stage.step(0.1, { current: 'm07_pipe', hidden: false, loading: false });
    expect(stage.onStage()).toEqual(['ginko']);
    stage.step(0.1, { current: 'm07_find', hidden: false, loading: false });
    expect(stage.onStage()).toEqual([]);
    stage.step(0.1, { current: 'm07_home', hidden: false, loading: false });
    expect(stage.onStage().sort()).toEqual(['ginko', 'miso']);
    stage.step(0.1, { current: 'm07_end', hidden: true, loading: false });
    expect(stage.onStage()).toEqual([]);
    stage.step(0.1, { current: 'm07_home', hidden: false, loading: false });
    region = 'ramen_kitchen';
    stage.step(0.1, { current: 'm07_home', hidden: false, loading: false });
    expect(stage.onStage()).toEqual([]);
    expect(added).toEqual([]);
    // P4-089: the stage remembers where Ginko stood after she is off, until the run forgets it.
    expect(stage.lastSpot('ginko')).toEqual({ region: 'den', at: [0, 0, 0] });
    expect(stage.lastSpot('kobu')).toBeNull();
    stage.forgetSpots();
    expect(stage.lastSpot('ginko')).toBeNull();
    stage.dispose();
  });
});
