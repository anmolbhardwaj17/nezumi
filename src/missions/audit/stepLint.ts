import type { Vec3Tuple } from '../../core/events';
import type { MissionDef } from '../runtime/def';
import type { ObjectiveNode } from '../runtime/graph';
import { TIP_MAX } from '../runtime/stepHints';
import { withinAnchor } from '../runtime/triggers';

/**
 * P4-057 step lint (Anmol 2026-10-27: "steps 1, 2, 3 get confusing: where does a step start and end, what position am I in"):
 * every objective's text and hint name the action (verb first, short, plain), a step with a place has a marker in the region
 * the rat is in when it starts, and a step with no place says what to do instead ("Wait for Mori to give up"). Pure: the text
 * rules run on the defs alone (`stepLint.test.ts`); the marker rules need each region's anchors and links and what the
 * scripts set (`markerIssues`, run by the trigger audit test, which builds the regions).
 */

/** Imperative verbs a step text or hint may start with (lower case). "Back", "Up", "Out" and "Into" are not verbs here. */
export const STEP_VERBS: ReadonlySet<string> = new Set([
  // P6-051: what the teeth do, in plain words.
  'free',
  'chew',
  'bite',
  'ease',
  'aim', 'balance', 'beat', 'break', 'bring', 'carry', 'chase', 'climb', 'collect', 'cook', 'crawl', 'cross', 'deliver', 'dodge', 'drop', 'enter',
  'escape', 'face', 'fight', 'find', 'follow', 'gather', 'get', 'give', 'gnaw', 'go', 'hide', 'hold', 'hop', 'jump', 'keep', 'lead', 'leave',
  'listen', 'look', 'lose', 'lure', 'meet', 'open', 'pick', 'press', 'pull', 'push', 'rear', 'ride', 'run', 'save', 'set', 'slip',
  'sneak', 'sprint', 'squeeze', 'stand', 'stay', 'steal', 'stop', 'swim', 'swing', 'take', 'tap', 'throw', 'time', 'turn',
  'use', 'wait', 'walk', 'watch',
]);

/**
 * Verbs a step with no place starts with: it says the rat waits, listens, watches, hides or deals with someone, so nobody
 * looks for a spot that is not there.
 */
export const STATE_VERBS: ReadonlySet<string> = new Set(['wait', 'listen', 'watch', 'hide', 'stay', 'lose', 'escape', 'fight', 'beat', 'follow', 'keep', 'break', 'meet', 'gather', 'chase']);

/** Words that name no action ("Head for the staff room, as usual"). */
export const VAGUE = ['as usual', 'etc', 'somehow', 'and so on'] as const;

/** Longest step text and hint (characters): one or two lines of the tracker. */
export const TEXT_MAX = 90;
export const HINT_MAX = 90;

export interface StepIssue {
  mission: string;
  objective: string;
  field: 'text' | 'hint' | 'tip' | 'marker';
  problem: string;
}

/**
 * Where a step happens: `place` (a spot the rat walks to: a reach, a delivery, a pickup, a talk at someone, a script spot with
 * a radius), `state` (a scripted step judged by what happens: "until he gives up"), `none` (a talk that plays by itself, a
 * cutscene, a clock).
 */
export type StepPlace = 'place' | 'state' | 'none';

export function stepPlace(def: MissionDef, n: ObjectiveNode): StepPlace {
  switch (n.type) {
    case 'reach':
    case 'deliver':
    case 'collect':
    case 'cook':
      return 'place';
    case 'talk':
      return n.anchor && !n.auto ? 'place' : 'none';
    case 'scripted':
      return (def.spots ?? []).some((s) => s.objective === n.id && s.radius !== null) ? 'place' : 'state';
    default:
      return 'none';
  }
}

/** The first word of a text, lower case, without punctuation; `{` when it starts with a button token. */
export function firstWord(text: string): string {
  const t = text.trim();
  if (t.startsWith('{')) return '{';
  return (t.split(/[\s,.:;!?]+/)[0] ?? '').toLowerCase().replace(/[’']s$/, '');
}

/**
 * The text rules for one mission: the text starts with a verb (a step with no place and no marker with a waiting verb), the
 * hint starts with a verb or a button, both are short, plain (no em dash) and name an action (no "as usual").
 */
export function textIssues(def: MissionDef): StepIssue[] {
  const out: StepIssue[] = [];
  const bad = (n: ObjectiveNode, field: StepIssue['field'], problem: string): void => void out.push({ mission: def.id, objective: n.id, field, problem });
  for (const n of def.objectives) {
    const place = stepPlace(def, n);
    const w = firstWord(n.text);
    if (!STEP_VERBS.has(w)) bad(n, 'text', `"${n.text}" does not start with a verb`);
    else if (place !== 'place' && !n.marker && !STATE_VERBS.has(w)) bad(n, 'text', `"${n.text}" has no place: it should say what to do instead (Wait, Listen, Watch, Hide, Stay...)`);
    if (n.text.length > TEXT_MAX) bad(n, 'text', `"${n.text}" is ${n.text.length} characters (max ${TEXT_MAX})`);
    for (const [field, s] of [['text', n.text], ['hint', n.hint ?? '']] as const) {
      if (/[—–]/.test(s)) bad(n, field, `"${s}" has a dash`);
      // P6-026: the tracker's title is plain text: only the hint expands a {button} token (hud.ts), so one in the text shows raw.
      if (field === 'text' && /[{}]/.test(s)) bad(n, field, `"${s}" has a {token}: the HUD expands tokens only in the hint`);
      const low = s.toLowerCase();
      for (const v of VAGUE) if (new RegExp(`\\b${v}\\b`).test(low)) bad(n, field, `"${s}" says "${v}": name the action`);
    }
    if (n.hint !== undefined && n.hint !== '') {
      const h = firstWord(n.hint);
      if (h !== '{' && !STEP_VERBS.has(h)) bad(n, 'hint', `"${n.hint}" does not start with a verb or a button`);
      if (n.hint.length > HINT_MAX) bad(n, 'hint', `"${n.hint}" is ${n.hint.length} characters (max ${HINT_MAX})`);
    }
    // P6-002: a tip is one spoken line: subtitles draw no button glyphs.
    if (n.tip !== undefined) {
      if (n.tip.length > TIP_MAX) bad(n, 'tip', `"${n.tip}" is ${n.tip.length} characters (max ${TIP_MAX})`);
      if (/[{}—–]/.test(n.tip)) bad(n, 'tip', `"${n.tip}" has a token or a dash`);
    }
  }
  return out;
}

/** What the marker rules need from a built region. */
export interface MarkerRegion {
  anchors: Readonly<Record<string, unknown>>;
  links: ReadonlyArray<{ to: string; via: string }>;
}

/** The anchor the HUD marker points at for a step in its own region, or null when it has none (the script may set one). */
export function markerAnchor(n: ObjectiveNode): string | null {
  switch (n.type) {
    case 'reach':
      return n.anchor;
    case 'deliver':
      return n.marker ?? n.at;
    case 'talk':
      return n.anchor ?? n.marker ?? null;
    default:
      return n.marker ?? null;
  }
}

/**
 * The region the rat is in when a step starts: the region of the step(s) it comes after, else the mission's start region.
 * A step after a talk or a cutscene with no region of its own looks further back.
 */
export function startRegion(def: MissionDef, n: ObjectiveNode): string {
  const byId = new Map(def.objectives.map((o) => [o.id, o]));
  let cur: ObjectiveNode | undefined = n;
  for (let guard = 0; guard < 50 && cur; guard++) {
    const prev: ObjectiveNode | undefined = (cur.after ?? []).map((id) => byId.get(id)).find((o): o is ObjectiveNode => !!o);
    if (!prev) return def.start.region;
    if (prev.region) return prev.region;
    cur = prev;
  }
  return def.start.region;
}

/**
 * The marker rules for one mission: a step with a place has a marker (its own anchor, or one its script sets: `scriptMarked`
 * lists those step ids), the anchor exists in its region, and a step whose region is not the one the rat starts it in has a
 * link there with an anchor (the marker points at that link until the rat walks through).
 */
export function markerIssues(def: MissionDef, regions: Readonly<Record<string, MarkerRegion>>, scriptMarked: ReadonlySet<string>): StepIssue[] {
  const out: StepIssue[] = [];
  for (const n of def.objectives) {
    if (stepPlace(def, n) !== 'place') continue;
    const bad = (problem: string): void => void out.push({ mission: def.id, objective: n.id, field: 'marker', problem });
    const region = n.region ?? def.start.region;
    const anchor = markerAnchor(n);
    if (anchor === null) {
      if (!scriptMarked.has(n.id)) bad(`a step with a place in ${region} and no marker (no anchor, and its script sets none)`);
    } else if (!(anchor in (regions[region]?.anchors ?? {}))) bad(`its marker anchor ${anchor} is not in ${region}`);
    const from = startRegion(def, n);
    if (from !== region) {
      const reg = regions[from];
      const link = reg?.links.find((l) => l.to === region && l.via in reg.anchors);
      if (!link) bad(`it starts in ${from} and its place is in ${region}: ${from} has no link with an anchor to ${region} for the marker`);
    }
  }
  return out;
}

/** What the ring rule needs from a built region: its anchors as points. */
export interface RingRegion {
  anchors: Readonly<Record<string, Vec3Tuple>>;
}

/** One step's ring against the zone that completes it (`ringIssues`): `ok` false when the ring's centre does not complete it. */
export interface RingRow {
  mission: string;
  objective: string;
  marker: string;
  /** How the zone was read: `reach` (its own anchor and radius), `spot` (a declared spot's anchor and radius), `zone` (a test). */
  zone: 'reach' | 'spot' | 'zone';
  ok: boolean;
  problem?: string;
}

/**
 * P7-173 (Anmol 2026-11-10, M20 step 1: "standing in the ring nothing happens"): every reach or scripted step whose completing
 * place can be read from its def has its marker ring on that place: a rat standing in the middle of the ring completes it. A
 * reach's ring is its own anchor and radius (always true, the anchor must exist); a scripted step's ring is its def `marker`,
 * and its place is a declared spot (`MissionDef.spots`) with an anchor and a radius, or a spot's `zone` test. Steps judged by
 * state (no radius, no zone) and markers only a script sets are not readable here, so they are skipped (`rows` lists what was
 * checked). Pure: the trigger audit test builds the regions.
 */
export function ringIssues(def: MissionDef, regions: Readonly<Record<string, RingRegion>>): RingRow[] {
  const rows: RingRow[] = [];
  for (const n of def.objectives) {
    if (n.type === 'talk' || n.type === 'deliver' || n.type === 'cutscene' || n.type === 'timer') continue;
    const region = n.region ?? def.start.region;
    const anchors = regions[region]?.anchors ?? {};
    const marker = markerAnchor(n);
    if (marker === null) continue;
    const at = anchors[marker];
    const row = (zone: RingRow['zone'], ok: boolean, problem?: string): void => void rows.push({ mission: def.id, objective: n.id, marker, zone, ok, ...(problem ? { problem } : {}) });
    if (n.type === 'reach') {
      row('reach', !!at, at ? undefined : `its anchor ${marker} is not in ${region}`);
      continue;
    }
    const spots = (def.spots ?? []).filter((s) => s.objective === n.id && s.region === region);
    const circles = spots.filter((s) => s.at !== undefined && s.radius !== null);
    const tests = spots.filter((s) => s.zone !== undefined);
    if (circles.length === 0 && tests.length === 0) continue;
    if (!at) {
      row(tests.length > 0 ? 'zone' : 'spot', false, `its marker anchor ${marker} is not in ${region}`);
      continue;
    }
    const inCircle = circles.some((s) => {
      const c = anchors[s.at as string];
      return !!c && withinAnchor(at, c, s.radius as number);
    });
    const inTest = tests.some((s) => s.zone?.(at) === true);
    const where = `[${at.map((v) => v.toFixed(2)).join(', ')}]`;
    if (tests.length > 0) row('zone', inTest || inCircle, inTest || inCircle ? undefined : `its marker ${marker} at ${where} is outside the zone that completes it (${spots[0]?.note ?? ''})`);
    else row('spot', inCircle, inCircle ? undefined : `its marker ${marker} at ${where} is outside every spot radius that completes it (${circles.map((s) => `${s.at} ${s.radius} m`).join(', ')})`);
  }
  return rows;
}
