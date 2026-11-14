/**
 * Per image framing for key art (P2-085). `object-fit: cover` at a fixed 50% 50% cut the cat's head and the rat's tail off
 * the chapter 3 card: a 3:2 painting on a 16:9 screen loses 16% of its height, on 21:9 over a third. Each painting can list
 * a focus point and a "safe" box (the part that must stay in view). `fitKeyart` places the image like cover when that keeps
 * the safe box, and otherwise shrinks it just enough to keep the box (the view fills the bars with a blurred copy).
 * Pure math, no DOM, so it is unit tested.
 */

/** A painting's framing, all in fractions of the image (0..1, x to the right, y down). */
export interface KeyartFrame {
  /** Where to anchor the crop, like CSS object-position (0.5, 0.5 is the centre). */
  focus: [number, number];
  /** [x0, y0, x1, y1]: the subject that must never be cropped (heads, tails, the rat). */
  safe?: [number, number, number, number];
  /**
   * P6-048: shown mirrored left to right (the whole placed image, about the view's middle), for a painting whose rat is on
   * the left where the cards' caption sits. Paintings carry no text (style B), so a mirror is safe. Focus and safe box stay
   * in the painting's own coordinates.
   */
  mirror?: boolean;
}

/** Framing for each key art id. Ids missing here keep the plain cover at the caller's focus (the title has its own rules). */
export const KEYART_FRAMES: Readonly<Record<string, KeyartFrame>> = {
  // The rat on the right by the grate, the steam and kitchen to the left.
  keyart_chapter1: { focus: [0.78, 0.55], safe: [0.6, 0.3, 1.0, 0.84] },
  // The rat on the red crate, the bridge and stall behind.
  keyart_chapter2: { focus: [0.8, 0.5], safe: [0.6, 0.22, 0.99, 0.9] },
  // The white cat on the fox statue (ears at the very top) and the rat below it, tail curling to the bottom right corner.
  keyart_chapter3: { focus: [0.78, 0.5], safe: [0.58, 0.0, 1.0, 0.985] },
  // Gonzo on the junk pile (head near the top) and the rat in the water below.
  keyart_chapter4: { focus: [0.7, 0.4], safe: [0.45, 0.02, 0.98, 0.86] },
  // The cat and the rat facing each other on the roof.
  keyart_chapter5: { focus: [0.62, 0.5], safe: [0.4, 0.3, 0.9, 0.72] },
  // The rat by the cart wheel under the lanterns.
  keyart_m19_festival: { focus: [0.68, 0.6], safe: [0.5, 0.42, 0.86, 0.82] },
  // Gonzo in the pipe, the rat bottom left.
  keyart_m20_gonzo_rises: { focus: [0.45, 0.45], safe: [0.0, 0.12, 0.92, 0.8], mirror: true },
  // P6-048 (M41's loading card): Haru with the oath scroll under the overturned bin bottom left, the two exterminators and
  // their torches in the gas top right.
  // Mirrored: Haru and the scroll then sit on the right, clear of the loading caption at the bottom left.
  keyart_m41_raid: { focus: [0.42, 0.5], safe: [0.1, 0.06, 0.9, 0.8], mirror: true },
  // P6-048 (the still in M41_caught): Tetsu in the cage held up by a glove at the left, Haru hiding by the bicycle wheel at
  // the right, the men's torches far down the arcade.
  keyart_m41_tetsu_caught: { focus: [0.5, 0.5], safe: [0.12, 0.08, 0.93, 0.88] },
  // P7-215 (mission cards): the subject boxes below were read off the delivered art. Mirrored where the rat sits at the bottom left,
  // under the loading caption: then it sits at the right, clear of it.
  // The white cat on the fox statue (ears near the top) with the rat at the bottom left, the torii behind.
  keyart_m23_shiro_fox: { focus: [0.45, 0.4], safe: [0.15, 0.0, 0.75, 0.82], mirror: true },
  // The white cat on the tilted sign (right of centre) over the pinned rat (it stays under the caption mirrored or not: the cat is the subject).
  keyart_m30_tell_tetsu: { focus: [0.62, 0.42], safe: [0.35, 0.0, 0.85, 0.85] },
  // Ginko in white at the boiler in the middle, Haru in front at the bottom left, the clan round them.
  keyart_m38_bathhouse_trap: { focus: [0.42, 0.55], safe: [0.0, 0.2, 0.75, 0.95], mirror: true },
  // Gonzo on his junk throne in the middle, Haru on the bottle cap at the right.
  keyart_m40_gonzo_defeated: { focus: [0.55, 0.55], safe: [0.15, 0.1, 0.95, 0.9] },
  // Haru running at the head of the crowd, the lit door ahead.
  keyart_m44_jailbreak: { focus: [0.62, 0.55], safe: [0.3, 0.25, 0.9, 0.9] },
  // Haru on the mooring rope over the surf, the Kujo boat at the right.
  keyart_m46_typhoon_boat: { focus: [0.55, 0.5], safe: [0.15, 0.25, 0.95, 0.9], mirror: true },
  // Haru splashing down the washed arcade in the morning sun.
  keyart_m50_morning_courier: { focus: [0.42, 0.62], safe: [0.2, 0.3, 0.75, 0.9] },
  // P7-250 (Chapter 1 complete card, the sakazuki): Ginko's ears top left, Haru and Tetsu round the candle, Tetsu's torn ear at the
  // right and his tail curling to the bottom right. The dark bottom left is the caption's place. At 16:9 the safe box just fits.
  keyart_ch1_complete: { focus: [0.6, 0.5], safe: [0.2, 0.05, 0.98, 0.89] },
  // Tetsu holding out his haori to Ginko among the clan (the still in CH5_end, before the handover shot).
  keyart_m50_oath_ginko: { focus: [0.5, 0.5], safe: [0.2, 0.05, 0.85, 0.9] },
};

export interface KeyartFit {
  /** Image box in container pixels. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** True when the image no longer covers the container (the view shows a blurred fill in the bars). */
  bars: boolean;
  /** True when the slow drift may run: the safe box still fits after growing by `drift`. */
  drift: boolean;
  /** Transform origin for the drift, in image pixels (the centre of the safe box). */
  originX: number;
  originY: number;
}

/** The drift grows the image to 1.075 and moves it 0.9%: the safe box must still fit when grown this much about its centre. */
export const DRIFT_ROOM = 1.1;

function place(size: number, container: number, focus: number, s0: number, s1: number): number {
  if (size <= container) return (container - size) / 2;
  // Covering on this axis: stay inside [container - size, 0] and keep [s0, s1] of the image on screen.
  // Keeping image position s0 on screen gives the lower bound, keeping s1 on screen gives the upper bound.
  const lo = Math.max(container - size, -size * s0);
  const hi = Math.min(0, container - size * s1);
  const ideal = (container - size) * focus;
  return lo <= hi ? Math.min(hi, Math.max(lo, ideal)) : (lo + hi) / 2;
}

export function fitKeyart(imgW: number, imgH: number, boxW: number, boxH: number, frame: KeyartFrame): KeyartFit {
  const [fx, fy] = frame.focus;
  const [x0, y0, x1, y1] = frame.safe ?? [0, 0, 1, 1];
  const cover = Math.max(boxW / imgW, boxH / imgH);
  // The largest scale that still shows the whole safe box.
  const keep = frame.safe ? Math.min(boxW / (imgW * Math.max(1e-3, x1 - x0)), boxH / (imgH * Math.max(1e-3, y1 - y0))) : Infinity;
  const scale = Math.min(cover, keep);
  const width = imgW * scale;
  const height = imgH * scale;
  const left = place(width, boxW, fx, x0, x1);
  const top = place(height, boxH, fy, y0, y1);
  const bars = width < boxW - 0.5 || height < boxH - 0.5;
  const originX = ((x0 + x1) / 2) * width;
  const originY = ((y0 + y1) / 2) * height;
  // The drift grows the image about the safe box centre: every safe edge must stay on screen at DRIFT_ROOM.
  const grown = (o: number, edge: number): number => o + (edge - o) * DRIFT_ROOM;
  const drift = !bars && (!frame.safe || (
    left + grown(originX, x0 * width) >= -0.5 && left + grown(originX, x1 * width) <= boxW + 0.5 &&
    top + grown(originY, y0 * height) >= -0.5 && top + grown(originY, y1 * height) <= boxH + 0.5));
  return { left, top, width, height, bars, drift, originX, originY };
}
