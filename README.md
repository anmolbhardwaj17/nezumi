# NEZUMI

A 3D stealth adventure in your browser. You are a rat.

## The game

Kurohama is a port city where the rain never really stops. Under a ramen shop in the covered arcade lives the Nezumi-gumi, a rat clan that carries sealed message capsules across the city for the human yakuza. The police have tapped every phone, so the old network is the only one left: rats.

You play Haru, a young courier rat who wants to earn the clan's cup. Slip through wet alleys, kitchens and neon arcades. Stay in the dark, hide from the lantern light, gnaw through trouble, and get the capsule where it needs to go. Underneath the jobs is a story about family and an old debt between the clan boss Tetsu and a white kitten called Shiro.

Built with Three.js, TypeScript and Vite. Fifty missions across five chapters are planned.

## Screenshots

![Opening cutscene in the ramen kitchen](docs/screenshots/ch1_intro_s1.jpg)
![The cup ceremony with Tetsu](docs/screenshots/m10_cut_s4_drink.jpg)
![The den hub, talking to Ginko](docs/screenshots/den_hub_ginko.jpg)
![Outside the ramen shop in the rain](docs/screenshots/sg_rain_noren.jpg)
![Carrying a capsule through the arcade](docs/screenshots/m04_beat3_arcade.jpg)
![Hiding from the watcher](docs/screenshots/m09_beat3_carry.jpg)

## Run it

You need Node.js 22 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173.

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Type check and build to `dist/` |
| `npm run typecheck` | TypeScript check only |
| `npm test` | Unit tests (Vitest) |
| `npm run verify` | Browser verification scenarios (needs `npx playwright install chromium` once) |

## Controls

Keyboard and mouse:

| Action | Input |
|---|---|
| Move | W A S D |
| Look | Mouse |
| Sprint | Shift |
| Sneak | C or Ctrl |
| Jump | Space |
| Rear up | R |
| Interact | E |
| Gnaw | F |
| Squeak | Q |
| Gadget | G or middle mouse button |
| Dodge | X |
| Attack | Left mouse button |
| Pause | Esc or P |
| Menus | Arrow keys, Enter to confirm, Esc or Backspace to go back |

Gamepad (standard layout):

| Action | Input |
|---|---|
| Move / Look | Left stick / Right stick |
| Jump | A (bottom button) |
| Squeak | B (right button) |
| Interact | X (left button) |
| Gnaw | Y (top button) |
| Gadget | Left bumper |
| Dodge | Right bumper |
| Sprint | Left trigger |
| Attack | Right trigger |
| Rear up | Left stick press |
| Sneak | Right stick press |
| Pause | Menu button |
| Menus | D-pad, A to confirm, B to go back |

Keys can be rebound in the settings menu.

## Project structure

```
src/
  actors/     rat, humans, cats, pups and their AI
  assets/     asset registry, ids and procedural placeholders
  audio/      sound bus and sound playback
  core/       game loop, events, settings, input (keyboard, mouse, gamepad)
  data/       chapters, dialogue, cutscenes, materials, baked data
  debug/      debug API, autopilot and frame probes used by verification
  hub/        the Nezumi-gumi den hub
  meta/       save data, progress, rewards, kitchen
  missions/   mission definitions and per-mission logic
  narrative/  cutscenes, barks and dialogue flow
  physics/    Rapier physics and the rat controller
  render/     lighting, ambient occlusion, baking
  systems/    climbing, gnawing, hiding, balance, cooking
  ui/         HUD, menus, dialogue, cutscene and den screens
  world/      regions, prefabs, connectors, navigation
harness/      design docs, mission and item data, verification tools, backlog
public/assets processed art: textures, decals, icons, portraits, key art, backdrops
docs/         architecture notes and these screenshots
```

See `docs/ARCHITECTURE.md` for the module map and `harness/design/TECH.md` for the technical design.

## Status

Chapter 1, Gutter Born (missions M01, M02, M04, M05, M07, M09 and M10), is playable and has passed its phase gate. The Look and Life phase is in progress: lighting, materials, ambience and sound. Chapters 2 to 5 are planned.

Art and audio arrive step by step. Until a real file is delivered, the game uses procedural placeholders, so everything runs without them.

## License

MIT. See [LICENSE](LICENSE).
