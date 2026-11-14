/**
 * P7-249: what the player could see on each drawn frame around a load. Anmol saw "a lot of cubes" before the NEZUMI card:
 * the P0 test scene (plain boxes, first untextured) was drawn at boot until the title covered it. Every frame of a load must
 * be the old scene, a full cover (the loading card, the title, the black, a held frame) or the finished new scene, never a
 * scene that is not ready (a placeholder, or a region whose load has not finished) showing through.
 *
 * The pure part (`coverOf`, `frameVerdict`, `FrameTruthLog`) is unit tested; `readCover` reads the page's full screen covers.
 * The log runs on debug pages only (`ui('frameTruth')`); the verify scenario `p7_249_load_frames` judges it together with a
 * pixel test of the recorded screen (harness/bin/loadframes.mjs).
 */

/** What the canvas holds: nothing drawn yet (the page ink), the P0 placeholder scene, or a region scene. */
export type CanvasContent = 'blank' | 'placeholder' | 'scene';

export interface TruthFrame {
  /** Date.now() of the frame (the screencast's clock). */
  w: number;
  content: CanvasContent;
  /** A number per scene object drawn (0: none); a region load makes a new one. */
  scene: number;
  /** The scene's load had finished when it was drawn (a placeholder never is). */
  finished: boolean;
  /** How much of the canvas the full screen covers hide (0 none, 1 all), see `coverOf`. */
  cover: number;
}

/** A cover at this or more hides the canvas (a frame under it shows nothing of the scene). */
export const COVER_FULL = 0.97;

/** Covers stacked over the canvas: the share of the canvas they hide together. */
export function coverOf(opacities: readonly number[]): number {
  let through = 1;
  for (const o of opacities) through *= 1 - Math.min(1, Math.max(0, Number.isFinite(o) ? o : 0));
  return 1 - through;
}

export type FrameVerdict = 'covered' | 'blank' | 'scene' | 'halfBuilt';

/** One frame: hidden under a cover, the page ink, a finished scene, or a scene that is not ready showing (a failure). */
export function frameVerdict(f: Pick<TruthFrame, 'content' | 'finished' | 'cover'>): FrameVerdict {
  if (f.cover >= COVER_FULL) return 'covered';
  if (f.content === 'blank') return 'blank';
  if (f.content === 'scene' && f.finished) return 'scene';
  return 'halfBuilt';
}

/** A ring of the last frames (debug). */
export class FrameTruthLog {
  private readonly frames: TruthFrame[] = [];
  constructor(private readonly max = 6000) {}

  note(f: TruthFrame): void {
    this.frames.push(f);
    if (this.frames.length > this.max) this.frames.splice(0, this.frames.length - this.max);
  }

  /** Frames at or after `w` (all when omitted). */
  since(w = 0): TruthFrame[] {
    return this.frames.filter((f) => f.w >= w);
  }

  /** The frames since `w` that showed a scene that was not ready, with the count of each verdict. */
  judge(w = 0): { counts: Record<FrameVerdict, number>; bad: TruthFrame[] } {
    const counts: Record<FrameVerdict, number> = { covered: 0, blank: 0, scene: 0, halfBuilt: 0 };
    const bad: TruthFrame[] = [];
    for (const f of this.since(w)) {
      const v = frameVerdict(f);
      counts[v]++;
      if (v === 'halfBuilt') bad.push(f);
    }
    return { counts, bad };
  }

  clear(): void {
    this.frames.length = 0;
  }
}

/** The full screen covers over the canvas, each opaque where it is shown (src/ui/styles.css). */
const COVER_SELECTORS = ['.menu-shell.variant-title', '.ink-screen', '#fade-overlay', '#freeze-frame', '.cut-still', '.cut-fade'];

/** The opacity an element is drawn at (its own and its ancestors'), 0 when it is not rendered. */
function shownOpacity(el: Element, view: Window): number {
  let o = 1;
  for (let e: Element | null = el; e && e !== el.ownerDocument.documentElement; e = e.parentElement) {
    if (e instanceof HTMLElement && e.hidden) return 0;
    const cs = view.getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
    o *= Number(cs.opacity);
  }
  return o;
}

/** How much of the canvas the page's full screen covers hide now (`coverOf` over each shown cover). */
export function readCover(doc: Document): number {
  const view = doc.defaultView;
  if (!view) return 0;
  const list: number[] = [];
  for (const sel of COVER_SELECTORS) for (const el of Array.from(doc.querySelectorAll(sel))) list.push(shownOpacity(el, view));
  return coverOf(list);
}
