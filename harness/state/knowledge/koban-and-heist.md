# Notes: Koban and heist kit

The police station region (koban, part 1 and the evidence wing) and the heist kit it uses (pullables, keypad, drawers). General region rules are in `regions-and-prefabs.md`.

- heist_lab (P5-015): `HeistSet` (src/world/heist) plugs in through `stepActors`, `carryRat`, `cameraGuide`, `cutsceneStage`, `debugCommand`; a tray floor is hidden from rat height by the drawer front (the item lifts over it); never hang a plaque on a sliding door (it floats when the door opens).
- A pullable is a carry prop plus a BuiltRegion.pullables row (same id). A grille is a solid collider tagged in the row; the pull line passes only that tag, and only when the item's size + 1 mm fits the gap. Keep the line 2 mm+ clear of shelf edges (mouth is feet + 0.12 fwd, 0.05 up) (P5-016).
- koban (P5-017, `koban/layout.ts`): check camera sight with `coverage.ts` / `region('kobanCover')` before placing a camera or route; keep 0.85 m clear before a door. Indoor kills rain: show it on glass.
- A liner or frame in a wall hole sits inside the hole, never flush with the wall's cut faces: coplanar faces z-fight as stripes in the follow view (P5-017).
- koban wing (P5-018, koban/wing.ts): small drawables hide by camera (wingDrawnFrom, after 30 frames); anything new drawn in the wing goes through wing.adopt or the hall view goes over 250 draws. The wing door stands open 60 degrees (flat open let the east hall camera see the keypad door). A turned slab's collider is a staircase of axis-aligned boxes (coverage.ts reads only those). A small pullable reads from rat height only side on: stand tubes upright in a rack, lit from the front. Route C's jump past the evidence fan chain needs a sprint run-up and a line 0.2 m off the chain.
