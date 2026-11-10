import { describe, expect, it } from 'vitest';
import { MISSION_DEFS } from '../defs/index';
import type { MissionDef } from '../runtime/def';
import { checkpointAnyOfErrors } from '../runtime/checkpoints';
import { validateObjectives } from '../runtime/graph';
import { firstWord, markerIssues, startRegion, stepPlace, textIssues } from './stepLint';

/** The playable missions (the trigger audit's list): every step of each is linted. */
const PLAYABLE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30', 'M31', 'M33', 'M35', 'M38', 'M40', 'M41', 'M43', 'M44', 'M46', 'M49', 'M50'] as const;

const defOf = (id: string): MissionDef => {
  const d = MISSION_DEFS[id];
  if (!d) throw new Error(`no mission def ${id}`);
  return d;
};

describe('P4-057 step lint: every step says what to do', () => {
  it('every step text and hint of the playable missions names the action (verb first, short, plain)', () => {
    const bad = PLAYABLE.flatMap((id) => textIssues(defOf(id))).map((i) => `${i.mission} ${i.objective} ${i.field}: ${i.problem}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('the rules catch what they are for (negative controls)', () => {
    const def = (o: Partial<MissionDef>): MissionDef => ({ id: 'X', title: 'X', regions: ['a', 'b'], start: { region: 'a', anchor: 's' }, objectives: [], checkpoints: [], cheese: [], reward: 0, ...o });
    const vague = def({ objectives: [{ id: 'x1', type: 'scripted', text: 'Head for the staff room, as usual', marker: 'door', region: 'a' }] });
    expect(textIssues(vague).map((i) => i.problem).join(' ')).toContain('as usual');
    const noVerb = def({ objectives: [{ id: 'x1', type: 'reach', text: 'Up to the shrine', hint: 'The ladder: climb its rail', anchor: 'shrine', region: 'a' }] });
    expect(textIssues(noVerb).map((i) => i.field)).toEqual(['text', 'hint']);
    const badTip = def({ objectives: [{ id: 'x1', type: 'reach', text: 'Go to the shrine', tip: 'Press {jump} twice', anchor: 'shrine', region: 'a' }] });
    expect(textIssues(badTip).map((i) => i.field)).toEqual(['tip']);
    // A wait with no place and no marker must say it waits.
    const placeless = def({ objectives: [{ id: 'x1', type: 'scripted', text: 'Go to Mori', region: 'a' }], spots: [{ objective: 'x1', region: 'a', radius: null, note: 'state' }] });
    expect(stepPlace(placeless, placeless.objectives[0] as never)).toBe('state');
    expect(textIssues(placeless).map((i) => i.problem).join(' ')).toContain('has no place');
    const dash = def({ objectives: [{ id: 'x1', type: 'talk', text: 'Listen to Ginko — now', dialogue: 'd', auto: true }] });
    expect(textIssues(dash).map((i) => i.problem).join(' ')).toContain('dash');
    const token = def({ objectives: [{ id: 'x1', type: 'reach', text: 'Hold {sneak} at the shrine', hint: 'Hold {sneak} at the shrine', anchor: 'shrine', region: 'a' }] });
    expect(textIssues(token).filter((i) => /\{token\}/.test(i.problem)).map((i) => i.field)).toEqual(['text']);
    expect(firstWord('{gadget} Throw the line')).toBe('{');
    expect(firstWord("Karasu's nest")).toBe('karasu');
  });

  it('the marker rules: a place with no marker, a missing anchor, a place in another region with no link to it', () => {
    const def: MissionDef = {
      id: 'X',
      title: 'X',
      regions: ['a', 'b'],
      start: { region: 'a', anchor: 's' },
      objectives: [
        { id: 'x1', type: 'collect', text: 'Take the capsule', item: 'capsule', region: 'a' },
        { id: 'x2', type: 'reach', text: 'Go to the door', anchor: 'door', region: 'a', after: ['x1'] },
        { id: 'x3', type: 'reach', text: 'Go to the yard', anchor: 'yard', region: 'b', after: ['x2'] },
        { id: 'x4', type: 'talk', text: 'Listen to Ginko', dialogue: 'd', auto: true, after: ['x3'] },
        { id: 'x5', type: 'reach', text: 'Go to the gate', anchor: 'gate', region: 'b', after: ['x4'] },
      ],
      checkpoints: [],
      cheese: [],
      reward: 0,
    };
    const regions = { a: { anchors: { s: 1, door: 1 }, links: [] }, b: { anchors: { yard: 1, gate: 1 }, links: [] } };
    expect(startRegion(def, def.objectives[4] as never)).toBe('b');
    const got = markerIssues(def, regions, new Set()).map((i) => `${i.objective}: ${i.problem}`);
    expect(got.some((g) => g.startsWith('x1: a step with a place'))).toBe(true);
    expect(got.some((g) => g.startsWith('x3: it starts in a'))).toBe(true);
    expect(markerIssues(def, { ...regions, a: { anchors: { s: 1, door: 1, b_link: 1 }, links: [{ to: 'b', via: 'b_link' }] } }, new Set(['x1']))).toEqual([]);
  });
});

describe('P5-015 either-order groups in every mission def', () => {
  it('every def validates, and no checkpoint names only part of an anyOf group', () => {
    const bad = Object.values(MISSION_DEFS).flatMap((d) => [...validateObjectives(d.objectives), ...checkpointAnyOfErrors(d.objectives, d.checkpoints)].map((e) => `${d.id}: ${e}`));
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('HEISTLAB lints clean and uses a group (the lab of the order choice)', () => {
    const d = defOf('HEISTLAB');
    expect(textIssues(d).map((i) => `${i.objective} ${i.field}: ${i.problem}`)).toEqual([]);
    expect(d.objectives.filter((n) => n.anyOf).length).toBe(2);
  });
});
