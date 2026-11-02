import type { MissionDef, MissionScript, MissionScriptHost } from '../runtime/def';

/**
 * CATLURELAB (a debug mission, not part of the story, P5-022): the food lure and the hired market cat in shiro_lab at night.
 * The market cat lurks north of the middle gap (`lure_lurk`); when Haru sets off from `lure_start` (0.5 m) the script pulls
 * the ambush trigger (`cat:ambush`) and the cat runs to its post in the gap (`lure_post`), facing south. The goal is behind it
 * (`lure_goal`). Two fish scraps are lent: one thrown south west of the post takes the cat off the gap to eat, facing away,
 * and Haru slips through behind it; without it the cat sees Haru at the gap and pounces (the caught flow). Shiro's walker
 * (the region's) is taken out. It exists so scenario cat_lure_lab runs the real caught flow and the M38 pattern (P5-024):
 * fish scraps granted by the def, the cat spawned by the script at anchors, the trigger from the script.
 */
export const CATLURELAB_ID = 'CATLURELAB';

/** The script: the market cat at its anchors on the first step in shiro_lab, the ambush when Haru has moved 0.5 m. */
export function createCatLureLabScript(host: MissionScriptHost): MissionScript {
  let spawned = false;
  let sprung = false;
  let from: [number, number, number] | null = null;
  return {
    step(): void {
      if (host.region() !== 'shiro_lab') return;
      if (!spawned) {
        spawned = host.marketCat?.({ op: 'spawn', post: 'lure_post', lurk: 'lure_lurk' }) ?? false;
        from = host.feet();
        return;
      }
      if (sprung) return;
      const f = host.feet();
      if (!f || !from) return;
      if (Math.hypot(f[0] - from[0], f[2] - from[2]) < 0.5) return;
      sprung = true;
      host.marketCat?.({ op: 'ambush' });
    },
    dispose(): void {},
  };
}

export const CATLURELAB_MISSION: MissionDef = {
  id: CATLURELAB_ID,
  title: 'Cat Lure Lab',
  regions: ['shiro_lab'],
  start: { region: 'shiro_lab', anchor: 'lure_start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [{ id: 'slip_past', type: 'reach', text: 'Slip past the market cat', anchor: 'lure_goal', region: 'shiro_lab', radius: 0.35 }],
  checkpoints: [],
  cheese: [],
  reward: 0,
  throwable: 'fish_scrap',
  removeActors: ['shiro'],
  runtimeActors: { shiro_lab: { cats: ['market'] } },
  script: createCatLureLabScript,
};
