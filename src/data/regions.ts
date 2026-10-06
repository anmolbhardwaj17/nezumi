import regionsJson from '../../harness/data/regions.json';
import type { RegionLink } from '../world/region';

/** The design contract for one region (harness/data/regions.json): the anchors it must define and who it links to. */
export interface RegionDef {
  id: string;
  name: string;
  anchors: string[];
  links: RegionLink[];
  times: string[];
  weathers: string[];
  eras: string[];
}

interface RawRegion {
  id: string;
  name: string;
  anchors?: string[];
  links?: RegionLink[];
  times?: string[];
  weathers?: string[];
  eras?: string[];
}

export const REGION_DEFS: Record<string, RegionDef> = Object.fromEntries(
  (regionsJson.regions as RawRegion[]).map((r) => [
    r.id,
    { id: r.id, name: r.name, anchors: r.anchors ?? [], links: r.links ?? [], times: r.times ?? [], weathers: r.weathers ?? [], eras: r.eras ?? [] } satisfies RegionDef,
  ]),
);
