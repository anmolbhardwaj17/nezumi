import type { RegionModule } from '../region';

/**
 * Region registry. Each region is a dynamic import so it ships as its own chunk. The full region system (streaming,
 * colliders, nav) is P1-006; this map is the seam it will grow from.
 */
export const REGION_LOADERS: Record<string, () => Promise<RegionModule>> = {
  test_street: () => import('./test_street').then((m) => m.testStreet),
  // P3-016: test_street with the group escort course (four pup nests, a board with a squeeze notch); debug only.
  test_street_pups: () => import('./test_street_pups').then((m) => m.testStreetPups),
  test_street_long: () => import('./test_street_long').then((m) => m.testStreetLong),
  rat_lab: () => import('./rat_lab').then((m) => m.ratLab),
  test_room: () => import('./test_room').then((m) => m.testRoom),
  test_course: () => import('./test_course').then((m) => m.testCourse),
  den: () => import('./den').then((m) => m.den),
  ramen_kitchen: () => import('./ramen_kitchen').then((m) => m.ramenKitchen),
  shotengai: () => import('./shotengai').then((m) => m.shotengai),
  back_alley: () => import('./back_alley').then((m) => m.backAlley),
  // P3-028: the storm drains' entrance chamber (the rest of the Drowned Quarter is P5).
  storm_drains: () => import('./storm_drains').then((m) => m.stormDrains),
  // P3-024: the Golden Dragon pachinko parlour (Chapter 2: M11, M20).
  pachinko: () => import('./pachinko').then((m) => m.pachinko),
  // P3-026: under the tracks, the west part (Chapter 2: M17).
  gadoshita: () => import('./gadoshita').then((m) => m.gadoshita),
  // P4-018: the rooftops, part 1 (the west block; Chapter 3: M22, M30). Part 2 builds the east block.
  rooftops: () => import('./rooftops').then((m) => m.rooftops),
  // P4-022: the Inari shrine (Chapter 3: M23, M25): the torii tunnel, gravel, the offering table, the eaves cable to the rooftops.
  inari_shrine: () => import('./inari_shrine').then((m) => m.inariShrine),
  // P4-024: Matsu-no-yu, the bathhouse (Chapter 3: M26; Chapter 4: M38): lockers, the bath hall, steam, the drain channel slide.
  sento: () => import('./sento').then((m) => m.sento),
  // P5-017: the Kurohama Police Station interior, part 1 (Chapter 4: M35): the office, the lobby, the halls and their cameras,
  // the interrogation room, the camera room and its feed cable, vents A and B. Part 2 (P5-018) builds the evidence wing.
  koban: () => import('./koban').then((m) => m.koban),
  // P6-015: the Kujo facility, part 1 (Chapter 5: M43, M44): the vent route, the lab, the gas chambers, the cage room.
  kujo_facility: () => import('./kujo_facility').then((m) => m.kujoFacility),
  // P6-021: Kurohama Harbor, part 1 (Chapter 5: M44, M46): the warehouse, the yard at the facility gate; the docks are part 2.
  harbor: () => import('./harbor').then((m) => m.harbor),
  // P6-027: the Kurosawa-gumi roof, M49's typhoon arena; the building under it is a stub (side jobs).
  kurosawa_hq: () => import('./kurosawa_hq').then((m) => m.kurosawaHq),
  human_lab: () => import('./human_lab').then((m) => m.humanLab),
  art_bench: () => import('./art_bench').then((m) => m.artBench),
  stealth_lab: () => import('./stealth_lab').then((m) => m.stealthLab),
  stealth_lab_cat: () => import('./stealth_lab').then((m) => m.stealthLabCat),
  stealth_lab_flashlight: () => import('./stealth_lab').then((m) => m.stealthLabFlashlight),
  stealth_lab_noise: () => import('./stealth_lab').then((m) => m.stealthLabNoise),
  stealth_lab_cctv: () => import('./stealth_lab').then((m) => m.stealthLabCctv),
  stealth_lab_balls: () => import('./stealth_lab').then((m) => m.stealthLabBalls),
  stealth_lab_staff: () => import('./stealth_lab').then((m) => m.stealthLabStaff),
  // P3-007: one of each hazard volume (grill heat and smoke, a gas cloud); debug only.
  stealth_lab_hazard: () => import('./stealth_lab').then((m) => m.stealthLabHazard),
  stealth_lab_pest: () => import('./stealth_lab').then((m) => m.stealthLabPest),
  stealth_lab_shrine: () => import('./stealth_lab').then((m) => m.stealthLabShrine),
  stealth_lab_sleeper: () => import('./stealth_lab').then((m) => m.stealthLabSleeper),
  // P6-013: a Kujo hazmat staff in the north east corner, a lit far corner (scenario hazmat_lab); debug only.
  stealth_lab_hazmat: () => import('./stealth_lab').then((m) => m.stealthLabHazmat),
  // P3-014: the Dobu-kai fight lab (open floor, crates, a pocket behind a squeeze slot); debug only.
  combat_lab: () => import('./combat_lab').then((m) => m.combatLab),
  // P4-008: Shiro's move yard (boxes, gaps, a 6 cm ledge, a wire, a squeeze, hides); debug only.
  shiro_lab: () => import('./shiro_lab').then((m) => m.shiroLab),
  // P4-006: an open roof for the crows (a laundry cover, an AC unit, Karasu perched on it); debug only.
  crow_lab: () => import('./crow_lab').then((m) => m.crowLab),
  // P5-005: currents and floating rafts (a channel with a 0.4 and a 0.8 m/s current, four rafts, one that sinks); debug only.
  flow_lab: () => import('./flow_lab').then((m) => m.flowLab),
  camp_lab: () => import('./camp_lab').then((m) => m.campLab),
  gas_cycle_lab: () => import('./gas_cycle_lab').then((m) => m.gasCycleLab),
  facility_lab: () => import('./facility_lab').then((m) => m.facilityLab),
  // P6-019: the mass escort's course (a 9 cm squeeze, a 0.25 m step, a conveyor, a door); debug only.
  prisoner_lab: () => import('./prisoner_lab').then((m) => m.prisonerLab),
  // P5-015: the heist toolkit (two vents, a desk drawer, the floor keypad and its door, a guard room); debug only.
  heist_lab: () => import('./heist_lab').then((m) => m.heistLab),
  // P5-016: the magnet charm (keys across a trench, coins to a marked tray, capsule tubes behind a locker's grille); debug only.
  magnet_lab: () => import('./magnet_lab').then((m) => m.magnetLab),
  gnaw_lab: () => import('./gnaw_lab').then((m) => m.gnawLab),
  // P6-023: an open yard in a typhoon: the ground gusts, the shelter and the flying debris; debug only.
  typhoon_lab: () => import('./typhoon_lab').then((m) => m.typhoonLab),
  // P5-023: Ginko's commands (a crate she cannot follow onto, a basin rack, an attendant pacing a lit aisle, a can pile in a
  // dark nook to rattle); debug only.
  ally_lab: () => import('./ally_lab').then((m) => m.allyLab),
  prefab_gallery: () => import('./prefab_gallery').then((m) => m.prefabGallery),
  prop_studio: () => import('./prop_studio').then((m) => m.propStudio),
  move_course: () => import('./move_course').then((m) => m.moveCourse),
  // P2-076: playable connectors between regions (src/world/connectors/defs.ts lists which link each one serves).
  conn_den_kitchen: () => import('./connectors/denKitchen').then((m) => m.connDenKitchen),
  // P5-013: the sento's sump outflow to the storm drains' reach.
  conn_sento_drains: () => import('./connectors/sentoDrains').then((m) => m.connSentoDrains),
  // P5-018: the koban's exit vent to the back alley's wall vent.
  conn_koban_alley: () => import('./connectors/kobanAlley').then((m) => m.connKobanAlley),
  // P6-021: the Kujo facility's dock lip along the yard's storm culvert to the harbor's gate.
  conn_facility_harbor: () => import('./connectors/facilityHarbor').then((m) => m.connFacilityHarbor),
};

export const knownRegionIds = (): string[] => Object.keys(REGION_LOADERS);
