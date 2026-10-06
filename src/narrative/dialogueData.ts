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

/** Parses a loaded file into defs (ignores malformed entries instead of throwing). */
export function defsFromFile(file: unknown): DialogueDef[] {
  const out: DialogueDef[] = [];
  const dialogues = (file as Partial<DialogueFile> | null)?.dialogues;
  if (typeof dialogues !== 'object' || dialogues === null) return out;
  for (const [id, d] of Object.entries(dialogues)) {
    if (!Array.isArray(d?.lines)) continue;
    const lines = d.lines.filter((l) => typeof l?.speaker === 'string' && typeof l?.text === 'string');
    out.push({ id, lines });
  }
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
