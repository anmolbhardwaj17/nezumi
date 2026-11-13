import { Image_IDS, type ImageId } from '../../assets/ids.generated';

const IMAGE_IDS: ReadonlySet<string> = new Set(Image_IDS);

/**
 * Dialogue speakers whose portrait id is not `portrait_<speaker>` or `portrait_human_<speaker>` (P2-116). Only speakers
 * that are clearly the same person or archetype as the painted portrait: a generic speaker ("staff", "crowd") gets none.
 */
export const PORTRAIT_ALIASES: Readonly<Record<string, ImageId>> = {
  drunk: 'portrait_human_drunk_salaryman',
  maintenance_worker: 'portrait_human_maintenance',
  officer_bike: 'portrait_human_officer',
  officer_foot: 'portrait_human_officer',
  officer_shift: 'portrait_human_officer',
  officer_sleepy: 'portrait_human_officer',
  // P4-029: the white cat (M23 to M27, before Haru learns his name) is Shiro.
  white_cat: 'portrait_shiro',
};

/**
 * P7-215: a portrait for one line when the speaker has changed by then (a line id to image id). M50's ceremony: Ginko wears the
 * oyabun's tea-bag haori from the handover on (M50_250, 300, 340), Haru is wakagashira from the naming on (M50_280, 320). The
 * run's own lines of M50 (the handler's M50_350 to 380) come before the ceremony and keep their usual faces.
 */
export const LINE_PORTRAITS: Readonly<Record<string, ImageId>> = {
  M50_250: 'portrait_ginko_oyabun',
  M50_300: 'portrait_ginko_oyabun',
  M50_340: 'portrait_ginko_oyabun',
  M50_280: 'portrait_haru_wakagashira',
  M50_320: 'portrait_haru_wakagashira',
};

/** P6-017: the running mission's portrait variants (`MissionDef.portraits`), null with none. */
let portraitVariants: Readonly<Record<string, string>> | null = null;
export const setPortraitVariants = (map: Readonly<Record<string, string>> | null): void => {
  portraitVariants = map;
};

/**
 * The portrait image id a dialogue speaker shows in the subtitle box, or null when there is none registered. Rats and the
 * cast use `portrait_<speaker>`, humans `portrait_human_<speaker>` (the night cook is `portrait_human_night_cook`). The id
 * may still have no delivered file: the subtitle box then shows no portrait box at all (never a letter).
 */
export function portraitIdFor(speaker: string, lineId?: string): ImageId | null {
  const forLine = lineId ? LINE_PORTRAITS[lineId] : undefined;
  if (forLine && IMAGE_IDS.has(forLine)) return forLine;
  const variant = portraitVariants?.[speaker];
  if (variant && IMAGE_IDS.has(variant)) return variant as ImageId;
  const alias = PORTRAIT_ALIASES[speaker];
  if (alias) return alias;
  for (const id of [`portrait_${speaker}`, `portrait_human_${speaker}`]) if (IMAGE_IDS.has(id)) return id as ImageId;
  return null;
}

/** The portrait URL for a speaker through an asset lookup (`assets.getImageUrl`), or null for no portrait. */
export const portraitUrlFor = (speaker: string, imageUrl: (id: string) => string | null, lineId?: string): string | null => {
  const id = portraitIdFor(speaker, lineId);
  return id ? imageUrl(id) : null;
};

/**
 * Human portraits are painted full body, head at the top middle (1024 x 1536): the 64 px subtitle box crops them to head and
 * shoulders (`.sub-portrait.head-crop`), or the face is a few pixels tall. Rat and cast portraits are already busts.
 */
export const isFullBodyPortrait = (url: string): boolean => /(^|\/)portrait_human_[^/]*$/.test(url);
