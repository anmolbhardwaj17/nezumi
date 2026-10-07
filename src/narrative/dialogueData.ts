import type { DialogueDef, DialogueFile } from './dialogue';

/** Dialogue files are bundled lazily: `src/data/dialogue/<mission>.json` (M01, M07, TEST ...). */
const FILES = import.meta.glob<DialogueFile>('../data/dialogue/*.json', { import: 'default' });

const registered = new Map<string, DialogueDef>();

/** Adds a dialogue at runtime (tests, scripted beats). */
export function registerDialogue(def: DialogueDef): void {
  registered.set(def.id, def);
}

/** The mission file a dialogue id lives in: "M07_intro" is in M07.json. */
export const dialogueFileFor = (id: string): string => id.split('_')[0] ?? id;

/** Bark speakers that share one portrait and name (the writer numbers the pups). */
export const SPEAKER_ALIASES: Record<string, string> = { pup1: 'pup', pup2: 'pup', pup3: 'pup' };

const speakerOf = (s: string): string => SPEAKER_ALIASES[s] ?? s;

/** Parses a loaded file into defs (ignores malformed entries instead of throwing). Barks become one line dialogues under their own id. */
export function defsFromFile(file: unknown): DialogueDef[] {
  const out: DialogueDef[] = [];
  const f = file as Partial<DialogueFile> | null;
  const dialogues = f?.dialogues;
  if (typeof dialogues === 'object' && dialogues !== null) {
    for (const [id, d] of Object.entries(dialogues)) {
      if (!Array.isArray(d?.lines)) continue;
      const lines = d.lines.filter((l) => typeof l?.speaker === 'string' && typeof l?.text === 'string').map((l) => ({ ...l, speaker: speakerOf(l.speaker) }));
      out.push({ id, lines });
    }
  }
  if (Array.isArray(f?.barks)) {
    for (const b of f.barks) {
      if (typeof b?.id !== 'string' || typeof b.speaker !== 'string' || typeof b.text !== 'string') continue;
      const { id, trigger: _trigger, ...line } = b;
      out.push({ id, lines: [{ ...line, speaker: speakerOf(b.speaker) }] });
    }
  }
  return out;
}

/** trigger name to the dialogue ids it plays, in file order (dialogues first, then barks). */
export function triggersOf(file: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const f = file as Partial<DialogueFile> | null;
  for (const [id, trig] of Object.entries(f?.triggers ?? {})) (out[trig] ??= []).push(id);
  for (const b of Array.isArray(f?.barks) ? f.barks : []) if (typeof b?.trigger === 'string' && typeof b.id === 'string') (out[b.trigger] ??= []).push(b.id);
  return out;
}

/** Finds a dialogue by id; null when there is none (a mission can reference a line the writer has not delivered yet). */
export async function loadDialogue(id: string): Promise<DialogueDef | null> {
  const hit = registered.get(id);
  if (hit) return hit;
  const loader = FILES[`../data/dialogue/${dialogueFileFor(id)}.json`];
  if (!loader) return null;
  try {
    for (const d of defsFromFile(await loader())) registered.set(d.id, d);
  } catch {
    return null;
  }
  return registered.get(id) ?? null;
}
