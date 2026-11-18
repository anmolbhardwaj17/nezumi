import { parseCutscene, type CutsceneDef, type ShotDef } from './cutscene';
import { registerDialogue } from './dialogueData';
import { inlineLinesOf } from './missionIntro';

/** Cutscene files are bundled lazily: `src/data/cutscenes/<id>.json` (CH1_intro, CH1_end, TEST_cut ...). */
const FILES = import.meta.glob<unknown>('../data/cutscenes/*.json', { import: 'default' });

const cache = new Map<string, CutsceneDef>();
/** P3-032: per id edits applied to the parsed file on every load (a mission's run picks the lines of its outcome). */
const edits = new Map<string, (def: CutsceneDef) => CutsceneDef>();

/**
 * P3-032: `loadCutscene(id)` returns `edit(file)` until the edit is taken off (null). M16's script swaps the flood scene's
 * count for Tetsu's "One bed is empty" when a pup was lost. The edit runs on each load, so it reads the run's state then.
 */
export function setCutsceneEdit(id: string, edit: ((def: CutsceneDef) => CutsceneDef) | null): void {
  if (edit) edits.set(id, edit);
  else edits.delete(id);
}

/** P6-026: debug, a framing check's negative control: this shot plays with this camera. */
const debugCameras = new Map<string, NonNullable<ShotDef['camera']>>();
export function setCutsceneCameraOverride(shot: string, camera: ShotDef['camera'] | null): void {
  if (camera) debugCameras.set(shot, camera);
  else debugCameras.delete(shot);
}

const withDebugCameras = (def: CutsceneDef): CutsceneDef => (debugCameras.size ? { ...def, shots: def.shots.map((s) => { const camera = debugCameras.get(s.id); return camera ? { ...s, camera } : s; }) } : def);
const edited = (def: CutsceneDef): CutsceneDef => withDebugCameras(edits.get(def.id)?.(def) ?? def);

/** Ids of every cutscene file. */
export const cutsceneIds = (): string[] => Object.keys(FILES).map((k) => k.replace(/^.*\/([^/]+)\.json$/, '$1'));

/** True when a cutscene file with this id exists (it may still fail to parse). */
export const hasCutscene = (id: string): boolean => `../data/cutscenes/${id}.json` in FILES;

/** Loads and parses a cutscene by id; null when there is no such file or it is not a cutscene. */
export async function loadCutscene(id: string): Promise<CutsceneDef | null> {
  const hit = cache.get(id);
  if (hit) return edited(hit);
  const loader = FILES[`../data/cutscenes/${id}.json`];
  if (!loader) return null;
  try {
    const raw = await loader();
    const def = parseCutscene(raw);
    if (def) cache.set(id, def);
    // P7-354: an intro file writes its lines inline (`lines` at its top, ids = voice ids): the shots find them by id.
    const inline = def ? inlineLinesOf(raw) : [];
    if (inline.length > 0) registerDialogue({ id: `${id}#lines`, lines: inline });
    return def ? edited(def) : null;
  } catch {
    return null;
  }
}
