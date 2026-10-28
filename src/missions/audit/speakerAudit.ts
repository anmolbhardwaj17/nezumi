import { isOffscreenWhy } from '../../narrative/speakers';
import type { CutsceneDef } from '../../narrative/cutscene';
import type { MissionDef } from '../runtime/def';

/**
 * P4-074 speaker audit (static half; the runtime half is `MissionRuntime.onSpeaker`, every played line's speaker near). For a
 * playable mission: every line of its dialogue file is the player's, marked off screen by design (`offscreen`), or spoken by
 * someone the file's `cast` says is there; every `MissionDef.cast` rat stands during real objectives of the mission; every
 * line a mission cutscene plays is spoken by the player, an off screen voice or someone that cutscene puts on stage.
 */

interface RawLine {
  id?: string;
  speaker?: string;
  offscreen?: unknown;
  away?: unknown;
}

export interface RawDialogueFile {
  cast?: Record<string, string>;
  dialogues?: Record<string, { lines?: RawLine[] }>;
  barks?: Array<RawLine & { id: string }>;
}

/** The writers number the pups (`pup1` ...); one speaker for the audit. */
export const speakerKey = (s: string): string => (/^pup\d*$/.test(s) ? 'pup' : s);

/** Who the player is in a mission (Haru, or young Tetsu in a flashback, `MissionDef.playAs`). */
export const playersOf = (def: Pick<MissionDef, 'playAs'>): string[] => ['haru', ...(def.playAs ? [def.playAs] : [])];

export interface SpeakerRow {
  mission: string;
  speaker: string;
  /** Lines said in person (the speaker must be drawn near: the runtime check). */
  inPerson: number;
  /** Lines off screen by design, by reason. */
  offscreen: Record<string, number>;
  /** How the speaker is there (the file's `cast` note), or null. */
  how: string | null;
}

/** Rows of one mission file, and its gaps (a line with no off screen mark whose speaker the cast does not list ...). */
export function auditFile(mission: string, file: RawDialogueFile, players: readonly string[]): { rows: SpeakerRow[]; gaps: string[] } {
  const rows = new Map<string, SpeakerRow>();
  const gaps: string[] = [];
  const cast = file.cast ?? {};
  const lines: RawLine[] = [...Object.values(file.dialogues ?? {}).flatMap((d) => d.lines ?? []), ...(file.barks ?? [])];
  for (const l of lines) {
    if (typeof l.speaker !== 'string') continue;
    const who = speakerKey(l.speaker);
    if (players.includes(who)) continue;
    const row = rows.get(who) ?? { mission, speaker: who, inPerson: 0, offscreen: {}, how: cast[who] ?? null };
    rows.set(who, row);
    if (l.offscreen !== undefined) {
      if (!isOffscreenWhy(l.offscreen)) gaps.push(`${mission} ${l.id}: offscreen "${String(l.offscreen)}" is no known reason`);
      else row.offscreen[l.offscreen] = (row.offscreen[l.offscreen] ?? 0) + 1;
      continue;
    }
    row.inPerson++;
    // P4-086: an in-person line's `away` voice (once the rat left its speaker) must be a known off screen reason.
    if (l.away !== undefined && !isOffscreenWhy(l.away)) gaps.push(`${mission} ${l.id}: away "${String(l.away)}" is no known reason`);
    if (!cast[who]) gaps.push(`${mission} ${l.id}: ${who} speaks in person but the file's cast does not say how ${who} is there (add a cast note, or mark the line offscreen)`);
  }
  for (const who of Object.keys(cast)) if (!rows.get(who)?.inPerson) gaps.push(`${mission}: cast lists ${who}, who says no line in person`);
  return { rows: [...rows.values()], gaps };
}

/** `MissionDef.cast` entries that cannot stand: an unknown region, an objective the mission does not have. */
export function castIssues(def: MissionDef): string[] {
  const out: string[] = [];
  const objectives = new Set(def.objectives.map((o) => o.id));
  for (const c of def.cast ?? []) {
    if (!def.regions.includes(c.region)) out.push(`${def.id} cast ${c.who}: region ${c.region} is not one of the mission's`);
    for (const o of c.during ?? []) if (!objectives.has(o)) out.push(`${def.id} cast ${c.who}: no objective ${o}`);
    if (Array.isArray(c.at) && !c.at.every(Number.isFinite)) out.push(`${def.id} cast ${c.who}: bad point`);
  }
  return out;
}

/** Cast names a cutscene puts on stage by speaker id (its rats, humans, staged actors; `kitten` is young Shiro). */
const STAGED_AS: Record<string, string> = { kitten: 'kit_shiro', player: 'player' };

/**
 * Lines of a mission cutscene whose speaker the scene never put on stage up to that shot (the player, an off screen line
 * and a painted still pass). `speakerOf` looks a line id up in the dialogue files.
 */
export function cutsceneGaps(def: CutsceneDef, players: readonly string[], speakerOf: (line: string) => RawLine | null): string[] {
  const out: string[] = [];
  const staged = new Set<string>(players);
  for (const s of def.shots) {
    for (const a of s.actors ?? []) {
      if (a.do === 'place' || a.do === 'human' || a.do === 'stage' || a.do === 'walk') {
        const who = speakerKey(a.who.toLowerCase());
        staged.add(STAGED_AS[who] ?? who);
        if (a.do === 'human' && a.archetype) staged.add(a.archetype);
      }
    }
    if (s.place?.image) continue;
    for (const id of s.lines ?? []) {
      const l = speakerOf(id);
      if (!l || typeof l.speaker !== 'string') {
        out.push(`${def.id} ${s.id}: line ${id} not found`);
        continue;
      }
      const who = speakerKey(l.speaker);
      if (l.offscreen !== undefined || staged.has(who)) continue;
      out.push(`${def.id} ${s.id}: ${id} is spoken by ${who}, who is not on stage`);
    }
  }
  return out;
}

/** The markdown table of the audit rows (docs/speaker_audit.md). */
export function formatSpeakerTable(rows: readonly SpeakerRow[]): string {
  const head = '| Mission | Speaker | In person | Off screen by design | How they are there | Present |\n|---|---|---|---|---|---|';
  const body = rows.map((r) => {
    const off = Object.entries(r.offscreen).map(([k, n]) => `${k} ${n}`).join(', ') || '-';
    const present = r.inPerson === 0 ? 'n/a (off screen only)' : r.how ? 'yes' : 'NO';
    return `| ${r.mission} | ${r.speaker} | ${r.inPerson} | ${off} | ${r.how ?? '-'} | ${present} |`;
  });
  return [head, ...body].join('\n');
}
