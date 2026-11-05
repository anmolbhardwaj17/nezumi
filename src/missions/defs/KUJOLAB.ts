import type { MissionDef } from '../runtime/def';

/**
 * KUJOLAB (a debug mission, not part of the story, P6-016): the Kujo facility as a mission scene, so scenario kujo_look can prove
 * the region's music (a debug region plays none): the bed, the gas tension layer, the vault. M43 and M44 replace it as proof
 * once they are built. Night and clear; the scenario loads the storm with `loadRegion` for its sound.
 */
export const KUJOLAB_ID = 'KUJOLAB';

export const KUJOLAB_MISSION: MissionDef = {
  id: KUJOLAB_ID,
  title: 'Kujo Lab',
  regions: ['kujo_facility'],
  start: { region: 'kujo_facility', anchor: 'gas_chamber' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [{ id: 'reach_cages', type: 'reach', text: 'Reach the cage room', anchor: 'cage_room', region: 'kujo_facility', radius: 0.35 }],
  checkpoints: [],
  cheese: [],
  reward: 0,
};
