# Notes: Koban and heist kit

The police station region (koban, part 1 and the evidence wing) and the heist kit it uses (pullables, keypad, drawers). General region rules are in `regions-and-prefabs.md`.

- heist_lab (P5-015): `HeistSet` (src/world/heist) plugs in through `stepActors`, `carryRat`, `cameraGuide`, `cutsceneStage`, `debugCommand`; a tray floor is hidden from rat height by the drawer front (the item lifts over it); never hang a plaque on a sliding door (it floats when the door opens).
- A pullable is a carry prop plus a BuiltRegion.pullables row (same id). A grille is a solid collider tagged in the row; the pull line passes only that tag, and only when the item's size + 1 mm fits the gap. Keep the line 2 mm+ clear of shelf edges (mouth is feet + 0.12 fwd, 0.05 up) (P5-016).
- koban (P5-017, `koban/layout.ts`): check camera sight with `coverage.ts` / `region('kobanCover')` before placing a camera or route; keep 0.85 m clear before a door. Indoor kills rain: show it on glass.
- A liner or frame in a wall hole sits inside the hole, never flush with the wall's cut faces: coplanar faces z-fight as stripes in the follow view (P5-017).
- koban wing (P5-018, koban/wing.ts): small drawables hide by camera (wingDrawnFrom, after 30 frames); anything new drawn in the wing goes through wing.adopt or the hall view goes over 250 draws. The wing door stands open 60 degrees (flat open let the east hall camera see the keypad door). A turned slab's collider is a staircase of axis-aligned boxes (coverage.ts reads only those). A small pullable reads from rat height only side on: stand tubes upright in a rack, lit from the front. Route C's jump past the evidence fan chain needs a sprint run-up and a line 0.2 m off the chain.
- Staff come from koban/staff.ts via RegionPhysicsApi.guards; stage with region('kobanStaff',{hold,clock}). Hall rounds run at 95 s from load, then every 90 s (75 s pushed route B off hall_end, 85 s caught the rat in evidence C) (P5-019).
- Each CCTV camera costs about 23 main + 10 shadow draws; each human 2 + 2. The koban cameras use shadows:false (P5-019).
- Mori seated hears his own drawer; the evidence scripts wait at the office door (8.05, 4.3), hidden from him and the counter, until his coffee run (P5-019).
- Point panels with a long reach light through walls (only the 4 strongest lights get a shadow ray): use troffer spots and keep street glow noLight so under-desk spots read Hidden. hall_end gem is 0.357, close to the 0.35 Lit limit (P5-020).
