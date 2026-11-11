import type { Object3D } from 'three';
import type { EventBus, GameEvents } from '../core/events';
import type { CutsceneDef } from '../narrative/cutscene';
import { setCutsceneEdit } from '../narrative/cutsceneData';

/**
 * P7-190: a core mission's outro (`src/data/cutscenes/<Mxx>_outro.json`, written in P7-189) is the mission's last objective
 * (a `cutscene` node), in place of the old end talk. The file holds the default lines of the end talk; a mission whose end talk
 * is composed per run (M01's quiet praise, M05's recipe, M11's fast line, M17's bandana, M18's no fall line and hachimaki)
 * hands the run's composed line ids to `setOutroLines`, and the outro plays exactly those.
 */
export const outroId = (mission: string): string => `${mission}_outro`;

/**
 * Pure: the outro with `lines` (the run's end talk, in order) spread over its shots. A line the file already places keeps
 * its shot; a new line joins the shot of the line before it (or the first shot that has lines when it leads); a file line not
 * in `lines` is dropped. Lines never go to a shot that had none (the silent closing shot stays silent). Shot order and the
 * line order are kept, so a line never plays before one that comes earlier in `lines`.
 */
export function outroWithLines(def: CutsceneDef, lines: readonly string[]): CutsceneDef {
  const home = new Map<string, number>();
  def.shots.forEach((s, i) => (s.lines ?? []).forEach((l) => home.set(l, i)));
  const talking = def.shots.map((s, i) => ((s.lines ?? []).length > 0 ? i : -1)).filter((i) => i >= 0);
  if (!talking.length) return def;
  const out: string[][] = def.shots.map(() => []);
  let at = talking[0] ?? 0;
  for (const l of lines) {
    const h = home.get(l);
    if (h !== undefined && h >= at) at = h;
    out[at]?.push(l);
  }
  return { ...def, shots: def.shots.map((s, i) => (talking.includes(i) ? { ...s, lines: out[i] ?? [] } : s)) };
}

/** Hands a composed end talk's line ids to mission `mission`'s outro and returns the talk (wraps `registerDialogue(compose...)`). */
export function outroFor<T extends { lines: readonly { id?: string }[] }>(mission: string, talk: T): T {
  setOutroLines(mission, talk.lines.map((l) => l.id).filter((id): id is string => typeof id === 'string'));
  return talk;
}

/** Sets (or with null clears) the run's lines for mission `mission`'s outro: read on each load of the outro file. */
export function setOutroLines(mission: string, lines: readonly string[] | null): void {
  const id = outroId(mission);
  if (!lines) return setCutsceneEdit(id, null);
  const keep = [...lines];
  setCutsceneEdit(id, (def) => outroWithLines(def, keep));
}

/**
 * A mission script's own stand-in for a cast rat (M05 and M18's `DenkiActor`) steps out while the outro plays: the outro's
 * cutscene cast draws that rat, so two would stand. Returns the listeners' off.
 */
export function hideDuringOutro(bus: EventBus<GameEvents>, mission: string, object: Object3D): () => void {
  const id = outroId(mission);
  const offs = [
    bus.on('cutscene:start', (e) => {
      if (e.id === id) object.visible = false;
    }),
    bus.on('cutscene:end', (e) => {
      if (e.id === id) object.visible = true;
    }),
  ];
  return () => {
    for (const off of offs) off();
    object.visible = true;
  };
}
