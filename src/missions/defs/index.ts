import missionsJson from '../../../harness/data/missions.json';
import type { MissionDef } from '../runtime/def';
import { CAPSULE_MISSION } from './CAPSULE';
import { CATLAB_MISSION } from './CATLAB';
import { CUT_MISSION } from './CUT';
import { FIGHTLAB_MISSION } from './FIGHTLAB';
import { FLASHBACK_MISSION } from './FLASHBACK';
import { HEISTLAB_MISSION } from './HEISTLAB';
import { LAB_MISSION } from './LAB';
import { M01_MISSION } from './M01';
import { M02_MISSION } from './M02';
import { M04_MISSION } from './M04';
import { M05_MISSION } from './M05';
import { M07_MISSION } from './M07';
import { M09_MISSION } from './M09';
import { M10_MISSION } from './M10';
import { M11_MISSION } from './M11';
import { M16_MISSION } from './M16';
import { M17_MISSION } from './M17';
import { M18_MISSION } from './M18';
import { M20_MISSION } from './M20';
import { M22_MISSION } from './M22';
import { M23_MISSION } from './M23';
import { M24_MISSION } from './M24';
import { M26_MISSION } from './M26';
import { M27_MISSION } from './M27';
import { M28_MISSION } from './M28';
import { M30_MISSION } from './M30';
import { M31_MISSION } from './M31';
import { M33_MISSION } from './M33';
import { M35_MISSION } from './M35';
import { M38_MISSION } from './M38';
import { M40_MISSION } from './M40';
import { M41_MISSION } from './M41';
import { M43_MISSION } from './M43';
import { M44_MISSION } from './M44';
import { M46_MISSION } from './M46';
import { M49_MISSION } from './M49';
import { M50_MISSION } from './M50';
import { SHIELDLAB_MISSION } from './SHIELDLAB';
import { SHIROLAB_MISSION } from './SHIROLAB';
import { CATLURELAB_MISSION } from './CATLURELAB';
import { ALLYLAB_MISSION } from './ALLYLAB';
import { TEST_MISSION } from './TEST';

/**
 * Runtime mission defs by id. Each story mission adds `Mxx.ts` here when it is built (P1-010 onwards); the design
 * contract for every id stays in harness/data/missions.json.
 */
export const MISSION_DEFS: Record<string, MissionDef> = {
  [TEST_MISSION.id]: TEST_MISSION,
  [LAB_MISSION.id]: LAB_MISSION,
  [CUT_MISSION.id]: CUT_MISSION,
  [CAPSULE_MISSION.id]: CAPSULE_MISSION,
  [CATLAB_MISSION.id]: CATLAB_MISSION,
  [FIGHTLAB_MISSION.id]: FIGHTLAB_MISSION,
  [FLASHBACK_MISSION.id]: FLASHBACK_MISSION,
  [SHIELDLAB_MISSION.id]: SHIELDLAB_MISSION,
  [SHIROLAB_MISSION.id]: SHIROLAB_MISSION,
  [CATLURELAB_MISSION.id]: CATLURELAB_MISSION,
  [ALLYLAB_MISSION.id]: ALLYLAB_MISSION,
  [HEISTLAB_MISSION.id]: HEISTLAB_MISSION,
  [M01_MISSION.id]: M01_MISSION,
  [M02_MISSION.id]: M02_MISSION,
  [M04_MISSION.id]: M04_MISSION,
  [M05_MISSION.id]: M05_MISSION,
  [M07_MISSION.id]: M07_MISSION,
  [M09_MISSION.id]: M09_MISSION,
  [M10_MISSION.id]: M10_MISSION,
  [M11_MISSION.id]: M11_MISSION,
  [M16_MISSION.id]: M16_MISSION,
  [M17_MISSION.id]: M17_MISSION,
  [M18_MISSION.id]: M18_MISSION,
  [M20_MISSION.id]: M20_MISSION,
  [M22_MISSION.id]: M22_MISSION,
  [M23_MISSION.id]: M23_MISSION,
  [M24_MISSION.id]: M24_MISSION,
  [M26_MISSION.id]: M26_MISSION,
  [M27_MISSION.id]: M27_MISSION,
  [M28_MISSION.id]: M28_MISSION,
  [M30_MISSION.id]: M30_MISSION,
  [M31_MISSION.id]: M31_MISSION,
  [M33_MISSION.id]: M33_MISSION,
  [M35_MISSION.id]: M35_MISSION,
  [M38_MISSION.id]: M38_MISSION,
  [M40_MISSION.id]: M40_MISSION,
  [M41_MISSION.id]: M41_MISSION,
  [M43_MISSION.id]: M43_MISSION,
  [M44_MISSION.id]: M44_MISSION,
  [M46_MISSION.id]: M46_MISSION,
  [M49_MISSION.id]: M49_MISSION,
  [M50_MISSION.id]: M50_MISSION,
};

export const getMissionDef = (id: string): MissionDef | undefined => MISSION_DEFS[id];

interface RawMission {
  id: string;
  title: string;
  time: string;
  weather: string;
  era: string;
  play_as?: string;
  reward?: { cheese?: number };
}

/**
 * The look, title, reward and player rat (`play_as`, P4-010) missions.json names for a mission (undefined for ids that are
 * not story missions).
 */
export function missionDesign(id: string): { title: string; variant: Record<string, string>; reward: number; playAs?: string } | undefined {
  const m = (missionsJson.missions as RawMission[]).find((x) => x.id === id);
  if (!m) return undefined;
  return { title: m.title, variant: { time: m.time, weather: m.weather, era: m.era }, reward: m.reward?.cheese ?? 0, ...(m.play_as ? { playAs: m.play_as } : {}) };
}
