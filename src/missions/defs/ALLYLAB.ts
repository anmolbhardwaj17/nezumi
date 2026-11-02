import type { MissionDef, MissionScript, MissionScriptHost } from '../runtime/def';

/**
 * ALLYLAB (a debug mission, not part of the story, P5-023): Ginko's commands in ally_lab at night. On the first step in the
 * region the script puts Ginko at `ally_ginko` behind Haru with her commands on (`MissionScriptHost.ally` spawn: the M38
 * pattern, P5-024). The attendant paces the lit aisle in front of the drain hole (`ally_goal`); Ginko sent to rattle the cans
 * in the dark nook draws him off, and Haru slips along the east lane to the hole. A guard's catch of Ginko, or her last pip,
 * fails the run ("Ginko is hurt", the caught flow). It exists so scenario ally_lab runs the real flow.
 */
export const ALLYLAB_ID = 'ALLYLAB';

export function createAllyLabScript(host: MissionScriptHost): MissionScript {
  let spawned = false;
  return {
    step(): void {
      if (host.region() !== 'ally_lab' || spawned) return;
      spawned = host.ally?.({ op: 'spawn', anchor: 'ally_ginko' }) ?? false;
    },
    dispose(): void {},
  };
}

export const ALLYLAB_MISSION: MissionDef = {
  id: ALLYLAB_ID,
  title: 'Ally Lab',
  regions: ['ally_lab'],
  start: { region: 'ally_lab', anchor: 'ally_start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [{ id: 'slip_past', type: 'reach', text: 'Reach the drain hole past the attendant', anchor: 'ally_goal', region: 'ally_lab', radius: 0.35 }],
  checkpoints: [],
  cheese: [],
  reward: 0,
  script: createAllyLabScript,
};
