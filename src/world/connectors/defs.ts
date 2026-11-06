/**
 * Playable connectors between regions (P2-076, decisions.md "Playable connectors between regions"). A region link through a
 * pipe, a drain, a gutter or a wall gap is not an instant cut: walking onto it loads a short 3D connector space (its own
 * region module, built from the connector kit in `src/world/prefabs/connectors/`), the next region loads in the background
 * while the rat crosses it, and reaching the far end hands over to the next region's link anchor.
 *
 * A connector has two ends. Each end names the region link it serves (`region`.`via`, the anchor the rat walks onto there)
 * and four anchors of the connector region: where a trip from that region starts (`spawn`), where a repeat trip starts
 * (`short`, closer to the far end), and where a trip toward that region ends (`exit`, with `exitRadius`).
 */

export interface ConnectorEnd {
  /** The region on this side and its link anchor (regions.json `links[].via`). */
  region: string;
  via: string;
  /** Connector anchors: a first trip from this region starts at `spawn`, a repeat trip at `short`. */
  spawn: string;
  short: string;
  /** Connector anchor a trip toward this region ends on (the hand over fires within `exitRadius` of it). */
  exit: string;
  /**
   * The anchor of `region` the rat arrives on (default: the link anchor `via`). The den's pipe mouth is against its north
   * wall: the rat comes out a step into the room, facing it, the camera in front of the mouth.
   */
  arrive?: string;
  /**
   * P2-171: this end's own exit zone radius (m), when the default `ConnectorDef.exitRadius` is too small for the place: an
   * exit under a light must cover the whole lit patch (a player stops where it is bright, not on the anchor's spot).
   */
  exitRadius?: number;
}

export interface ConnectorDef {
  /** Id of the connector's region module (REGION_LOADERS). */
  id: string;
  /** Short name for logs and the debug panel. */
  name: string;
  ends: readonly [ConnectorEnd, ConnectorEnd];
  /** Horizontal radius (m) of the exit zone round an end's `exit` anchor, and its vertical tolerance. */
  exitRadius: number;
  exitHeight: number;
}

export const CONNECTORS: readonly ConnectorDef[] = [
  {
    // M02 beat 1, "Climb the pipe and pop out of the floor drain": the den's kitchen pipe up to Hotaru Ramen's floor drain.
    id: 'conn_den_kitchen',
    name: 'den kitchen pipe to the ramen kitchen drain',
    ends: [
      { region: 'den', via: 'kitchen_pipe', spawn: 'from_den', short: 'short_from_den', exit: 'to_den', arrive: 'a_pipe_out' },
      // P2-171: the kitchen exit is the lit patch on the shelf under the grate (0.35 m round it), not a 13 cm spot: Anmol
      // stood in the light under the hole and nothing happened. The stack top (0.52 m east) stays outside it.
      { region: 'ramen_kitchen', via: 'floor_drain', spawn: 'from_kitchen', short: 'short_from_kitchen', exit: 'to_kitchen', exitRadius: 0.35 },
    ],
    // The den exit is in the pipe (floor 0.21 m wide): any walk down it crosses the circle (P2-172: 0.25 m, the audit's floor).
    exitRadius: 0.25,
    exitHeight: 0.2,
  },
  {
    // P5-013 (M36, M38): the sento's sump outflow down the old pipe to the storm drains' first reach (its east ledge).
    id: 'conn_sento_drains',
    name: "sento sump outflow to the storm drains' reach",
    ends: [
      { region: 'sento', via: 'drain_channel', spawn: 'from_sento', short: 'short_from_sento', exit: 'to_sento' },
      { region: 'storm_drains', via: 'sento_outflow', spawn: 'from_drains', short: 'short_from_drains', exit: 'to_drains' },
    ],
    // The pipe's floor is 0.29 m wide: any walk down it crosses the circle.
    exitRadius: 0.25,
    exitHeight: 0.2,
  },
  {
    // P5-018 (M35's way out): the koban's exit vent in the alley nook along the station's old exhaust duct to the back alley's
    // wall vent near the street end.
    id: 'conn_koban_alley',
    name: "koban exit vent to the back alley's wall vent",
    ends: [
      { region: 'koban', via: 'exit_vent', spawn: 'from_koban', short: 'short_from_koban', exit: 'to_koban' },
      { region: 'back_alley', via: 'koban_vent', spawn: 'from_alley', short: 'short_from_alley', exit: 'to_alley' },
    ],
    // The duct's floor is 0.29 m wide: any walk down it crosses the circle.
    exitRadius: 0.25,
    exitHeight: 0.2,
  },
  {
    // P6-021 (M44, M46): the facility's dock lip along the yard's storm culvert to the harbor's gate. Floor only: the prisoner line walks it.
    id: 'conn_facility_harbor',
    name: "the facility's dock lip to the harbor gate",
    ends: [
      { region: 'kujo_facility', via: 'loading_dock', spawn: 'from_facility', short: 'short_from_facility', exit: 'to_facility' },
      { region: 'harbor', via: 'facility_gate', spawn: 'from_harbor', short: 'short_from_harbor', exit: 'to_harbor' },
    ],
    // The culvert's floor is 0.44 m wide: any walk down it crosses the circle.
    exitRadius: 0.3,
    exitHeight: 0.2,
  },
];

/** The exit zone of the end `end` (a trip toward it hands over inside it): the end's own radius or the connector's. */
export const exitZone = (def: Pick<ConnectorDef, 'exitRadius' | 'exitHeight'>, end: Pick<ConnectorEnd, 'exitRadius'>): { exitRadius: number; exitHeight: number } => ({
  exitRadius: end.exitRadius ?? def.exitRadius,
  exitHeight: def.exitHeight,
});

/** A trip through a connector: the connector, the end it starts from and the end it leads to. */
export interface ConnectorRoute {
  def: ConnectorDef;
  from: ConnectorEnd;
  to: ConnectorEnd;
}

/** The connector serving the link `via` of region `region`, with its direction, or null when that link is a plain cut. */
export function connectorFor(region: string, via: string, list: readonly ConnectorDef[] = CONNECTORS): ConnectorRoute | null {
  for (const def of list) {
    const [a, b] = def.ends;
    if (a.region === region && a.via === via) return { def, from: a, to: b };
    if (b.region === region && b.via === via) return { def, from: b, to: a };
  }
  return null;
}

export const isConnectorRegion = (id: string | undefined, list: readonly ConnectorDef[] = CONNECTORS): boolean => id !== undefined && list.some((d) => d.id === id);

/** The connector ids reachable from a region's links (they are kept out of a mission's needed list sweep). */
export function connectorsFrom(region: string, list: readonly ConnectorDef[] = CONNECTORS): string[] {
  return list.filter((d) => d.ends.some((e) => e.region === region)).map((d) => d.id);
}

/** The save's `eventsSeen` key that marks a connector as crossed once in full (repeat trips are short). */
export const connectorSeenKey = (id: string): string => `connector:${id}`;
