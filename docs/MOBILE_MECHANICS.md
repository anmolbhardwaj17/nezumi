# Mission mechanics on phone, tablet and laptop (P7-342)

Anmol asked (2026-11-16): "I hope the mechanics are made in a way that it can be easily played in a phone and tablet and laptop. They are not too complex."

This page lists every core mission mechanic, what it needs on each device, and whether a first time player can do it. It is the audit for P7-342. Keep it up to date when a mechanic or a touch button changes.

## How the touch layout works

- Left half of the screen: a floating stick. A small push sneaks, a full push walks, a thumb past the rim runs (the touch sprint).
- Right half: drag to look.
- Bottom right: a cluster of round buttons. Jump and Sneak are always there. The rest show only when they can do something now:
  - one **context button** names what the prompt pill names (Hide, Pick up, Chew, Pull, Takedown, Turn, Leave);
  - Squeak and Rear up on open ground;
  - Throw when something is in the pouch;
  - Bite, Dodge (and Block with the shield) in a fight;
  - Wait or Follow, and Distract, while Ginko is with you;
  - Line where the Thread-Line can be used.
- **New in P7-342:** when a step's hint tells the player to press Dodge, Bite or Block, that button shows for the whole step, even outside a fight. Before this, M22's crow dive, M30's tank leap and M49's pin named a button the touch layout did not show.
- Sneak is a toggle on touch (tap on, tap off). Every hint that says "Hold Sneak" reads "Tap Sneak" on touch.
- No mechanic needs a hidden gesture, a long press on the world, or two fingers beyond the stick plus one button.

## Timing

No mechanic has a frame tight input. Every window below is the same number on keyboard, pad and touch: the game reads actions, not devices, and a touch button press and release inside one frame still counts (the touch device latches it). The cooking stage takes the touch directly on pointer down, so a tap is never later than a key.

## The table

Keys are the defaults (they can be rebound). "Pad" is the Xbox layout.

| Mechanic | Missions | Keyboard / pad | Touch control | Timing window | Prompt on each device | Status |
|---|---|---|---|---|---|---|
| Gnaw (hold) | M07, M16, M30, M44, M49 | hold F / Y | context button "Chew" (shows with the gnaw prompt), hold it | none: progress stays if you let go | prompt pill and hint draw the device's button | ok |
| Slow gnaw (tear meter) | M26 | tap F slowly / Y | "Chew", tapped | none: a tear meter that cools between taps | hint "Tap {gnaw} slowly" with the Chew icon on touch | ok |
| Carry (pick up) | M02, M04, M05, M10 | E / X | context button with the prompt's verb ("Pick up") | none | prompt pill | ok |
| Bulky carry | M33 | E / X | context button "Pick up" | none | prompt pill; the hint says why the squeeze is refused | fixed (the button read "Pick": short labels now keep the particle) |
| Deliver | M04, M10, M22 | E at the spot / X | context button at the spot | none | prompt pill | ok |
| Hide | M02, M09, M24, M41 | E / X, any move comes out | context "Hide", then "Leave" | none | prompt pill | ok |
| Keypad (floor plates) | M35 | stand still on each plate | the stick, lift the thumb on a plate | 0.2 s standing still on a 22 cm plate | hint "Stand still on each plate" (no button) | ok |
| Magnet charm | M35 | G / D-pad right | context button "Pull" (the magnet's prompt) | none: 3 m range, face the item | prompt pill; the workshop page now names the touch button | fixed (workshop text) |
| Heist entry choice | M35 | walk into either vent | the stick | none | hint, two markers | ok |
| Drawer | M35 | E / X | context "Pull" | wait for Mori to leave (about 12 s) | prompt pill | ok |
| Ally escort commands | M38 | 1 and 2 / D-pad | "Wait"/"Follow" and "Distract" buttons while Ginko is with you | none (Distract aims at the screen centre) | hint names both buttons with their touch icons | ok |
| Escort (follow) | M07, M16 | walk; Squeak calls | the stick; Squeak button | none | hint | ok |
| Mass escort | M44 | V squeaks / B | Squeak button | squeak cooldown 1.6 s | hint "Press {squeak} by the prisoners" | ok |
| Sneak takedown | M33, M35 | sneak up behind, LMB or B / RT | Sneak toggle, then context button "Takedown" | no timing; distance: the prompt shows from 0.8 m but the bite only springs from 0.5 m | prompt pill "Takedown" | follow-up (all devices: a press between 0.8 and 0.5 m throws a plain bite that starts a fight) |
| Bottle-cap shield | M33, M38, M40 | hold Q or RMB / LB | "Block" button in a fight (now also when the hint names it), hold | hold through the red flash (0.35 s bite, 0.6 s lunge windup); a perfect block is a bonus | fight strip row, hint | fixed (hinted Block) |
| Pepper pellet, fish scrap | M23, M38 | T or middle mouse / D-pad up | "Throw" button (now also on a balance line, never while carrying) | none: lands under the screen centre | hint "{throw}" | fixed (Throw on a balance line) |
| Swim and rising water | M28, M31, M33 | the stick; Shift swims faster | the stick; past the rim swims faster | water rise clock (tens of seconds) | hint (no button) | ok |
| Currents | M31, M33 | the stick | the stick | none | hint | ok |
| Floating platforms (rafts) | M31, M33, M36 | Space / A to hop on | Jump button with the stick pushed | the raft waits at each bank (2.5 s or more); jump buffer 150 ms, coyote 120 ms | hint "Hop onto the crate lid" | ok |
| Gas cycle puzzle | M16, M43, M44 | Shift to sprint across when the lamp goes dark | the stick past its rim | 4 s safe plus 1.5 s warning in a 12 s cycle | hint "Push the stick to its edge {sprint}" on touch | ok |
| Boss chase (Shiro on the roofs) | M30 | X / RB to dodge the leap | "Dodge" button (new: the step's hint brings it) | 0.8 s wiggle before each leap; the dodge gives 0.25 s of no damage | hint "Press {dodge} when he wiggles" | fixed (Dodge was missing on touch) |
| Crow dive | M22 | X / RB, or run under cover | "Dodge" button (new, same rule) | a dodge any time in the 1.0 s dive makes it miss | hint and the dive line name Dodge | fixed (Dodge was missing on touch) |
| Boss fight (Gonzo) | M40 | X dodge, LMB bite, Q block, E valves | Dodge, Bite, Block (fight cluster), context "Turn" at the valves | 1.0 s red tell before his bite; charges telegraph a red line | fight strip and hints | ok |
| Final boss (Shiro) | M49 | V squeak, X dodge, F gnaw, G line, tap B to wriggle | Squeak, Dodge, Chew, Line, Bite (now shown for the pin hint) | 0.8 s tell on pounce and swipe; a pin lets go by itself after 1.5 s (a press makes it 0.8 s) | phase hints; the tail hold card steers by the stick | fixed (Bite for the pin) |
| Group combat | M17, M20, M38 | LMB bite, X dodge, Q block | Bite, Dodge, Block in the fight cluster | 0.35 s bite and 0.6 s lunge windups; perfect dodge lead 0.16 s is a bonus only | fight strip rows draw touch icons | fixed (on a phone a caption pushed the fight strip down over Dodge, Bite and Block; now it stays at the top, scaled, without sub lines) |
| Thread-Line swing and zip | M18, M22, M27, M49 | G / D-pad | "Line" button or the context "Hook" | swing release has a held assist | line strip; "Hold {sneak} Down" now reads "Tap {sneak} Down" on touch | fixed (line strip wording) |
| Tail hold | M27, M49 | G throws, the stick steers | Line button, the stick | needle band, wide | tail hold card | ok (touch tested in P7-338) |
| Wind and typhoon gusts | M22, M30, M46, M49 | hold C to brace | Sneak toggle | the arrow shows before each gust | "Hold {sneak} to brace" now reads "Tap {sneak}" on touch | fixed (wording) |
| Cooking (chop, stir, heat, season, plate) | den stove, M24 | E taps and holds, arrows steer, click a slot | tap the stage, hold the stage for heat, the arrow buttons for stir, tap the slots | chop good +/-0.11 s (perfect 0.05), season ok +/-0.18 s, the rest are meters | each step's "how to" line has its own touch text | ok |

Counts: 29 mechanics. 18 ok, 10 fixed, 1 follow-up (the takedown range). Layout follow-ups for phones are below.

## Proof

- `touch_mech_carry`, `touch_mech_fight`, `touch_mech_boss` (harness/verify/scripts/touch_mechanics.js): each mechanic's key moment at 844x390 by real touches only (22 cases). The button must be on screen, 44 px or more, and a tap or hold must do the thing (the game's own event). `touch_mech_tablet` runs four of them at 1180x820. Shots `p7_342_<case>_<w>x<h>`.
- Keyboard and pad are unchanged: the new buttons and wording apply only when the prompt device is touch.
- Unit tests: `src/ui/touch/touch.test.ts` (hinted buttons, Throw rules), `src/ui/glyphs/glyphs.test.ts` (touch wording).
- Movement, look, the stick's gaits and two finger use: `touch_controls`, `touch_repeat`, `touch_feel`.

## Follow-ups

- **Takedown range (all devices).** The Takedown prompt shows from 0.8 m, the spring needs 0.5 m. A press in between is a plain bite that starts a fight. Make the prompt and the spring agree, or let a press under the prompt step in and spring.
- **Phone HUD crowding in touch mode (844x390).** The status chips sit under the pause button, in the same column as the upper buttons: the throw chip lies under the Throw button (M30 with pellets), Ginko's chip under Distract (M38), and the boss bar, pushed down under the tracker, crosses the chips (M40) and the Dodge button (M49). Every button stays on top and works, but the chips under them cannot be read. Needs one layout pass for the top right on phones.
