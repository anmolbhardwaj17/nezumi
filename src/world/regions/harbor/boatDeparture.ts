/**
 * The Kujo boat's departure (P6-024, GAME.md "Chapter 5 systems": Boat departure), the pure part. M46 lifts the gangway when its 75 s
 * timer starts and sends the boat off when it runs out; the rest is a function of the seconds since each order, so a held clock shows
 * the same frame on every run.
 *
 *   gangway  it swings up on its hinge over `lift` s: the way off is then rope b or the jump from the stern.
 *   depart   the ropes slip at once (their tops drop off the corner blocks over `slip` s), the boat pulls `pull` m north over `over` s,
 *            easing in and out, so the 1.2 m gap to the lip opens to 4.2 m.
 */
export const BOAT_RUN = {
  pull: 3,
  over: 6,
  lift: 2.4,
  /** The gangway's turn when up (rad over its resting slope). */
  liftAngle: 1.05,
  slip: 1.4,
  /** P6-026: `hold`: M46 keeps the gangway hauled this far up (0 down, 1 up), its foot off the quay: no way aboard but a rope. */
  hold: 0.26,
  /** P6-026: `sail`: after the pull she keeps going, this many m/s (the Tetsu leaves scene). */
  sail: 1.4,
} as const;

const ease = (u: number): number => {
  const k = u < 0 ? 0 : u > 1 ? 1 : u;
  return k * k * (3 - 2 * k);
};

/** How far the boat has pulled off (m north) `t` s after the order; 0 before it. */
export const boatPullAt = (t: number): number => BOAT_RUN.pull * ease(t / BOAT_RUN.over);

/** The gangway's lift, 0 (down) to 1 (up), `t` s after its order. */
export const gangwayLiftAt = (t: number): number => ease(t / BOAT_RUN.lift);

/** How far a slipped rope's top has fallen, 0 (on the rail) to 1 (in the water), `t` s after the order. */
export const ropeSlipAt = (t: number): number => {
  const k = t <= 0 ? 0 : t >= BOAT_RUN.slip ? 1 : t / BOAT_RUN.slip;
  return k * k;
};

export interface BoatEvent {
  phase: 'gangway_up' | 'depart' | 'ropes_slip' | 'gone';
}

/** The boat's orders on the sim clock. `step` returns what happened this step. */
export class BoatRun {
  gangwayT = -1;
  departT = -1;
  /** P6-026: the gangway's held lift (0: down, on the quay). */
  held = 0;
  /** P6-026: she sails on past the pull. */
  sailing = false;
  private gone = false;

  get departing(): boolean {
    return this.departT >= 0;
  }

  /** The pull now (m). */
  get pull(): number {
    if (this.departT < 0) return 0;
    return boatPullAt(this.departT) + (this.sailing ? BOAT_RUN.sail * Math.max(0, this.departT - BOAT_RUN.over * 0.5) : 0);
  }

  get lift(): number {
    return this.held + (1 - this.held) * (this.gangwayT >= 0 ? gangwayLiftAt(this.gangwayT) : 0);
  }

  get slip(): number {
    return this.departT >= 0 ? ropeSlipAt(this.departT) : 0;
  }

  /** The gangway comes up; false when it is on its way already. */
  raiseGangway(): BoatEvent[] {
    if (this.gangwayT >= 0) return [];
    this.gangwayT = 0;
    return [{ phase: 'gangway_up' }];
  }

  /** P6-026: the gangway is hauled off the quay and held there; a later `raiseGangway` takes it on up. */
  holdGangway(): void {
    if (this.gangwayT < 0) this.held = BOAT_RUN.hold;
  }

  /** P6-026: she keeps going once she is off (`depart` too, when she has not left). */
  sail(): BoatEvent[] {
    const out = this.depart();
    this.sailing = true;
    return out;
  }

  /** The boat leaves (a gangway still down comes up with it). */
  depart(): BoatEvent[] {
    if (this.departT >= 0) return [];
    this.departT = 0;
    return [...this.raiseGangway(), { phase: 'depart' }, { phase: 'ropes_slip' }];
  }

  step(dt: number): BoatEvent[] {
    if (this.gangwayT >= 0) this.gangwayT += dt;
    if (this.departT >= 0) this.departT += dt;
    if (!this.gone && this.departT >= BOAT_RUN.over) {
      this.gone = true;
      return [{ phase: 'gone' }];
    }
    return [];
  }

  reset(): void {
    this.gangwayT = -1;
    this.departT = -1;
    this.held = 0;
    this.sailing = false;
    this.gone = false;
  }
}
