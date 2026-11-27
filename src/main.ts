import { watchHud } from './ui/hud/watchMeter';
import './debug/installRegistry';
import { AI_TRACE } from './actors/ai/aiTrace';
import * as THREE from 'three';
import { assets, type AudioId } from './assets/registry';
import { AudioBus } from './audio/audioBus';
import { watchAway } from './audio/awayWatch';
import { ambienceFor } from './audio/ambienceData';
import { REVERB_FADE, offlineTail, type IrKind } from './audio/reverb';
import type { MusicUpdate } from './audio/music';
import { offlineMusicMix } from './audio/musicPlayer';
import type { Vec3Tuple } from './core/events';
import type { SfxId } from './assets/ids.generated';
import { EYE_RANGE } from './ui/hud/eyes';
import { CONNECTORS } from './world/connectors/defs';
import { DialogueSystem } from './narrative/dialogueSystem';
import { BarkSystem, barkChapterOf } from './narrative/barks';
import { HaruBarks } from './narrative/haruBarks';
import { DialogueQueue } from './narrative/queue';
import { getMissionDef, missionDesign } from './missions/defs';
import { makeCheeseVisual, setCheeseGlint } from './missions/cheeseVisual';
import { MissionRuntime } from './missions/runtime/mission';
import { goalLabel, type MissionResults } from './missions/runtime/results';
import { emptyMissionRecord, save, SAVE_KEY, type Grade } from './meta/save';
import { WARDROBE_SLOTS, WEARABLE, type WardrobeSlot } from './meta/shop';
import { buffEffects, newTips } from './meta/kitchen';
import { dishById } from './systems/cooking';
import { portraitUrlFor, setPortraitVariants } from './ui/dialogue/portraits';
import { KarasuCast } from './actors/crow/karasuCast';
import { PortraitCache } from './ui/dialogue/portraitCache';
import { preloadMissionVoices, type VoiceWindow } from './audio/voicePreload';
import { missionArchetypes, preloadMissionPortraits, type PortraitPreload } from './ui/dialogue/portraitPreload';
import { createSubtitleBox } from './ui/dialogue/subtitles';
import { Game } from './core/game';
import { attachPointerLock, GamepadDevice, InputManager, KeyboardMouseDevice, loadBindings, onePerPoll, RumbleSystem, serializeBindings, type RumblePad } from './core/input';
import { settings } from './core/settings';
import { applyFightFeel } from './core/fightFeel';
import { createHud } from './ui/hud/hud';
import { HOOK_HINT, OnceHints, onceHintKey } from './ui/hud/onceHint';
import { KICK_HINT } from './actors/player/kickHint';
import { ratOverlaps } from './ui/hud/layout';
import { createPauseMenu } from './ui/menu/gameMenus';
import { createResultsScreen } from './ui/menu/resultsScreen';
import type { MenuShell } from './ui/menu/shell';
import { bindSettings } from './ui/settingsApply';
import { nextStoryAfter, STORY_ORDER } from './meta/progress';
import { debugFrameDone, frameStats, installDebugApi, preloadAutopilot } from './debug/api';
import { attachFrameProbe, frameBegin, frameEnd, frameTraceEvents, frameTraceOn, frameTracePush, setSlowFrame, slowFrameWork } from './debug/frameProbe';
import { seedGameRandom } from './core/random';
import { createInputOverlay, inputOverlayWanted, type InputOverlay } from './debug/inputOverlay';
import { createTuningPanel } from './debug/tuningPanel';
import { movePresetName, setMovePreset } from './actors/player/moveTuning';
import { loadUiFonts } from './ui/fonts';
import { createTitleScreen, type TitleScreen } from './ui/title';
import { isQualityLevel, type QualityLevel } from './render/quality';
import { pageDeviceClass, playPreloadAllowed } from './world/backgroundBuilds';
import { initRapier } from './physics/rapier';
import { initNav } from './world/nav/recast';
import { RenderSystem } from './render/renderSystem';
import { createFade } from './ui/fade';
import { createGfxNote } from './ui/gfxNote';
import { createRotatePrompt } from './ui/rotatePrompt';
import { BlackGuard, type CoverId, type CoverReading } from './ui/blackGuard';
import { FrameTruthLog, readCover, type CanvasContent } from './ui/loading/frameTruth';
import { GfxRecovery } from './render/contextGuard';
import { createFreezeFrame } from './ui/freezeFrame';
import { createEndBeat, END_BEAT } from './ui/transition/endBeat';
import { RetryFlow, type RetryHoldPoint } from './ui/retryFlow';
import { RETRY_TIMING } from './missions/runtime/retry';
import { createRetryCard } from './ui/retryCard';
import { browserFullscreen } from './ui/fullscreen';
import { RegionRuntime } from './world/regionRuntime';
import { createBakeHook } from './render/bake';
import { createProbeHook } from './render/probes';
import { createReflectionCardHook } from './render/reflectionCards';
import { createVolumeHook } from './render/volumes';
import { createGlareHook } from './render/glare';
import { createAtmosphereHook } from './render/atmosphere';
import { createCreatureHook } from './world/creatures/creatureSet';
import { lightMotionSync } from './render/lightMotion';
import { createGradeHook } from './render/gradePass';
import { END_CARD_LIFT } from './render/grade';
import { buildTestScene, type TestScene } from './world/testScene';
import { chapterCardKey, chapterCompletedBy, chapterInfo, chapterOf, denNextChapterCard, missionCardChapter, missionChapterNumber, startCardDue as chapterStartCardDue } from './data/chapters';
import { BUTTON_ACTIONS } from './core/input/actions';
import { defaultBindings } from './core/input/bindings';
import type { RebindableAction } from './core/input/labels';
import { applyRebind } from './core/input/rebind';
import { StepHintDirector } from './missions/runtime/stepHintDirector';
import { REGION_DEFS } from './data/regions';
import { createChapterCards } from './ui/chapterCard';
import { FLASHBACK_CARD } from './ui/flashbackCard';
import { LoadingDirector } from './ui/loading/director';
import { painted, prefersReducedMotion } from './ui/loading/inkScreen';
import { createLoadingView } from './ui/loading/loadingScreen';
import { TipPicker } from './ui/loading/tips';
import { STALL_MS, stageLabel, type LoadTrouble } from './ui/loading/watchdog';
import { resumeTarget, takeAutoReload, takeResume, writeResume, type ResumeNote, type ResumeTarget } from './ui/loading/recovery';
import { createCutsceneView } from './ui/cutscene/cutsceneView';
import { createCapsuleKit, type CapsuleKit } from './missions/m04/capsule';
import { CutscenePlayer, type CutsceneResult } from './narrative/cutscenePlayer';
import { hasCutscene, loadCutscene, setCutsceneCameraOverride } from './narrative/cutsceneData';
import { withoutEndCards, type CutsceneDef } from './narrative/cutscene';
import { createOpeningWarm, openingWarmWanted } from './narrative/openingWarm';
import { introIdOf, introSeenKey, missionIntroDue } from './narrative/missionIntro';
import { CutsceneCast } from './narrative/cutsceneCast';
import { nearestSpeaker, otherBodyPoints, speakerBodyPoints, speakerFeet } from './narrative/speakers';
import { TALK_SHOT, talkShotDebug } from './missions/runtime/talkShot';
import { castMember, castMemberAhead } from './hub/clan';
import { findLines, loadDialogue, loadDialogueFile } from './narrative/dialogueData';
import { lineSeconds } from './narrative/dialogue';
import { DenHub } from './hub/denHub';
import { CookingScreen } from './ui/cooking/cookingScreen';
import { gameRandom } from './core/random';
import { continueTarget, endingDone, ENDING_FLAG, ENDING_MISSION, HUB_VARIANT, TWO_SHOT } from './hub/denHubLogic';
import { createCreditsRoll } from './ui/credits/creditsRoll';
import { buildCredits, CLOSING_CARD, CREDITS_MUSIC, CREDITS_SEEN, type CreditsData } from './ui/credits/credits';
import creditsJson from './data/credits.json';
import { isKnownWord } from './world/signage/words';
import { prebuildRatLooks } from './actors/pup/pupEscort';
import { GameplayFx } from './fx/gameplayFx';
import { TouchDevice } from './core/input/touch';
import { createTouchControls } from './ui/touch/touchControls';
import { NO_TOUCH_HUD } from './ui/touch/contextButtons';
import { createFullscreenOffer } from './ui/touch/fullscreenOffer';
import { installNoZoom } from './ui/touch/noZoom';
import { createOpeningPrefetch, registerServiceWorker } from './web/swRegister';

async function boot(): Promise<void> {
  // P7-197: the ship build's service worker (repeat visits download no asset bytes); none in verify and dev builds.
  registerServiceWorker(__SHIP__, import.meta.env.BASE_URL, location.search);
  // P7-372: the title prefetches the opening's files for New Game through that worker (fresh saves only, see below).
  const openingPrefetch = createOpeningPrefetch(__SHIP__, location.search);
  const gameRoot = document.getElementById('game-root') as HTMLElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;
  const game = new Game();
  settings.load();
  const input = new InputManager(loadBindings());
  // P7-295: a phone or tablet shows touch prompts from the start (the title's hint, the first mission hints).
  if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) input.startOnTouch();
  const keyboardMouse = new KeyboardMouseDevice();
  input.addDevice(keyboardMouse);
  const pads = new GamepadDevice();
  input.addDevice(pads);
  // P7-007: touch is one more device: the on screen controls feed it, gameplay reads only actions.
  const touchDevice = new TouchDevice();
  input.addDevice(touchDevice);
  game.addLateSystem(() => input.endStep());
  attachPointerLock(gameRoot, () => game.scene === 'test');
  // P3-037: the click that grabs the pointer lock is never an attack (left mouse) or any other mouse action.
  keyboardMouse.lockClick = { target: gameRoot, canRequest: () => game.scene === 'test' };

  // `?quality=` (verification) wins over the saved setting.
  const urlQuality = new URLSearchParams(location.search).get('quality');
  const render = new RenderSystem(gameRoot, isQualityLevel(urlQuality) ? urlQuality : settings.graphics.quality);
  const renderer = render.renderer;
  render.setSize(window.innerWidth, window.innerHeight);

  await Promise.all([initRapier(), initNav()]); // both WASM modules must be ready before any physics world or navmesh exists
  await assets.init(import.meta.env.BASE_URL);
  // P7-198: the build's compressed twins (KTX2 textures, Opus or AAC audio) where this device takes them. `?ktx2=0` keeps
  // the webp textures and `?audioalt=0|webm|m4a` the delivered audio or forces a twin (A/B checks).
  {
    const q = new URLSearchParams(location.search);
    const alt = q.get('audioalt');
    await assets.useCompressed(renderer, { textures: q.get('ktx2') !== '0', audio: alt === '0' ? null : alt === 'webm' || alt === 'm4a' ? alt : 'probe' });
  }
  await assets.preloadModels(); // rigged character models the manifest lists (P2-042); none today is the normal case
  let world: TestScene = buildTestScene(window.innerWidth / window.innerHeight);
  render.setScene(world.scene, world.camera, null);
  // P7-249: the P0 test scene (plain boxes, untextured for its first frames) is the world until a region loads. It is never
  // drawn on its own: Anmol saw its cubes at boot before the title came up. It is drawn only when no story mission is built
  // (startStory's fallback) or a debug camera is set on it. Negative control `bootdraw=1`: drawn from the first frame.
  const bootScene = world.scene;
  const bootWorld = world;
  let bootSceneShown = new URLSearchParams(location.search).get('bootdraw') === '1';
  if (bootSceneShown) bootWorld.dress?.();
  // Story screens (P2-111, P2-112): the loading screen covers every region and mission change that takes long, the chapter
  // card opens each chapter. Debug and automated pages keep a fixed tip order (seeded) so verify runs repeat.
  const automated = new URLSearchParams(location.search).has('debug') || navigator.webdriver === true;
  const loadingView = createLoadingView(uiRoot, { imageUrl: (id) => assets.getImageUrl(id), glyphs: input });
  const tips = new TipPicker(undefined, automated ? 0x7195 : Date.now() >>> 0);
  // The plain black overlay: quick walks between regions and the caught flow (P2-113) share it.
  const blackFade = createFade(uiRoot);
  // P2-182: quick region swaps hold the last drawn frame over the canvas instead of a dip to black.
  const freezeFrame = createFreezeFrame(gameRoot, (cb) => render.afterNextRender(cb));
  const loading = new LoadingDirector({
    view: loadingView,
    fade: blackFade,
    freeze: freezeFrame,
    tips,
    reducedMotion: prefersReducedMotion,
    // A walk between regions names the region it goes to; the chapter is the running mission's.
    travelInfo: (region) => ({ title: REGION_DEFS[region]?.name ?? region, chapter: missionCardChapter(missions.facts().id) }),
    // P4-070: a stage over 20 s or a failed load: the stuck panel with Retry (a stale page reloads by itself once).
    onTrouble: (t) => onLoadTrouble(t),
    watchPaused: () => chapterCards.visible,
    // P7-175: a story change to the region in play dips to black instead of showing the loading screen.
    residentRegion: () => (game.scene === 'title' ? null : (regions.regionId ?? null)),
  });
  const chapterCards = createChapterCards(uiRoot, { input, imageUrl: (id) => assets.getImageUrl(id) });
  // P6-040: the ending credits roll (src/data/credits.json; the music and sound sections from the delivered audio).
  const creditsRoll = createCreditsRoll(uiRoot, { input, imageUrl: (id) => assets.getImageUrl(id) });
  const creditsBlocks = () => buildCredits(creditsJson as unknown as CreditsData, assets.deliveredAudio(), isKnownWord);
  // P4-071: the mission end beat (camera onto Haru, the music's resolve, the "Mission complete" title, then the results card).
  const endBeat = createEndBeat(uiRoot, { fade: blackFade, reducedMotion: prefersReducedMotion });
  const regions = new RegionRuntime(
    render,
    () => window.innerWidth / window.innerHeight,
    (w) => {
      world = w;
    },
    game,
    input,
    loading.fadeApi,
    save,
  );
  // P2B-006: baked AO and bounce on each region's static meshes (every preset since P7-182; off with ?bake=0).
  regions.addBuildHook(createBakeHook(() => render.quality, location.search));
  // P2B-007: the region's light probe grid for its characters (flat ambient with ?probes=0 or without a file).
  regions.addBuildHook(createProbeHook(location.search));
  // P2B-009: Medium's reflection cards (emissive signs, lamps and vending displays mirrored in wet floors and puddles).
  regions.addBuildHook(createReflectionCardHook(() => render.quality));
  // P2B-024: the region's light shafts and dust motes (drawn on Medium and High).
  regions.addBuildHook(createVolumeHook(() => render.quality));
  // P2B-032: the region's glare sources (data only; the glare effect lives in the post stack).
  regions.addBuildHook(createGlareHook());
  // P2B-025: the region's drips and steam (one draw each).
  regions.addBuildHook(createAtmosphereHook(() => render.quality));
  // P2B-028: the region's small creatures (moths at the lamps, cockroaches on the floor; at most two draws).
  regions.addBuildHook(createCreatureHook());
  // P2B-010: the region's colour grade LUT, built and uploaded ahead (every preset since P7-182; none with ?grade=off).
  regions.addBuildHook(createGradeHook(render));
  // P3-031: rat looks a mission spawns at run time (M16's pups in the dusk alley): their body shapes are made here, one a slice.
  regions.addBuildHook(async ({ built, slice, background }) => {
    for (const look of built.prebuildRats ?? []) {
      prebuildRatLooks([look]);
      if (background) await slice();
    }
  });
  save.load();
  // P2B-011: the probe's clock is the sim; the master meter is polled on debug pages only. `mute=1` silences the master bus.
  const audioQuery = new URLSearchParams(location.search);
  const audio = new AudioBus({ urlFor: (id) => assets.getAudioUrl(id as AudioId), now: () => game.loop.simTime, meter: audioQuery.has('debug') });
  if (audioQuery.get('mute') === '1') audio.setMuted(true);
  audio.attach(game.bus);
  // P2B-026: the arcade's train light sweep peaks with the train's rumble (the one-shot's swell, same sim clock).
  lightMotionSync.train = () => audio.ambienceShots.swell('train');
  // P2B-013: each region's reverb IR is made in its build hook (a connector trip's background build), not in the swap.
  // P3-038: a background build (a connector trip) makes it a step a frame; a load under the loading screen makes it now.
  regions.addBuildHook(({ built, slice, background }) => audio.reverb.prepare(built.reverb, background ? slice : undefined));
  // P3-043: the region's placeholder ambience loops and one-shot takes (its drips' too) are synthesized here, not at the
  // first voice start in a frame (the same rule as the reverb: one a step in a background build, all now otherwise).
  regions.addBuildHook(({ id, built, slice, background }) => {
    const a = ambienceFor(id, built.ambience ?? []);
    const shots = [...a.oneShots.map((o) => o.id), ...(built.drips ?? []).flatMap((d) => (d.sfx ? [d.sfx] : []))];
    return audio.prepareAmbience(a.loops.map((l) => l.id), shots, background ? slice : undefined);
  });
  // P2B-014: occlusion rays go through the current region's physics world (and its sound only boxes).
  audio.setSoundRay((from, to) => regions.soundRay(from, to));
  const listenerDir = new THREE.Vector3();
  const listenerCam = new THREE.Vector3();
  const speakerCam = new THREE.Vector3();
  const listenerFwd: [number, number, number] = [0, 0, -1];
  const listenerUp: [number, number, number] = [0, 1, 0];
  const camPos: [number, number, number] = [0, 0, 0];
  game.addSystem(() => {
    audio.setLowQuality(render.quality.level === 'low');
    // P2B-018: the region ambience follows the time of day and weather now (rain loops ease with the weather) and Low.
    audio.setAmbienceConditions(render.variant.time, render.variant.weather, render.quality.level === 'low');
    world.camera.getWorldDirection(listenerDir);
    listenerFwd[0] = listenerDir.x;
    listenerFwd[1] = listenerDir.y;
    listenerFwd[2] = listenerDir.z;
    listenerUp[0] = world.camera.up.x;
    listenerUp[1] = world.camera.up.y;
    listenerUp[2] = world.camera.up.z;
    const p = regions.playerFeet();
    if (p) audio.setListener(p, listenerFwd, listenerUp);
    // P2B-012: the ambience mixer hears from the camera (position and yaw); fades, distances, starts and stops.
    world.camera.getWorldPosition(listenerCam);
    camPos[0] = listenerCam.x;
    camPos[1] = listenerCam.y;
    camPos[2] = listenerCam.z;
    audio.update(p ? camPos : undefined, listenerFwd);
  });
  // P2B-012: each region load (a swap, a connector hand over) cross-fades the ambience to the new region's sources; the
  // title stops it (quit to title), leaving the title starts the loaded region's again.
  // P2B-013: the wet bus cross-fades to the new region's space: 0.6 s into or out of a connector, 1.0 s otherwise.
  const isConnector = (id: string | null): boolean => id !== null && CONNECTORS.some((c) => c.id === id);
  // P2B-018: the region's authored beds, spots and one-shots (src/data/ambience.json) plus any its build lists.
  const setRegionAmbience = (id: string): void => {
    const a = ambienceFor(id, regions.ambience());
    audio.setAmbience(id, a.loops, a.oneShots);
  };
  // P6-011: the raid adds its own bed (the arcade's rain and shouts) and takes it away again.
  game.bus.on('raid:state', () => {
    if (game.scene !== 'title' && regions.regionId) setRegionAmbience(regions.regionId);
  });
  let reverbRegion: string | null = null;
  game.bus.on('region:loaded', ({ id }) => {
    if (game.scene !== 'title') setRegionAmbience(id);
    audio.reverb.setSpace(regions.reverbSpace(), isConnector(id) || isConnector(reverbRegion) ? REVERB_FADE.connector : REVERB_FADE.region);
    reverbRegion = id;
  });
  game.bus.on('scene:change', ({ scene, from }) => {
    if (scene === 'title') {
      audio.stopAmbience();
      audio.reverb.setSpace(null, REVERB_FADE.region);
    } else if (from === 'title' && regions.regionId && audio.ambience.regionId === null) {
      setRegionAmbience(regions.regionId);
      audio.reverb.setSpace(regions.reverbSpace(), REVERB_FADE.region);
    }
  });
  // P2-134: portraits are decoded before they show (preloaded per mission under its loading screen; a late one stays hidden).
  const portraitCache = new PortraitCache();
  let portraitPreload: PortraitPreload | null = null;
  /** P7-357: the rolling window of the running mission's voice clips (fed by every line said). */
  let voiceWindow: VoiceWindow | null = null;
  game.bus.on('dialogue:line', (e) => voiceWindow?.advance(e.line));
  const subtitleBox = createSubtitleBox(uiRoot, (speaker, lineId) => portraitUrlFor(speaker, (id) => assets.getImageUrl(id), lineId), input, portraitCache);
  const dialogue = new DialogueSystem(game.bus, audio, subtitleBox);
  // AI barks on state changes (CH<n>_bark_<archetype>_<state> for the active mission's chapter, then CH1, then a built in
  // fallback), played only when no other dialogue is up. `missions` is declared below; barks only fire once it runs.
  const barks = new BarkSystem(game.bus, new DialogueQueue(dialogue), { chapter: () => barkChapterOf(missions.facts().id), now: () => game.loop.simTime });
  game.addSystem(() => barks.step());
  // P6-003: Haru's own reaction lines (a near miss, a long fall, cold water, a won fight, a perfect dodge), through the barks above.
  new HaruBarks(game.bus, { now: () => game.loop.simTime, active: () => missions.facts().id !== null });
  const onResize = (): void => {
    render.setSize(window.innerWidth, window.innerHeight);
    world.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // Fullscreen (P2-075): the setting follows the real state (Escape out of fullscreen turns it off); a saved "on" comes
  // back on the first click or key press, since a browser only enters fullscreen from a user gesture.
  const fullscreen = browserFullscreen();
  fullscreen.subscribe((on) => {
    if (settings.display.fullscreen !== on) settings.setDisplay({ fullscreen: on });
    onResize(); // the resize event follows too; this makes the canvas and the HUD match at once
    requestAnimationFrame(onResize);
    title?.shell.refresh();
    pause.refresh();
  });
  if (settings.display.fullscreen && fullscreen.supported) {
    const again = (): void => {
      window.removeEventListener('pointerdown', again, true);
      window.removeEventListener('keydown', again, true);
      if (settings.display.fullscreen) void fullscreen.enter();
    };
    window.addEventListener('pointerdown', again, true);
    window.addEventListener('keydown', again, true);
  }

  // Controller rumble (P2-075) on the pad used last: stomps, landings by fall height, detection, hits.
  const rumble = new RumbleSystem(game.bus, {
    pad: () => pads.activePad() as RumblePad | null,
    padActive: () => input.lastDevice === 'gamepad',
    enabled: () => settings.controls.rumble,
    strength: () => settings.controls.rumbleStrength,
    playerFeet: () => regions.playerFeet(),
    landing: () => {
      const l = regions.playerSnapshot()?.lastLanding;
      return l ? { height: l.height, kind: l.kind } : null;
    },
    now: () => performance.now(),
  });

  game.addSystem(() => world.update(game.loop.simTime));
  // P5-055: the gameplay VFX kit (landing dust, splash and wake, gnaw chips, hit spark, skid scuff, pickup sparkle): one
  // pooled instanced draw fed by bus events, stepped on the sim clock, drawn each frame after the camera is posed.
  const fxBuf = new THREE.Vector2();
  const gameplayFx = new GameplayFx({
    bus: game.bus,
    scene: () => world.scene,
    camera: () => world.camera,
    quality: () => render.quality.level,
    reducedMotion: () => render.reducedMotion,
    calm: () => !render.lightningEnabled,
    exposure: () => renderer.toneMappingExposure,
    bufferHeight: () => renderer.getDrawingBufferSize(fxBuf).y,
    now: () => game.loop.simTime,
    player: () => regions.playerSnapshot() ?? null,
    playerBody: () => regions.playerSkinnedBody(),
  });
  game.addSystem((dt) => gameplayFx.step(dt));
  /** P7-397: drops the title's warm of the opening (its programs are the old preset's) on a preset change. */
  let dropOpeningWarm: (() => void) | null = null;
  const setQuality = (l: QualityLevel): void => {
    if (l !== render.quality.level) dropOpeningWarm?.();
    regions.setQuality(l);
  };
  bindSettings(settings, { audio, dialogue, render, setQuality, appliedQuality: () => render.quality.level, setMovePreset: (n) => void setMovePreset(n), doc: document });
  let overlay: InputOverlay | null = null;
  let title: TitleScreen | null = null;
  /** The title screen is dismissed and the loop runs (also after a quit to title and back). */
  const startGame = (): void => {
    if (game.scene !== 'title') return;
    game.setScene('test');
    game.setPaused(false);
    void title?.hide(loading.visible || chapterCards.visible); // under a story screen the title just goes
  };
  const missions = new MissionRuntime({
    host: {
      bus: game.bus,
      addSystem: (fn) => game.addSystem(fn, 'mission'),
      ensurePlaying: startGame,
      regionId: () => regions.regionId,
      loadRegion: async (id, variant, spawn, o) => {
        // P2-112: behind the loading screen when the load will take long (progress from the region loader). A caught flow
        // reload (P2-113, `quiet`) runs under its black fade: the screen only when the load is truly slow.
        const f = missions.facts();
        // P2-134: every portrait the mission can show (its dialogue and its barking humans) decodes while the region loads,
        // under the same screen (cached: a checkpoint reload finds them ready at once). The region's own guards are added
        // after the load without holding the start (the subtitle box hides a portrait until it is decoded).
        const mission = f.id;
        const def = mission ? getMissionDef(mission) : undefined;
        const imageUrl = (pid: string): string | null => assets.getImageUrl(pid);
        setPortraitVariants(def?.portraits ?? null);
        // P7-357: and its first voice clips (the rest roll in as the lines are said), so a slow network never plays a line late.
        const voices = mission ? preloadMissionVoices({ mission, loadFile: loadDialogueFile, preload: (ids, o) => audio.preloadVoices(ids, o) }) : null;
        const portraits = mission && def ? preloadMissionPortraits({ mission, archetypes: missionArchetypes(def), cache: portraitCache, imageUrl }) : null;
        // P6-039: a story cut (M50's rooftops to the den) always covers the swap with the loading screen and its tip.
        if (o?.story) await loading.cover({ region: id, title: f.title ?? REGION_DEFS[id]?.name ?? id, chapter: missionCardChapter(f.id) }, { story: true });
        await loading.run({ kind: 'mission', region: id, title: f.title ?? REGION_DEFS[id]?.name ?? id, chapter: missionCardChapter(f.id), ...(o?.quiet ? { quiet: true } : {}) }, async (progress) => {
          await regions.load(id, variant, { ...(spawn ? { spawn } : {}), ...(o?.face ? { face: o.face } : {}), onProgress: progress });
          voiceWindow = voices ? await voices : null;
          if (!portraits || !mission) return;
          const pre = await portraits;
          portraitPreload = pre;
          const guards = regions.aiInfo().map((g) => g.archetype).filter((a) => !pre.archetypes.includes(a));
          if (guards.length > 0) {
            void preloadMissionPortraits({ mission, archetypes: [...pre.archetypes, ...guards], cache: portraitCache, imageUrl }).then((r) => {
              portraitPreload = r;
            });
          }
        });
        world.resize(window.innerWidth, window.innerHeight);
      },
      playerFeet: () => regions.playerFeet(),
      lineClear: (a, b) => regions.lineClear(a, b),
      anchor: (name) => regions.anchorPos(name),
      links: () => regions.linkSpots(),
      travel: (via, to, mode) => regions.travel(via, { ...(to ? { to } : {}), ...(mode ? { mode } : {}) }),
      placePlayer: (anchor) => regions.respawn(anchor),
      addInteractable: (i) => regions.addInteractable(i),
      muteInteractable: (id) => regions.muteInteractable(id),
      holdCarry: (ids) => regions.holdCarry(ids),
      lendGadget: (id) => regions.lendGadget(id),
      lendThrowable: (id) => regions.lendThrowable(id),
      huntShiro: (list, spots) => regions.huntShiro(list, spots),
      spawnCatWalker: (spec) => regions.spawnCatWalker(spec, spec.hold),
      driveCatWalker: (id, o) => regions.driveCatWalker(id, o),
      shiroCue: (cue) => regions.shiroCue(cue),
      spawnCrowd: (count, seed) => regions.spawnCrowd({ count, ...(seed ? { seed } : {}) }),
      crowdPositions: () => regions.crowdPositions(),
      prepareActors: (looks) => regions.prepareActorShapes(looks),
      shiroInfo: () => regions.shiroInfo()[0] ?? null,
      // P5-022: the hired market cat (MissionScriptHost.marketCat).
      spawnMarketCat: (spec) => regions.spawnMarketCat(spec),
      marketCatInfo: () => regions.marketCatInfo(),
      // P5-023: Ginko the ally (MissionScriptHost.ally): at an anchor (its yaw unless given) or behind the rat.
      spawnAlly: (o) => {
        const snap = regions.playerSnapshot() ?? null;
        const pose = o.anchor ? regions.anchorPose(o.anchor) : null;
        if (o.anchor && !pose) return null;
        const at = pose?.pos ?? snap?.pos ?? null;
        if (!at) return null;
        return regions.spawnAlly({
          at,
          yaw: o.yaw ?? pose?.yaw ?? snap?.yaw ?? 0,
          ...(o.behind !== undefined ? { behind: o.behind } : {}),
          ...(o.pips !== undefined ? { pips: o.pips } : {}),
          ...(o.commands !== undefined ? { commands: o.commands } : {}),
          ...(o.order ? { order: o.order } : {}),
          ...(o.nav ? { nav: true } : {}),
        });
      },
      allyAct: (op) => regions.allyAct(op),
      allyInfo: () => regions.allyInfo(),
      removeActor: (id) => regions.removeActor(id),
      addObject: (o) => regions.addObject(o),
      addGnawable: (g) => regions.addGnawable(g),
      spawnGas: (spec) => {
        const id = regions.spawnGas(spec);
        return () => void (id && regions.removeGas(id));
      },
      addColliders: (descs, tag) => regions.addColliders(descs, tag),
      spawnActors: (list) => regions.spawnActors(list),
      startRaid: () => regions.startRaid(),
      startMorning: () => regions.startMorning(),
      addProps: (specs) => regions.addProps(specs),
      carryProp: (spec) => regions.carryProp(spec),
      takeProp: (id) => regions.takeProp(id),
      stowProp: (id) => regions.stowProp(id),
      carrying: () => regions.carryingId(),
      guardInfo: () => regions.aiInfo(),
      tipGuard: (id, spots, maxSeconds) => regions.tipGuard(id, spots, maxSeconds),
      actGuard: (id, act) => regions.actGuard(id, act),
      seatGuard: (id, seat) => regions.seatGuard(id, seat),
      routeGuard: (id, route, mode) => regions.routeGuard(id, route, mode),
      stageRegion: (args) => regions.cutsceneStage(args),
      // P2-034: a mission's stove cook spot (M10): the minigame over the paused game, Miso's tips for step kinds the save
      // has not seen (marked seen as they show), the mission's own tip and grade lines; nothing paid or used up.
      openCooking: (dish, o) =>
        cooking.open(dish, {
          seed: Math.floor(gameRandom() * 0x100000000),
          tips: newTips(dishById(dish)?.steps ?? [], save.get().tipsSeen),
          ...(o.tipLines ? { tipLines: o.tipLines } : {}),
          ...(o.gradeLines ? { gradeLines: o.gradeLines } : {}),
          onTip: (kind) => {
            save.update((d) => {
              if (!d.tipsSeen.includes(kind)) d.tipsSeen.push(kind);
            });
            o.onTip?.(kind);
          },
          onDone: (r) => {
            const res = r ? { dish: r.dish, grade: r.grade, score: r.score } : null;
            if (res) game.bus.emit('cook:done', res);
            o.onDone(res);
          },
        }),
      spawnCats: (list) => regions.spawnCats(list),
      catInfo: () => regions.catInfo(),
      spawnEscort: (spec) => regions.spawnEscort(spec),
      escortInfo: () => regions.escortInfo(),
      spawnPups: (spec) => regions.spawnPups(spec),
      spawnPrisoners: (spec) => regions.spawnPrisoners(spec),
      spawnKitten: (spec) => regions.spawnKitten(spec),
      kittenInfo: () => regions.kittenInfo(),
      kittenAct: (op) => regions.kittenAct(op),
      spawnRivals: (list) => regions.spawnRivals(list),
      rivalInfo: () => regions.rivalInfo()?.rats ?? [],
      callOffRivals: (ids) => regions.callOffRivals(ids),
      rivalCarry: (id, carry) => regions.rivalCarry(id, carry),
      holdRival: (id, sec) => regions.holdRival(id, sec),
      crowTeach: (o) => regions.crowTeach(o),
      crowsCalm: (secs) => regions.crowsCalm(secs),
      cameraHint: (h) => regions.cameraHint(h),
      pupCounts: () => regions.pupCounts(),
      prisonerCounts: () => regions.prisonerCounts(),
      runPrisoner: (id, path, speed, endYaw) => regions.runPrisoner(id, path, speed, endYaw),
      sneaking: () => regions.playerSneaking(),
      setWater: (zone) => regions.water.set(zone),
      removeWater: (id) => void regions.water.remove(id),
      setNeeded: (ids) => regions.manager.setNeeded(ids),
      // P7-356: on a phone or the Low preset the next region is not built during play (each build slice there is a visible
      // hitch); the trip builds it under its cover instead.
      preload: (id) => (playPreloadAllowed(pageDeviceClass(render.quality.level)) ? regions.manager.preload(id, regions.manager.variantFor(id, regions.currentVariant())) : Promise.resolve()),
      // P2-032: cutscene objectives play on the sequencer when a cutscene file exists.
      // P4-093: a finale that keeps its chapter cards for after the results plays without them (the story flow shows them).
      playCutscene: (id) => (hasCutscene(id) ? playCutscene(id, { finale: isFinaleCut() }) : null),
      stopCutscene: () => cutscenes.stop(),
      // P4-074: a spoken line's speaker must stand near the player, or near the camera in a cutscene.
      speakerNear: (speaker) => {
        const feet = regions.playerFeet();
        const from: Vec3Tuple[] = feet ? [feet] : [];
        if (cutscenes.playing) {
          world.camera.getWorldPosition(speakerCam);
          from.push([speakerCam.x, speakerCam.y, speakerCam.z]);
        }
        return from.length ? nearestSpeaker(world.scene, speaker, from) : null;
      },
      cutsceneStill: () => cutscenes.still,
      // P4-084: the talk two-shot of a mission talk objective (Haru and the speaker side by side while its lines play).
      talkShot: {
        playerFeet: () => regions.playerFeet(),
        speakerFeet: (speaker, from) => speakerFeet(world.scene, speaker, from),
        // Attempt 2: each rat's drawn body (rump and tail included), so the shot keeps the whole rat off the HUD.
        bodyPoints: (who, near) => (who === null ? regions.playerBodyPoints() : speakerBodyPoints(world.scene, who, near)),
        others: (haru, at) => otherBodyPoints(world.scene, [(haru[0] + at[0]) / 2, Math.min(haru[1], at[1]), (haru[2] + at[2]) / 2], TALK_SHOT.others, [haru, at], [regions.playerSkinnedBody()]),
        aspect: () => world.camera.aspect || 16 / 9,
        // Attempt 2: also a pillar or wall edge between the lens and the pair over the frame's middle (the target is
        // `TWO_SHOT.lookUp` over the pair's floor).
        blocked: (p) => regions.stillShotBlocked(p, world.camera.aspect || 16 / 9, p.target[1] - TWO_SHOT.lookUp),
        setCamera: (pose) => regions.setCutsceneCamera(pose),
        busy: () => (cutscenes.playing ? 'cutscene' : regions.cameraHeld()),
        // Attempt 3: the pups and an escort hold still while a talk plays (none walks into the shot).
        hold: (on) => regions.holdFollowers(on),
        // P4-095: a held move stick is a walking Haru (no cut, no guard re-pick until he stands).
        moving: () => {
          const m = input.axis('move');
          return Math.hypot(m.x, m.y) > 0.1;
        },
      },
      // P2-113: every fail goes back to the checkpoint through the caught flow (hold, fade, reload, toast).
      retryCover: (info, reload, ahead) => retryFlow.run(info, reload, ahead),
      // P7-108: the retry's region built and compiled under the fade (a fresh copy, swapped in under the black).
      retryAhead: (id, variant, fadeMs) => regions.retryAhead(id, variant, fadeMs),
      // P7-171: Settings, Gameplay: Offer skip after 3 tries.
      skipEnabled: () => settings.gameplay.offerSkip,
      // P5-054: who a catch's `by` is, for the toast ("The cook saw you") and the catch cam.
      captor: (by, how) => regions.captor(by, how),
      // P4-010: a flashback (era past) opens on the "Thirty years ago" card over its first frame; the rat waits under it.
      flashbackCard: async () => {
        input.setGameplayMuted(true);
        try {
          await chapterCards.showText(FLASHBACK_CARD);
        } finally {
          input.setGameplayMuted(cutscenes.playing);
        }
      },
    },
    dialogue,
    save,
    defs: getMissionDef,
    design: missionDesign,
    cheeseVisual: makeCheeseVisual,
    cheeseGlint: setCheeseGlint,
    // P4-074: the speaking rats a mission stands in its regions (`MissionDef.cast`), drawn as the den hub's clan.
    castBody: (who) => (who === 'karasu' ? new KarasuCast() : castMember(who)),
    // P7-406: made ahead under a story start's cover (shapes in the worker, a painted frame per outfit piece).
    castBodyAhead: async (who) => (who === 'karasu' ? new KarasuCast() : castMemberAhead(who, () => painted())),
  });

  // P2-164: a connector trip builds and compiles what the running mission adds on arrival together with the next region.
  regions.setArrivalForecast((id) => missions.arrivalFor(id));
  // P2B-003: a region's pooled carrier lights are shown only for a load whose mission brings a carried light.
  regions.setCarrierForecast((id) => missions.needsCarriedLights(id));
  // P4-050: the actors a mission adds at run time are meshed in workers and compiled with the region's load.
  regions.setRuntimeActorForecast((id) => missions.runtimeActors(id));
  // P4-010: the rat the player is at a load: the mission's playAs (young Tetsu in a flashback), else Haru.
  // P4-029: by the era of the load (M24's broth scene in the present den is Haru's).
  regions.setPlayerForecast((era) => missions.playerRat(era));

  // P2-017: the dish buff in the save works only while a mission runs (it waits in the den, it is used up when the mission
  // is completed): the rat's tuning and the guards' sight follow it after every load, mission event and save change.
  const syncBuff = (): void => {
    const st = missions.status;
    const on = st === 'starting' || st === 'running' || st === 'retrying';
    regions.setBuff(on ? buffEffects(save.get().buff) : null);
  };
  game.bus.on('region:loaded', syncBuff);
  game.bus.on('mission:event', syncBuff);
  save.subscribe(syncBuff);

  // P3-006: full health pips at a mission start, a checkpoint restart (the caught flow, a knock out) and when a mission ends.
  game.bus.on('mission:event', (e) => {
    if (e.type === 'start' || e.type === 'restart' || e.type === 'complete' || e.type === 'fail') regions.refillHealth();
    // P4-007: the throwables are per job: full at a start and at every checkpoint restart (a retry gives them back).
    if (e.type === 'start' || e.type === 'restart') regions.refillPouch();
    // P4-017: Dancing Bonito's one sniff per cat is per mission (a checkpoint restart keeps who used theirs).
    if (e.type === 'start' || e.type === 'complete' || e.type === 'fail') regions.resetCatDistract();
    // P4-009: the hide spots Shiro learned are per mission (the caught flow's restarts keep them).
    if (e.type === 'start' || e.type === 'complete') regions.resetShiroMemory();
  });
  // A knock out (P2-058) restarts a running mission from its checkpoint; in free roam the region puts the rat back itself.
  regions.onKnockout = (cause) => missions.knockout(cause);
  // The rat's head glances at the objective when it is close (P2-057).
  regions.objectiveSource = () => missions.objectiveTarget();

  // ---- The den hub between missions (P2-026) ------------------------------------------------------------------------
  const denTitle = REGION_DEFS['den']?.name ?? 'Den';
  const hub = new DenHub({
    bus: game.bus,
    save,
    input,
    uiRoot,
    hudRoot,
    imageUrl: (id) => assets.getImageUrl(id),
    portraitUrl: (speaker) => portraitUrlFor(speaker, (id) => assets.getImageUrl(id)),
    loadDen: async (spawn, populate) => {
      await loading.run({ kind: 'mission', region: 'den', title: denTitle, chapter: chapterOf(save.get().lastMission) }, async (progress) => {
        await regions.load('den', { ...HUB_VARIANT }, { spawn, onProgress: progress });
        await populate();
      });
      world.resize(window.innerWidth, window.innerHeight);
    },
    addObject: (o) => regions.addObject(o),
    addInteractable: (i) => regions.addInteractable(i),
    addColliders: (descs, tag) => regions.addColliders(descs, tag),
    playerFeet: () => regions.playerFeet(),
    dialogue: {
      play: (id) => dialogue.play(id),
      get active() {
        return dialogue.active;
      },
    },
    mission: (id) => {
      const def = getMissionDef(id);
      return { built: def !== undefined, firstObjective: def?.objectives[0]?.text ?? null, optional: def?.optional ? goalLabel(def.optional.text) : null, cheese: def ? def.cheese.length : null };
    },
    setCardOpen: (open) => {
      if (open) {
        game.setPaused(true);
        try {
          document.exitPointerLock();
        } catch {
          /* not locked */
        }
        return;
      }
      game.setPaused(false);
      input.endStep(); // the confirm press that closed the card must not become a jump
    },
    startMission: (id) => void startStory(id),
    now: () => game.loop.simTime,
    aspect: () => window.innerWidth / Math.max(1, window.innerHeight),
    cameraProbe: (pos, target, clearance) => regions.cameraProbe(pos, target, clearance),
    setTalkCamera: (pose) => regions.setCutsceneCamera(pose),
    // P2-016 hook for P2-017 (the stove's Cook entry): opens the minigame for a dish.
    openCooking: (dish, onDone, o) => cooking.open(dish, { seed: Math.floor(gameRandom() * 0x100000000), onDone, ...(o?.tips ? { tips: o.tips } : {}), ...(o?.onTip ? { onTip: o.onTip } : {}) }),
    lineText: async (id) => (await loadDialogue(id))?.lines[0]?.text ?? null,
    // P2-027: the shop's purchase jingle, and the wardrobe preview turning Haru where he stands.
    sfx: (id) => audio.sfx(id),
    placePlayer: (feet, yaw) => void regions.placePlayer(feet, yaw),
    playerYaw: () => regions.playerSnapshot()?.yaw ?? null,
  });
  game.addSystem((dt) => hub.step(dt));

  // ---- Cooking minigame (P2-016) ---------------------------------------------------------------------------------------
  // The game is paused under it (the paused state from before is put back on close); it runs on the render frame clock.
  let cookWasPaused = false;
  const cooking = new CookingScreen({
    input,
    uiRoot,
    imageUrl: (id) => assets.getImageUrl(id),
    portraitUrl: (speaker) => portraitUrlFor(speaker, (id) => assets.getImageUrl(id)),
    reducedMotion: prefersReducedMotion,
    setOpen: (open) => {
      if (open) {
        cookWasPaused = game.loop.paused;
        game.setPaused(true);
        try {
          document.exitPointerLock();
        } catch {
          /* not locked */
        }
        return;
      }
      game.setPaused(cookWasPaused || pause.visible || resultsScreen.shell.visible);
      input.endStep(); // the press that closed it must not become a jump
    },
    blocked: () => pause.visible || loading.visible || loading.dipping || chapterCards.visible,
    sfx: (id) => audio.sfx(id),
    lineText: async (id) => (await loadDialogue(id))?.lines[0]?.text ?? null,
    // P2-017: Obaa Miso's tip or grade line on the cooking card is a dialogue line like any other (events, voice).
    lineShown: (id, text) => {
      void loadDialogue(id).then((def) => {
        const l = def?.lines[0];
        game.bus.emit('dialogue:line', { speaker: l?.speaker ?? 'miso', text, index: 0, total: 1, dialogue: id, line: l?.id ?? null, seconds: 3 });
        audio.speak({ voice: l?.voice, speaker: l?.speaker ?? 'miso', text, emotion: l?.emotion, seconds: 3, key: l?.id });
      });
    },
    lineEnded: (id) => {
      audio.hushChatter();
      audio.stopVoice(); // P7-357
      game.bus.emit('dialogue:end', { id });
    },
  });

  // P4-007: no throws in the den hub; outside a job the throwables are full again at every load (a job refills them itself).
  regions.throwAllowed = () => !hub.isActive;
  game.bus.on('region:loaded', () => {
    const st = missions.status;
    if (st !== 'starting' && st !== 'running' && st !== 'retrying') regions.refillPouch();
  });

  // P4-067 fight feel: a hit that lands holds the whole world a moment (hit stop) and a perfect dodge slows it (game time, so
  // every step after it is the same as without it).
  // P7-111: with Reduce motion on, neither one reaches the loop (the event still fires for the hit's other readers).
  game.bus.on('fight:feel', (e) => {
    applyFightFeel(game.loop, e, settings.access.reduceMotion);
  });

  // ---- HUD, pause menu, results, title flow --------------------------------------------------------
  // P5-078: one-time movement hints (once per save, `eventsSeen` `hint:<id>`): up on the tracker's hint line for
  // `KICK_HINT.show` sim s, or until the move is done (a wall kick takes the chimney hint down).
  const onceHints = new OnceHints();
  game.bus.on('player:hint', ({ id, text, every, secs }) => {
    const key = onceHintKey(id);
    const seen = save.get().eventsSeen.includes(key);
    // P7-178: an `every` hint (M22's taught crow dive) shows each time its moment comes, not once per save.
    if (seen && !every) return;
    if (!seen) save.update((d) => void d.eventsSeen.push(key));
    const show = secs ?? KICK_HINT.show;
    onceHints.show(id, text, game.loop.simTime, show);
    game.bus.emit('hud:hint', { id, text, ms: show * 1000 });
  });
  game.bus.on('player:mode', ({ reason }) => {
    if (reason === 'wall_kick') onceHints.clear(KICK_HINT.id);
    // P7-172: the Thread-Line's teach hint goes once the line has caught a hook.
    if (reason === 'hook_grab') onceHints.clear(HOOK_HINT.id);
  });
  // P7-172 (Anmol 2026-11-10): the first Hook prompt of a save teaches the gadget button on the hint line (once per save).
  game.bus.on('interact:focus', ({ id }) => {
    if (id?.startsWith('hook:')) game.bus.emit('player:hint', { id: HOOK_HINT.id, text: HOOK_HINT.text });
  });
  game.bus.on('region:loaded', () => onceHints.clear());
  // P6-002: the objective card's method hint and Ginko's struggle tips, by the Hints setting.
  const stepHintKey = (id: string): string => `step:${id}`;
  const stepHints = new StepHintDirector({
    bus: game.bus,
    facts: () => missions.facts(),
    mode: () => settings.access.hints,
    chapter: missionChapterNumber,
    now: () => game.loop.simTime,
    seen: {
      has: (id) => save.get().eventsSeen.includes(stepHintKey(id)),
      add: (id) => {
        if (!save.get().eventsSeen.includes(stepHintKey(id))) save.update((d) => void d.eventsSeen.push(stepHintKey(id)));
      },
    },
    down: (a) => BUTTON_ACTIONS.some((b) => b === a && input.down(b)),
    distance: (t) => {
      const p = regions.playerSnapshot()?.pos;
      return p ? Math.hypot(p[0] - t[0], p[1] - t[1], p[2] - t[2]) : null;
    },
    region: () => regions.regionId ?? null,
    lineUp: () => dialogue.active,
    say: (def) => barks.sayOnce(def),
  });
  game.addSystem((dt) => stepHints.step(dt));
  const hud = createHud(hudRoot, {
    bus: game.bus,
    settings,
    save,
    camera: () => world.camera,
    player: () => regions.playerSnapshot() ?? null,
    // P4-010: playing as young Tetsu there is no gadget or throw chip (his slots are empty; the save keeps Haru's).
    loadoutLocked: () => regions.loadoutLocked,
    // P5-067: the gadget chip shows the gadget in the player's slot (a mission's lent one), not only the save's.
    gadget: () => regions.slotGadget,
    // P4-007: the throw chip: the ready throwable, the throws left of it (none for young Tetsu).
    throwable: () => regions.throwItem(),
    lightLevel: () => regions.playerLight(),
    // P2-065: cats see in the dark, so while one has the rat in sight the gem says so instead of a plain Hidden.
    catSees: () => regions.catWatching(),
    pups: () => regions.pupCounts(),
    prisoners: () => regions.prisonerChip(),
    // P6-011: the raid chip.
    raid: () => regions.raidOn(),
    // P5-023: Ginko the ally's chip.
    ally: () => regions.allyHud(),
    // P2-023: the cats of the region get an eye too (asleep it shows only while the wake meter fills).
    // P2-020: a bicycle patrol off stage between laps has no eye.
    // P3-010: CCTV cameras that are on get an eye too (with a camera badge).
    // P3-014: the Dobu-kai rival rats get an eye too.
    // P4-013: pedestrians get an eye only while one notices the rat.
    ais: () => [...regions.aiInfo().filter((g) => !g.away && !g.ambient), ...regions.catEyes(), ...regions.cameraEyes(), ...regions.rivalEyes(), ...regions.crowEyes(), ...regions.crowdEyes()],
    // P4-013: the tail meter by the objective tracker while someone is tailed.
    tail: () => regions.tailInfo(),
    // P5-074: the watch meter while Haru is near a man counting money (M11's bagman).
    watch: () => watchHud(regions.aiInfo(), regions.playerSnapshot()?.pos ?? null),
    gas: () => regions.gasCycleHud(),
    facts: () => missions.facts(),
    objectiveTarget: () => missions.objectiveTarget(),
    // P4-057: the spot's radius for the ground ring, drawn on the floor by the region (depth tested).
    objectiveGoal: () => missions.objectiveGoal(),
    // P5-015: the extra markers (a choice of entrances, the other step of an either-order pair).
    objectiveMarks: () => missions.objectiveMarks(),
    coverMarks: () => missions.coverMarks(),
    goalRing: (s) => regions.setGoalRing(s),
    // P4-067: the fight layer (control strip, rival pips) and the target ring under the rat the soft lock picked.
    fight: () => regions.fightHud(),
    // P5-025: the boss bar (Gonzo's fight).
    boss: () => regions.bossHud(),
    // P6-030: the tail hold's card.
    tailHold: () => regions.tailHoldHud(),
    // P6-023: the typhoon gust's edge arrow.
    gust: () => regions.gustHud(),
    targetRing: (s) => regions.setTargetRing(s),
    // P2-026: in the den hub (no mission) the marker points at Ginko until her briefing was opened.
    freeTarget: () => hub.markerTarget(),
    glyphs: input,
    inputSerial: () => input.pollSerial,
    imageUrl: (id) => assets.getImageUrl(id),
    // P2-115: the rat's real screen box (skinned body, tail excluded) and the floor noise ring.
    ratBox: () => {
      const r = regions.ratBodyScreen();
      return r && r.visible ? r : null;
    },
    noiseRing: (s) => regions.setNoiseRing(s),
    // P2-113: in a mission the caught flow names a knock out after its fade; free roam keeps the old message.
    knockoutToast: () => missions.facts().id === null,
    // P2-171: a region's context hint for the place the rat stands in (a connector's climb, the exit light).
    contextHint: () => (settings.access.hints === 'off' ? null : (onceHints.text(game.loop.simTime) ?? regions.contextHint()?.text ?? null)),
    // `noStepHints=1` is step_hints's negative control: the card keeps every hint up.
    ...(new URLSearchParams(location.search).get('noStepHints') === '1' ? {} : { stepHint: stepHints }),
    // P4-100: the lunge cost arc runs on the sim clock; `noCostArc=1` is fight_feedback's negative control.
    simTime: () => game.loop.simTime,
    costArc: new URLSearchParams(location.search).get('noCostArc') !== '1',
    // P5-038: `noFinisherPop=1` is fight_feedback's negative control for the finisher pop.
    finisherPop: new URLSearchParams(location.search).get('noFinisherPop') !== '1',
    // P5-053: the optional row's done chime and lost buzz.
    sfx: (id, gain) => audio.sfx(id, gain !== undefined ? { gain } : {}),
  });
  // P2-113 caught flow: hold the catch, fade to black, reload at the checkpoint, control back, fade in, reason toast.
  // P4-057: the card on the black names the checkpoint and the step the run goes back to; the toast after it repeats where.
  const retryCard = createRetryCard(uiRoot);
  /** P7-171 debug: the skip offer waits for a pick on an automated page too (`ui('retryOffer', {wait: true})`). */
  let retryOfferWait = false;
  // P7-171: the offer's buttons: any arrow (or the stick, the d pad) flips the focus, confirm picks.
  for (const a of ['ui_left', 'ui_right', 'ui_up', 'ui_down'] as const) input.onPress(a, () => retryCard.nav());
  input.onPress('ui_confirm', () => retryCard.confirm());
  // P5-054: the catch cam's red tint (a vignette over the cut, under the black fade).
  const catchTint = document.createElement('div');
  catchTint.className = 'catch-tint';
  uiRoot.append(catchTint);
  const retryFlow = new RetryFlow({
    fade: blackFade,
    mute: (on) => input.setGameplayMuted(on || cutscenes.playing),
    // P5-043: `noRetryToast=1` is m02_caught_flow's negative control (no reason toast after the reload: the scenario must fail).
    toast: (text, ms, sub) => {
      if (new URLSearchParams(location.search).get('noRetryToast') === '1') return;
      hud.toast(text, ms, sub ? { sub, icon: 'retry' } : undefined);
    },
    card: (c) => retryCard.show(c),
    // P7-171: the skip offer waits for the player's pick on the black. The mouse is let go so the buttons can be clicked
    // (a click on the game takes it back). Automated pages (the autopilot, verify) retry at once and never take the skip,
    // unless a scenario asked the card to wait (`ui('retryOffer', {wait: true})`) and then picks with the keys or a click.
    choose: () => {
      if (automated && !retryOfferWait) return Promise.resolve('retry');
      if (document.pointerLockElement) document.exitPointerLock();
      return retryCard.choose();
    },
    // P5-054: the catch cam (not with reduced motion: the named toast only). A red tint over the cut and the detected sting;
    // a guard's catch already played his own fail sting at the catch.
    catchCam: (info) => {
      if (!info.captor || prefersReducedMotion() || !regions.catchCam(info.captor.id)) return 0;
      catchTint.classList.add('on');
      if (info.captor.kind !== 'human') audio.sfx('sfx_stinger_detected');
      return RETRY_TIMING.catchCamMs;
    },
    catchCamEnd: () => {
      catchTint.classList.remove('on');
      regions.endCatchCam();
    },
    now: () => performance.now(),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    reducedMotion: prefersReducedMotion,
    // P5-040: on automated pages, the verify harness's main thread CPU clock (`__pageCpu`, CDP), so a checkpoint reload's
    // own work is judged apart from the wall time other pages on the machine add. Null when the harness has none.
    ...(automated
      ? {
          cpu: async (): Promise<number | null> => {
            const f = (window as unknown as { __pageCpu?: () => Promise<number | null> }).__pageCpu;
            return typeof f === 'function' ? f() : null;
          },
        }
      : {}),
  });
  const imageUrl = (id: string): string | null => assets.getImageUrl(id);

  // ---- Cutscenes (P2-032) ------------------------------------------------------------------------------------------
  const cutsceneView = createCutsceneView(uiRoot, { input });
  // P2-121: clan rats, props and staged humans of the cutscene playing (cleared at its end and before its region loads).
  const cutsceneCast = new CutsceneCast(() =>
    regions.regionId
      ? {
          addObject: (o) => regions.addObject(o),
          spawnHuman: (spec) => regions.spawnActors([spec]),
          warm: () => regions.warmFrame(),
          warmObjects: (objs) => regions.warmObjects(objs),
          actHuman: (id, a) => regions.actGuard(id, a),
          hideObject: (name) => regions.hideObject(name),
        }
      : null,
  );
  /** P2-121: the story flow's cover for the moment a cutscene's last chapter card leaves (the intro hands over to M01's load). */
  let cutsceneCardLeave: (() => Promise<void>) | null = null;
  /** P7-222: the capsule a cutscene put in the player rat's mouth (its kit is disposed when it goes). */
  let cutsceneCarry: { kit: CapsuleKit; remove: () => void } | null = null;
  const cutscenes = new CutscenePlayer({
    bus: game.bus,
    regionId: () => regions.regionId,
    // Another region only outside a mission (a mission owns its regions), unless the cutscene frees them (P2-035: the
    // finale's cut to the arcade, the mission ends with it); otherwise the shot falls back to a painted still.
    loadRegion: async (id, o) => {
      if ((missions.facts().status === 'running' && !o?.free) || !regions.manager.has(id)) return false;
      await regions.load(id, { ...regions.currentVariant(), ...(o?.variant ?? {}) } as unknown as Record<string, string>, { cut: true, ...(o?.carried ? { carried: true } : {}) });
      world.resize(window.innerWidth, window.innerHeight);
      return true;
    },
    // P7-258: the next shot's region built and warmed during this shot (the same look the cut loads it with).
    preloadRegion: async (id, o) => {
      if ((missions.facts().status === 'running' && !o?.free) || !regions.manager.has(id)) return false;
      return regions.preloadAhead(id, { ...regions.currentVariant(), ...(o?.variant ?? {}) } as unknown as Record<string, string>, { carried: o?.carried === true });
    },
    dropPreloaded: () => regions.dropAhead(),
    // P7-397: or the Chapter 1 card held over M01_intro's start in place (its clock waits, its scene warms under the card).
    covered: () => loading.visible || (introInPlace !== null && chapterCards.visible),
    painted: () => painted(),
    followPose: (o) => regions.followCameraPose(o),
    cast: cutsceneCast,
    regionExists: (id) => regions.manager.has(id),
    anchor: (name) => regions.anchorPose(name),
    probe: (pos, target) => regions.cameraProbe(pos, target),
    setCamera: (pose, opts) => regions.setCutsceneCamera(pose, opts),
    setExposure: (k) => render.setExposureScale(k),
    setGrade: (g) => render.setGradeLift(g, 0),
    setRain: (a) => render.setRainOverride(a),
    warmCut: () => render.warm(),
    prewarmView: (pose) => render.prewarmView(pose),
    preloadVoices: (ids, o) => audio.preloadVoices(ids, o),
    prepareLines: (lines) => audio.prepareChatter(lines.map((l) => ({ voice: l.voice, speaker: l.speaker, text: l.text, emotion: l.emotion, seconds: lineSeconds(l), key: l.id }))),
    setKey: (k) => regions.setCutsceneKey(k),
    stage: (args, o) => regions.cutsceneStage(args, o),
    player: {
      feet: () => regions.playerFeet(),
      place: (anchor) => regions.respawn(anchor),
      pose: (state) => regions.setPlayerPose(state),
      lookAt: (p) => {
        regions.lookOverride = p;
      },
      equip: (slot, id, keep) => {
        // `keep` (P2-035: Tetsu's gold chain): equipped in the save too, so it stays on (the save puts it on the rat). Owning it
        // is the mission's reward (missions.json M10 unlocks gold_chain), so the results still list it.
        if (keep && id !== null && (WARDROBE_SLOTS as readonly string[]).includes(slot) && Object.values(WEARABLE).includes(id as never)) {
          save.update((s) => {
            s.cosmetics.equipped[slot as WardrobeSlot] = id as (typeof s.cosmetics.equipped)[WardrobeSlot];
          });
        }
        return regions.equipPlayer(slot, id);
      },
      moveYaw: () => regions.moveYaw(),
      face: (preset) => regions.setPlayerFace(preset),
      // P7-222: the opening's runner carries M04's capsule in the mouth (a prop added straight into it, gone at the cutscene's end).
      carry: (prop) => {
        // P7-305: the next shot carrying the capsule still in the mouth keeps it (a new kit was new meshes and a pickup at the cut).
        if (prop === 'capsule' && cutsceneCarry && regions.carryingId() === 'cut_capsule') return true;
        if (cutsceneCarry) {
          cutsceneCarry.remove();
          cutsceneCarry.kit.dispose();
          cutsceneCarry = null;
        }
        if (prop !== 'capsule') return prop === null;
        const kit = createCapsuleKit();
        kit.setLying(false);
        const spec = { ...kit.spec(regions.playerFeet() ?? [0, 0, 0], 0), id: 'cut_capsule' };
        // In the mouth its floor glint is out (as in M04's carry).
        spec.mesh.getObjectByName('m04_capsule_glint')?.removeFromParent();
        cutsceneCarry = { kit, remove: regions.carryProp(spec) };
        return true;
      },
    },
    input: {
      mute: (on) => input.setGameplayMuted(on),
      script: (action, value) => input.script(action, value),
      // The hold to skip counts only while nothing is over the cutscene (pause menu, chapter card, loading screen).
      confirmDown: () => input.down('ui_confirm') && !pause.visible && !chapterCards.visible && !loading.visible,
    },
    dialogue: {
      play: (id, filter) => dialogue.play(id, filter ? (line) => filter(line) : undefined),
      playLines: (id, lines) => dialogue.playDef({ id, lines }),
      stop: () => dialogue.stop(),
      get holding() {
        return dialogue.holding;
      },
      get active() {
        return dialogue.active;
      },
      get currentId() {
        return dialogue.currentId;
      },
      get lineId() {
        return dialogue.currentLineId;
      },
    },
    linesFor: async (shot) => {
      if (shot.dialogue) {
        const d = await loadDialogue(shot.dialogue);
        const lines = d?.lines ?? [];
        return shot.lines ? lines.filter((l) => l.id !== undefined && shot.lines?.includes(l.id)) : lines;
      }
      return shot.lines ? findLines(shot.lines) : [];
    },
    chapterCard: (n, kind, o) => {
      // P2-160: a card a cutscene shows counts as seen, so the story flow does not show it again.
      const key = chapterCardKey(n, kind);
      if (!save.get().cardsSeen.includes(key)) save.update((s) => void s.cardsSeen.push(key));
      // P2-121: the cutscene's last card hands over to what the story flow loads next (the intro's to M01).
      // P4-071: a mission finale's last card leaves onto black (the end beat lifts it off the framed rat).
      const finale = o?.last && !cutsceneCardLeave && isFinaleCut();
      const toBlack = (): Promise<void> => {
        finaleCardBlack = true;
        return blackFade.to(1, 0);
      };
      const leave = o?.last ? (cutsceneCardLeave ?? (finale ? toBlack : null)) : null;
      // P7-397: a card handing over in place (the opening's to M01_intro in the den) ends its cutscene as it starts to leave,
      // so the next one starts under it; the card stays up until that one's first frame is drawn.
      let leftInPlace: () => void = () => undefined;
      const early = leave === cutsceneCardLeave && leave ? new Promise<void>((r) => (leftInPlace = r)) : null;
      const onLeave = leave
        ? (): void | Promise<void> => {
            const p = leave();
            if (introInPlace !== null) leftInPlace();
            return p;
          }
        : null;
      const shown = chapterCards.show(n, { kind, ...(onLeave ? { onLeave, holdForLeave: () => introInPlace !== null } : {}) });
      return early ? Promise.race([shown, early]) : shown;
    },
    view: cutsceneView,
    hud: () => undefined, // the frame loop hides the HUD while `cutscenes.playing`
    imageUrl: (id) => assets.getImageUrl(id),
  });
  game.addSystem((dt) => cutscenes.step(dt));
  /** Plays a cutscene by id; resolves at its end or skip (at once with `missing` when there is no such file). */
  const playCutscene = async (id: string, o: { from?: string; finale?: boolean } = {}): Promise<CutsceneResult> => {
    const loaded = await loadCutscene(id);
    if (!loaded) return { id, skipped: false, missing: true };
    const def = o.finale && loaded.cardsAfterResults ? withoutEndCards(loaded).def : loaded;
    return cutscenes.play(def, o.from !== undefined ? { from: o.from } : {});
  };
  const shellCapture = (get: () => MenuShell | null) => (text: string, done: (source: string | null) => void): void => get()?.capture(text, done);
  const hasProgress = (): boolean => {
    const s = save.get();
    return Object.keys(s.missions).length > 0 || s.lastMission !== null || s.cheese > 0;
  };
  const firstStory = (): string | undefined => STORY_ORDER.find((id) => getMissionDef(id));
  /** What the loading screen says for a mission (its start region decides whether the screen is needed). */
  const missionCover = (id: string, region?: string): { region: string; title: string; chapter: ReturnType<typeof chapterOf> } => {
    const def = getMissionDef(id);
    return { region: region ?? def?.start.region ?? regions.regionId ?? '', title: missionDesign(id)?.title ?? def?.title ?? id, chapter: missionCardChapter(id) };
  };
  /**
   * Whether starting `id` is its chapter's start (its chapter's first core mission, start not seen on this save). P7-175: the
   * start has no card of its own; its loading screen carries the chapter's number and name (always shown, never a dip).
   */
  const startCardDue = (id: string): boolean => chapterStartCardDue(id, save.get());
  /**
   * P4-093: the black between the ending's screens (the credits, then the closing card): the first leaves onto it, the next
   * fades in over it, and it lifts under the loading screen the last one leaves onto.
   */
  let cardBlack = false;
  const cardsToBlack = (): Promise<void> => {
    cardBlack = true;
    return blackFade.to(1, 0);
  };
  /** P7-175: a chapter start shown in its loading screen: marked seen on the save as the start card was (`ch<n>_start`). */
  const markChapterStart = (n: number): void => {
    const key = chapterCardKey(n, 'start');
    save.update((s) => {
      if (!s.cardsSeen.includes(key)) s.cardsSeen.push(key);
    });
  };
  /**
   * P2-160: the chapter complete card, once per save, when the results being left are for the chapter's last core
   * mission and every core mission of the chapter is done (held back side jobs never count). Shown over the results,
   * before the next screen loads. P4-093: it comes after the mission's end beat and results (a finale with
   * `cardsAfterResults` leaves its cards out). P7-175: it is the transition's one card; it leaves onto the next place's
   * loading screen (which carries the next chapter's name), never onto a second card.
   */
  const chapterEndCard = async (next: () => Promise<void>): Promise<void> => {
    const r = resultsScreen.shell.visible ? resultsScreen.current : null;
    if (!r || r.outcome !== 'complete') return;
    const ch = chapterCompletedBy(r.missionId, save.get());
    if (!ch) return;
    const key = chapterCardKey(ch.n, 'complete');
    if (save.get().cardsSeen.includes(key)) return;
    save.update((s) => void s.cardsSeen.push(key));
    // P4-071: the card leaves onto the next place's loading screen (put up under it), never back onto the results.
    await chapterCards.show(ch.n, { kind: 'complete', onLeave: next });
  };
  /** Story flows (title, results) run one at a time: a second press during a change is ignored. */
  let storyBusy = false;
  /** P4-070: where the running story flow goes (a Retry after a hang or a failure picks it up again). */
  let storyTarget: { kind: 'mission'; id: string } | { kind: 'den' } | null = null;
  const storyFlow = async (fn: () => Promise<void>, target: { kind: 'mission'; id: string } | { kind: 'den' } | null = null): Promise<void> => {
    if (storyBusy) return;
    storyBusy = true;
    storyTarget = target;
    try {
      await fn();
    } catch (e) {
      // P4-070: a flow that fails never leaves a dead screen (and never an unhandled rejection): the stuck panel with Retry.
      const id = target?.kind === 'mission' ? target.id : null;
      loading.reportError(e, id ? { region: getMissionDef(id)?.start.region ?? '', title: missionDesign(id)?.title ?? id } : { region: 'den', title: denTitle });
    } finally {
      storyBusy = false;
      storyTarget = null;
      releaseHeldCard(); // P7-397: a held Chapter 1 card never outlives its flow
    }
  };
  /**
   * P2-121: the Chapter 1 intro (CH1_intro, about 80 s, narrated by Tetsu) plays once per save, on New Game before M01
   * (Continue never plays it; save `eventsSeen`). Its first 3D place (P7-255: the rooftops) loads and warms under the
   * loading screen, its first shot is up as that goes, it ends on Haru asleep in his nest framed as M01 opens, and its Chapter 1 card hands
   * over to M01's load. A skip (hold confirm, the pause menu) jumps to the card.
   */
  const INTRO = { id: 'CH1_intro', mission: 'M01', seen: 'ch1_intro' } as const;
  const introDue = (id: string): boolean => id === INTRO.mission && hasCutscene(INTRO.id) && !save.get().eventsSeen.includes(INTRO.seen);
  /** The intro's first 3D place (the place New Game's loading screen builds). */
  const introFirstRegion = (def: CutsceneDef): string | undefined => def.shots.find((s) => s.place?.region && !s.place.image)?.place?.region ?? def.region;
  /** P7-397: the intro's first place built and warmed while the title shows (a fresh save; `src/narrative/openingWarm.ts`). */
  const openingWarm = createOpeningWarm({
    wanted: () => openingWarmWanted({ automated, query: new URLSearchParams(location.search).get('titlewarm'), hasProgress: hasProgress(), introDue: introDue(INTRO.mission) }),
    preload: async (region) => {
      const def = await loadCutscene(INTRO.id);
      return def ? regions.preloadAhead(region, { ...(def.variant ?? {}) }) : false;
    },
    dropAhead: () => regions.dropAhead(),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => performance.now(),
    // P7-399: New Game waits for the warm while it makes progress, and never drops one whose region is built.
    progress: () => regions.workBeat(),
    nearlyDone: () => {
      const id = openingWarm.describe().region;
      return id !== null && regions.manager.preloadedRegion(id) !== null;
    },
    idle: () => document.hidden,
  });
  dropOpeningWarm = () => openingWarm.drop();
  const playIntro = async (): Promise<void> => {
    const def = await loadCutscene(INTRO.id);
    if (!def) return;
    save.update((s) => {
      if (!s.eventsSeen.includes(INTRO.seen)) s.eventsSeen.push(INTRO.seen);
    });
    const ch = chapterInfo(1) ?? null;
    const first = introFirstRegion(def);
    let done: Promise<CutsceneResult> | null = null;
    // P7-397: M01's own intro, read now so the card can tell whether it plays in the den the intro ends in (no reload).
    introInPlace = null;
    let nextIntro: CutsceneDef | null = null;
    const nextIntroP = missionIntroFor(INTRO.mission).then((d) => (nextIntro = d));
    cutsceneCardLeave = () => {
      // P7-397: CH1_intro ends in the den with M01_intro's look: the card leaves onto black and M01_intro plays there at once
      // (no loading screen, no reload; M01's own start still reloads the den under the black after it). A skip that left
      // the intro in another place (the shotengai) hands over to M01's loading screen as before.
      const intro: CutsceneDef | null = nextIntro;
      if (intro && regions.isLoaded(missionIntroRegion(INTRO.mission, intro), { ...(intro.variant ?? {}) })) {
        introInPlace = intro.id;
        void blackFade.to(1, 0);
        // The card holds (`holdForLeave`) until M01_intro's first frame is drawn under it.
        return new Promise<void>((r) => (introUnderCard = r));
      }
      return loading.cover(missionCover(INTRO.mission), { instant: true, force: true });
    };
    try {
      await loading.run({ kind: 'mission', region: first ?? 'den', title: ch?.en ?? 'Chapter 1', chapter: ch }, async (progress) => {
        if (first) {
          // P7-397: the region the title warmed (a warm under way is waited for, never built twice); its swap still draws
          // one warm up frame (the rat was not there to compile with it), short as the rest is done.
          const warmed = await openingWarm.take();
          await regions.load(first, { ...(def.variant ?? {}) }, { onProgress: progress, ...(warmed ? { rewarm: true } : {}) });
          world.resize(window.innerWidth, window.innerHeight);
        }
        // P7-399: M01_intro's cast made ahead under this screen (shapes in a worker, Tetsu's haori now), so its start under the
        // Chapter 1 card meshes nothing (it was one 0.9 s task there).
        const nx = await nextIntroP;
        if (nx) await cutscenes.castAhead(nx);
        startGame();
        done = cutscenes.play(def);
        // The cutscene is up (its black, then its first shot) before the loading screen goes.
        for (let i = 0; i < 120 && !cutscenes.playing; i++) await painted();
      });
      if (done) await done;
    } finally {
      cutsceneCardLeave = null;
    }
  };
  /**
   * P7-354: a core mission's own intro scene (`<Mxx>_intro`) before its first story start (the den board, the results' Next,
   * New Game after CH1_intro and its card). Never on a retry (the results' Retry restarts the run without the story flow), a
   * checkpoint or a Continue into a begun mission (`missionIntroDue`). Seen is saved when it starts. An automated page
   * (`?debug`, a webdriver) plays none unless `intros=1` (the mission replays and the hub scenarios start missions straight);
   * `intros=0` turns them off on a normal page.
   */
  const introQuery = new URLSearchParams(location.search).get('intros');
  const missionIntrosOn = introQuery === '1' || (introQuery !== '0' && !automated);
  const missionIntroWanted = (id: string, checkpoint?: number): boolean =>
    missionIntrosOn && missionIntroDue(id, save.get(), { hasFile: hasCutscene(introIdOf(id)), checkpoint });
  /** The intro to play before this story start, or null (not due, or written but not staged yet). */
  const missionIntroFor = async (id: string, checkpoint?: number): Promise<CutsceneDef | null> => {
    if (!missionIntroWanted(id, checkpoint)) return null;
    const def = await loadCutscene(introIdOf(id));
    return def?.staged ? def : null;
  };
  /** The region a mission intro opens in (its first 3D shot's, else the cutscene's, else the mission's start). */
  const missionIntroRegion = (id: string, def: CutsceneDef): string =>
    def.shots.find((s) => s.place?.region && !s.place.image)?.place?.region ?? def.region ?? getMissionDef(id)?.start.region ?? 'den';
  /** P7-397: the mission intro the Chapter 1 card handed over to in place (it left onto black, the den already loaded). */
  let introInPlace: string | null = null;
  /** P7-397: lets the held Chapter 1 card fade off once that intro's first frame is drawn under it. */
  let introUnderCard: (() => void) | null = null;
  const releaseHeldCard = (): void => {
    introUnderCard?.();
    introUnderCard = null;
  };
  const playMissionIntro = async (id: string, def: CutsceneDef): Promise<void> => {
    const key = introSeenKey(id);
    save.update((s) => {
      if (!s.eventsSeen.includes(key)) s.eventsSeen.push(key);
    });
    const first = missionIntroRegion(id, def);
    let done: Promise<CutsceneResult> | null = null;
    // The intro's last frame (or its skip) goes straight to black, so the mission's dip or loading screen never shows a frame
    // of the region without the cutscene between them.
    const offEnd = game.bus.on('cutscene:end', (e) => {
      if (e.id === def.id) void blackFade.to(1, 0);
    });
    try {
      if (introInPlace === def.id && regions.isLoaded(first, { ...(def.variant ?? {}) })) {
        // P7-397: the Chapter 1 card left onto black over the den CH1_intro ended in: the intro plays there, no reload. Its
        // own black is up before the card's black lifts.
        closePause();
        missions.abandon();
        startGame();
        try {
          // P7-399: its start's work spread over frames under the card (`spread`), so the held card never stalls.
          done = cutscenes.play(def, { spread: true });
          // Its start (cast, warm up, first lines) runs under the card, which holds until its first frame is drawn (the clock
          // waits while the card covers it, `covered`), then fades off onto its black.
          for (let i = 0; i < 120 && (!cutscenes.playing || cutscenes.settingUp); i++) await painted();
          await painted();
          void blackFade.to(0, 0);
        } finally {
          releaseHeldCard();
        }
        await done;
        return;
      }
      const cover = missionCover(id, first);
      if (introInPlace === def.id) {
        // The card left onto black but the place changed since: the loading screen goes up over that black, as before.
        await loading.cover(cover, { instant: true, force: true });
        if (loading.visible) void blackFade.to(0, 0);
        releaseHeldCard();
      }
      await loading.run({ kind: 'mission', region: first, title: cover.title, chapter: cover.chapter }, async (progress) => {
        closePause();
        missions.abandon();
        await regions.load(first, { ...(def.variant ?? {}) }, { onProgress: progress });
        world.resize(window.innerWidth, window.innerHeight);
        startGame();
        done = cutscenes.play(def);
        // The cutscene is up (its black, then its first shot) before the loading screen goes.
        for (let i = 0; i < 120 && !cutscenes.playing; i++) await painted();
      });
      if (done) await done;
    } finally {
      offEnd();
    }
  };
  const startStory = (id: string | null | undefined, before?: () => void, o: { intro?: boolean; checkpoint?: number } = {}): Promise<void> =>
    storyFlow(async () => {
      if (!id || !getMissionDef(id)) {
        before?.();
        bootSceneShown = true;
        bootWorld.dress?.(); // P7-270: its textures only once it is shown
        startGame(); // no story mission is built yet: the P0 test scene
        return;
      }
      // P4-071: a story change of place shows the destination's loading screen (name and tip), never a hard cut. P7-175: at
      // most one card and one load: a chapter start is merged into its loading screen (chapter number and name over the
      // mission's, always shown); a start in the region already loaded dips to black instead of the screen.
      const chStart = startCardDue(id) ? chapterOf(id) : null;
      const cover = (instant = false): Promise<void> => loading.cover(missionCover(id), { story: true, ...(instant ? { instant: true } : {}), ...(chStart ? { force: true } : {}) });
      await chapterEndCard(() => cover(true));
      if (o.intro && introDue(id)) {
        before?.();
        before = undefined;
        await playIntro();
        if (game.scene === 'title') return; // quit to the title during the intro
      }
      if (chStart && startCardDue(id)) markChapterStart(chStart.n);
      const intro = await missionIntroFor(id, o.checkpoint);
      const inPlace = intro !== null && introInPlace === intro.id;
      if (!inPlace) introInPlace = null;
      if (intro) {
        // P7-354: the mission's intro, then its load from the intro's black (a dip in the same region, else the screen).
        // P7-397: none when the Chapter 1 card left onto black over the intro's place (it plays there at once).
        if (!inPlace) await cover();
        before?.();
        before = undefined;
        try {
          await playMissionIntro(id, intro);
        } finally {
          introInPlace = null;
        }
        if (game.scene === 'title') return; // quit to the title during the intro
        // Not forced: a chapter start already had its screen before the intro.
        await loading.cover(missionCover(id), { story: true, instant: true });
        if (loading.visible) void blackFade.to(0, 0); // the loading screen is over it now
      } else await cover();
      before?.();
      // P7-406: the mission's cast rats made ahead under this cover (each was meshed in the start's first task: 0.3 s).
      await missions.castAhead(id);
      await missions.start(id, o.checkpoint !== undefined ? { checkpoint: o.checkpoint } : {});
    }, id && getMissionDef(id) ? { kind: 'mission', id } : null);

  /** New Game (the title, and `debug.startMission(id, {newGame: true})`): a fresh save, then the story from its start, intro included. */
  const newGame = (): Promise<void> => {
    if (hasProgress()) save.reset();
    return startStory(firstStory(), undefined, { intro: true });
  };

  /**
   * P6-040: the ending after M50's results (and the Chapter 5 complete card): the credits roll over the black, then the closing
   * card, which leaves onto `cover` (the den's loading screen) with the black lifted under it. The first roll of a save is
   * skippable once its title has had its full view; a later one (a replay of M50) at once.
   */
  const playEnding = async (cover: () => Promise<void>): Promise<void> => {
    const replay = save.get().eventsSeen.includes(CREDITS_SEEN);
    await creditsRoll.play(creditsBlocks(), { replay, onLeave: () => cardsToBlack() });
    if (!replay) save.update((s) => void s.eventsSeen.push(CREDITS_SEEN));
    await chapterCards.showText(
      { ...CLOSING_CARD },
      {
        onLeave: async () => {
          await cover();
          if (cardBlack) {
            cardBlack = false;
            await blackFade.to(0, 0);
          }
        },
      },
    );
  };
  /** P6-040: the title's Extras > Credits: the roll over the title (always a replay: skippable at once), back to the menu. */
  const titleCredits = async (): Promise<void> => {
    if (creditsRoll.visible) return;
    await creditsRoll.play(creditsBlocks(), { replay: true });
    title?.shell.refresh();
  };

  /**
   * P2-026: the den hub between missions (results "Back to den", the title's Continue between missions). The loading screen
   * covers the den load and the clan's first build; any mission left behind is closed without results.
   */
  const enterDen = (before?: () => void): Promise<void> =>
    storyFlow(async () => {
      // P4-035: a chapter finished whose next chapter's first job is not built yet: the den's loading screen is that chapter's
      // (P7-175: its start is merged into that screen, no second card).
      const r = resultsScreen.shell.visible && resultsScreen.current?.outcome === 'complete' ? resultsScreen.current : null;
      const next = r ? denNextChapterCard(r.missionId, save.get(), (id) => getMissionDef(id) !== undefined) : null;
      // P6-040: the story's last job (M50) won: the Chapter 5 complete card, the credits, the closing card, then the den.
      const ending = r?.missionId === ENDING_MISSION;
      // P6-040: the ending's screens hand over to the den's loading screen (forced: never a dip under the ending's black).
      const cover = (instant = false): Promise<void> =>
        loading.cover({ region: 'den', title: denTitle, chapter: next ?? chapterOf(save.get().lastMission) }, { story: true, ...(instant ? { instant: true } : {}), ...(ending || next ? { force: true } : {}) });
      await chapterEndCard(() => (ending ? cardsToBlack() : cover(true)));
      if (ending) await playEnding(() => cover(true));
      else if (next) markChapterStart(next.n);
      await cover();
      before?.();
      leaveResults();
      closePause();
      missions.abandon();
      startGame();
      // P6-040: after the ending Tetsu is home as an elder: his lines show the elder's portrait in the den.
      setPortraitVariants(endingDone(save.get()) ? { tetsu: 'portrait_tetsu_elder_peace' } : null);
      await hub.enter();
    }, { kind: 'den' });

  /** Continue from the save: the unfinished mission (at its saved checkpoint, P4-070) or the den hub. */
  const continueFromSave = (): void => {
    const t = continueTarget(save.get(), (id) => getMissionDef(id) !== undefined);
    void (t.kind === 'mission' ? startStory(t.id, undefined, t.checkpoint !== undefined ? { checkpoint: t.checkpoint } : {}) : enterDen());
  };

  // ---- P4-070: load recovery (watchdog, Retry, a stale page's reload) and a durable save ---------------------------------
  const session = ((): Storage | null => {
    try {
      return typeof sessionStorage === 'undefined' ? null : sessionStorage;
    } catch {
      return null;
    }
  })();
  /** The resume note this page booted with (debug `ui('loadTrouble')`). */
  let resumedFrom: ResumeNote | null = null;
  /** Reloads the page and picks up from the save: the story flow that was running, else the running mission, else Continue. */
  const recoverLoad = (t: LoadTrouble, why: 'retry' | 'auto'): void => {
    const f = missions.facts();
    const live = f.status === 'starting' || f.status === 'running' || f.status === 'retrying';
    const target = resumeTarget({ flow: storyTarget, mission: live ? f.id : null, resume: save.get().resume });
    writeResume(session, { target, at: Date.now(), why, stage: t.stage, kind: t.kind });
    save.flush();
    location.reload();
  };
  function onLoadTrouble(t: LoadTrouble): void {
    // A stall or a stale page's missing chunk is expected (a warning); any other error thrown by a load or a story flow is a
    // bug and stays an error (verify fails on it), but the player still gets the panel instead of a dead screen.
    const line = `[load] ${t.kind} at stage ${t.stage} (${t.title}, ${t.region})${t.error ? `: ${t.error}` : `, ${t.stageMs} ms`}`;
    if (t.kind === 'error' && !t.chunk) console.error(line);
    else console.warn(line);
    // A page older than the build on the server cannot load the files it asks for: one reload fixes it (at most once a minute).
    if (t.kind === 'error' && t.chunk && takeAutoReload(session, Date.now())) return recoverLoad(t, 'auto');
    if (!loadingView.visible) loadingView.show({ title: t.title, chapter: missionCardChapter(missions.facts().id), tip: null }, 0);
    loadingView.showTrouble({ kind: t.kind, title: t.title, stage: stageLabel(t.stage), seconds: Math.round(t.stageMs / 1000) }, () => recoverLoad(t, 'retry'));
  }
  input.onPress('ui_confirm', () => void loadingView.confirmTrouble());
  // The save is written the moment it changes; a page hide writes it once more (mobile tab switch, close, bfcache).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save.flush();
  });
  window.addEventListener('pagehide', () => save.flush());
  // Another tab (or an older page) wrote the save: take it, so this page never writes its older copy over it.
  window.addEventListener('storage', (e) => {
    if (e.key === SAVE_KEY) save.adoptExternal(e.newValue);
  });
  const resumeFrom = (t: ResumeTarget): void => {
    if (t.kind === 'mission' && getMissionDef(t.id)) void startStory(t.id, undefined, t.checkpoint !== undefined ? { checkpoint: t.checkpoint } : {});
    else if (t.kind === 'den') void enterDen();
    else continueFromSave();
  };

  let pauseMenu: MenuShell | null = null;
  const resultsScreen = createResultsScreen(uiRoot, {
    input,
    imageUrl,
    portraitUrl: (speaker) => portraitUrlFor(speaker, imageUrl),
    sfx: (id, gain) => audio.sfx(id, gain === undefined ? {} : { gain }),
    reducedMotion: prefersReducedMotion,
    // P6-004: a verify run gets the final screen at once; a scenario turns the reveal on with ui('results', {play: true}).
    instant: () => new URLSearchParams(location.search).has('debug'),
    onRetry: () => {
      const r = resultsScreen.current;
      const id = r?.missionId ?? 'TEST';
      void storyFlow(async () => {
        await loading.cover(missionCover(id, r && r.outcome === 'failed' ? (regions.regionId ?? undefined) : undefined), { story: true });
        leaveResults();
        await (r && r.outcome === 'failed' ? missions.restart() : missions.start(id));
      }, { kind: 'mission', id });
    },
    onQuit: () => quitToTitle(),
    nextMission: (played) => {
      // P2-160: the next core mission (held back side jobs are skipped); unbuilt shows Next as Coming soon.
      const id = nextStoryAfter(played, save.get());
      if (!id) return null;
      const def = getMissionDef(id);
      return { id, title: missionDesign(id)?.title ?? def?.title ?? id, built: def !== undefined };
    },
    onNext: (id) => {
      void startStory(id, leaveResults);
    },
    onDen: () => void enterDen(leaveResults),
  });
  function leaveResults(): void {
    if (!resultsScreen.shell.visible) return;
    resultsScreen.hide();
    render.setGradeLift(null, 0);
    game.setPaused(false);
    input.endStep();
  }
  const pause = createPauseMenu(uiRoot, {
    input,
    settings: { settings, input, capture: shellCapture(() => pauseMenu), fullscreen },
    facts: () => {
      const f = missions.facts();
      const running = f.status === 'running' || f.status === 'starting';
      return { mission: running ? f.title : null, objective: running ? (f.objective?.text ?? null) : null, optional: running ? (f.optional ?? null) : null, canRestart: running, cutscene: cutscenes.playing, cooking: cooking.visible };
    },
    // P2-017: over the cooking, Leave the stove ends the cook early (no result, nothing used up).
    onLeaveCooking: () => {
      closePause();
      cooking.close();
    },
    onSkipCutscene: () => {
      closePause();
      cutscenes.skip();
    },
    onResume: () => closePause(),
    onRestart: () => {
      closePause();
      void missions.restart();
    },
    onQuit: () => quitToTitle(),
  });
  pauseMenu = pause;
  function openPause(): void {
    if (pause.visible) return;
    game.setPaused(true);
    audio.pauseChatter(); // P6-001: the line's subtitle waits, the talk does not run on under the menu (P7-154: it goes on from here after)
    pause.show();
    try {
      document.exitPointerLock();
    } catch {
      /* not locked */
    }
  }
  function closePause(): void {
    if (!pause.visible) return;
    pause.hide();
    game.setPaused(cooking.visible); // P2-016: back to the cooking, which keeps the game paused
    if (!cooking.visible && dialogue.currentId) audio.resumeChatter(); // P7-154: the subtitle goes on, so does the talk
    input.endStep(); // a confirm press must not become a jump
  }
  function quitToTitle(): void {
    endBeat.cancel();
    cooking.close();
    hub.exit();
    cutscenes.stop();
    pause.hide();
    leaveResults();
    missions.abandon();
    game.setPaused(true);
    game.setScene('title');
    title?.show();
  }
  // Escape, P and Start all fire `pause`, and Escape also fires `ui_cancel`: one handler, de-duplicated within a poll
  // (P2-183: by poll serial, never a time window, so a quick second press is never eaten).
  const backGuard = onePerPoll(() => input.pollSerial);
  const pauseOrBack = (opens: boolean): void => {
    if (backGuard.takenThisPoll) return;
    // P2-026: Escape, B or Start on Ginko's card goes back a page or closes it (never opens the pause menu over it).
    if (hub.cardVisible) {
      backGuard.take();
      hub.back();
      return;
    }
    // P2-016: Escape or Start over the cooking opens the pause menu (its clock stops under it); B does nothing there.
    if (cooking.visible && !pause.visible) {
      if (!opens) return;
      backGuard.take();
      if (game.scene === 'test') openPause();
      else cooking.close();
      return;
    }
    // P3-042: a loading screen only refuses while it covers the game (fading in or up), never during its fade out over a
    // started mission (an Escape over a cutscene that a slow load had just started was swallowed).
    if (game.scene !== 'test' || resultsScreen.shell.visible || loading.covering || loading.dipping || chapterCards.visible || creditsRoll.visible || retryFlow.active || endBeat.active) return;
    if (!pause.visible) {
      if (!opens) return;
      backGuard.take();
      openPause();
      return;
    }
    backGuard.take();
    if (pause.capturing) return;
    if (pause.stack.cancel() === 'root') closePause();
  };
  input.onPress('pause', () => pauseOrBack(true));
  // F (and the pad's View / Create button) switches fullscreen while a menu is open; in play F is Gnaw.
  input.onPress('ui_fullscreen', () => {
    if (title?.shell.visible || pause.visible || resultsScreen.shell.visible || hub.cardVisible || cooking.visible) void fullscreen.toggle();
  });
  input.onPress('ui_cancel', () => pauseOrBack(false));
  // P7-352: the tab hidden, the app switched away or a bfcache freeze: the bus fades out, suspends and holds the voice line, and
  // play waits in the pause menu. Coming back resumes the context and fades in; the player taps Resume (the held line goes on then).
  watchAway(audio, {
    onAway: () => {
      if (game.scene === 'test' && !pause.visible && !resultsScreen.shell.visible && !loading.covering && !loading.dipping && !retryFlow.active && !endBeat.active && !game.loop.paused) openPause();
    },
  });
  // Back with no menu up (title, results, cooking): the held line goes on at once.
  audio.onAwayEnd = () => {
    if (!pause.visible && !cooking.visible && !resultsScreen.shell.visible && dialogue.currentId) audio.resumeChatter();
  };
  // Losing the mouse (Escape while locked) opens the pause menu, like most games.
  let wasLocked = false;
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement !== null;
    if (wasLocked && !locked && game.scene === 'test' && !pause.visible && !resultsScreen.shell.visible && !loading.covering && !loading.dipping && !retryFlow.active && !endBeat.active && !game.loop.paused) openPause();
    wasLocked = locked;
  });
  /**
   * The results card over the place the mission ended. P7-097: the scene behind it is a pinned frame (not wherever the follow
   * smoothing stopped) with the end card lift, so the place stays readable through the backdrop. After the end beat (P4-071)
   * the camera is already there (`framed`) and the lift is fading in; the card fades in over `fadeMs`.
   */
  const showResults = (r: MissionResults, o: { framed?: boolean; fadeMs?: number } = {}): void => {
    if (!o.framed) {
      regions.pinEndCamera();
      render.setGradeLift(END_CARD_LIFT, 0);
    }
    resultsScreen.show(r, o.fadeMs);
    game.setPaused(true);
    input.setGameplayMuted(cutscenes.playing);
    // P5-036: the results card is a menu: give the cursor back (like pause and the cards) so its rows take a mouse click.
    // The next click on the game takes the lock again.
    try {
      document.exitPointerLock();
    } catch {
      /* not locked */
    }
  };
  /**
   * P4-071: a mission's finale cutscene (its last objective) ends on black (its own fade, or its last chapter card left onto
   * the black): the black overlay holds that black in the same task, so no frame of the unfaded scene shows before the end
   * beat lifts it off the framed rat. `finaleBlackAt` (wall ms) tells the beat; if no beat follows, the black lifts by itself.
   */
  let finaleBlackAt = -Infinity;
  let finaleCardBlack = false;
  const isFinaleCut = (): boolean => {
    const f = missions.facts();
    return f.status === 'running' && f.objective?.type === 'cutscene' && f.counts.total - f.counts.done <= 1;
  };
  // P6-040: the den ceremony (CH5_end) hands Tetsu's haori to Ginko: the den shows the ending from then on, skipped or not.
  game.bus.on('cutscene:end', (e) => {
    if (e.id === 'CH5_end' && !save.get().eventsSeen.includes(ENDING_FLAG)) save.update((s) => void s.eventsSeen.push(ENDING_FLAG));
  });
  game.bus.on('cutscene:end', () => {
    const onBlack = finaleCardBlack || Number(cutsceneView.describe()['fade'] ?? 0) >= 0.5;
    finaleCardBlack = false;
    if (!onBlack || !isFinaleCut()) return;
    void blackFade.to(1, 0);
    finaleBlackAt = performance.now();
    setTimeout(() => {
      if (!endBeat.active && performance.now() - finaleBlackAt >= 650 && blackFade.lastRun()?.target === 1) void blackFade.to(0, 300);
    }, 700);
  });
  /**
   * P4-071: a won mission's end beat (src/ui/transition/endBeat.ts). Gameplay input is muted (the rat comes to a stop), the
   * HUD goes, the camera eases onto the end framing (or, after a finale cutscene, its black lifts off it), the music plays
   * the complete stinger over the bed's fade out (audioBus), the title shows, then the results card fades in.
   */
  const playEndBeat = async (r: MissionResults): Promise<void> => {
    const fromBlack = performance.now() - finaleBlackAt < 800;
    finaleBlackAt = -Infinity;
    input.setGameplayMuted(true);
    const framed = regions.endBeatCamera(fromBlack ? 0 : END_BEAT.cameraMs);
    // The end card lift comes in with the camera (on the sim clock: a wall second is `timeScale` sim seconds).
    render.setGradeLift(END_CARD_LIFT, framed && !fromBlack ? (END_BEAT.cameraMs / 1000) * Math.max(0.25, game.loop.timeScale) : 0);
    await endBeat.play({
      title: r.title,
      fromBlack,
      // Only over the mission that ended (a debug start of another one during the beat drops the card).
      toCard: (fadeMs) => {
        const f = missions.facts();
        if (f.status === 'complete' && f.id === r.missionId) showResults(r, { framed, fadeMs });
      },
    });
    if (!resultsScreen.shell.visible) {
      // Cancelled (a quit, another mission started): no card, so no end card lift and no muted input left behind.
      input.setGameplayMuted(cutscenes.playing);
      render.setGradeLift(null, 0);
    }
  };
  game.bus.on('mission:results', (r) => {
    if (r.outcome === 'complete' && game.scene === 'test') void playEndBeat(r);
    else showResults(r);
  });
  input.onPress('ui_confirm', () => endBeat.skip());
  game.bus.on('mission:event', (e) => {
    if (e.type === 'start' || e.type === 'restart') {
      if (endBeat.active) {
        endBeat.cancel();
        input.setGameplayMuted(cutscenes.playing);
      }
      leaveResults();
      cooking.close();
    }
  });

  // P2B-016: what the music director reads each frame: the scene (title, den hub, mission, cooking, results, cutscene,
  // flashback), the mission's chapter, a cutscene's own track, the AI states in view (the HUD eyes' range) and the
  // chapter card. Debug regions loaded outside a mission, the hub and the title play no music.
  const musicAi: string[] = [];
  const musicInput = (): MusicUpdate => {
    // P6-040: the credits play the ending's music (over the title too).
    if (creditsRoll.visible) return { scene: 'cutscene', cutsceneMusic: CREDITS_MUSIC, chapterCard: false };
    if (game.scene === 'title') return { scene: 'title', chapterCard: chapterCards.visible };
    const past = regions.currentVariant().era === 'past';
    if (cutscenes.playing) return { scene: past ? 'flashback' : 'cutscene', ...(cutscenes.music !== undefined ? { cutsceneMusic: cutscenes.music } : {}), chapterCard: chapterCards.visible };
    if (cooking.visible) return { scene: 'cooking', chapterCard: chapterCards.visible };
    if (resultsScreen.shell.visible) return { scene: 'results', chapterCard: chapterCards.visible };
    if (hub.isActive) return { scene: 'den', chapterCard: chapterCards.visible };
    const st = missions.status;
    if (st === 'idle' || st === 'complete' || st === 'failed') return { scene: 'none', chapterCard: chapterCards.visible };
    musicAi.length = 0;
    const rat = regions.playerFeet();
    if (rat) {
      const near = (p: readonly number[]): boolean => Math.hypot((p[0] as number) - rat[0], (p[1] as number) - rat[1], (p[2] as number) - rat[2]) <= EYE_RANGE;
      for (const g of regions.aiInfo()) if (!g.away && !g.ambient && near(g.pos)) musicAi.push(g.state);
      // P4-009: Shiro's eye carries the state the music reads (`chase` on the hunt).
      for (const c of regions.catEyes()) if (near(c.pos)) musicAi.push(c.music ?? c.state);
      for (const c of regions.cameraEyes()) if (near(c.pos)) musicAi.push(c.state);
      for (const c of regions.crowEyes()) if (near(c.pos)) musicAi.push(c.state);
    }
    // P3-022: the region picks its own bed where it has one (pachinko, gadoshita).
    return { scene: past ? 'flashback' : 'mission', chapter: chapterOf(missions.facts().id)?.n ?? 1, ai: musicAi, chapterCard: chapterCards.visible, region: regions.regionId ?? null, mission: missions.facts().id ?? null, raid: regions.raidOn(), weather: render.variant.weather, gas: regions.gasNear() };
  };

  /**
   * P4-071: the transition phase on screen (the `transitions` scenario samples it every frame): loading (the loading screen
   * covers play), card (a chapter card), results, beat (the mission end beat), cutscene, title, menu (pause, cooking) or play.
   */
  const transitionState = (): { phase: string } => {
    if (creditsRoll.visible) return { phase: 'credits' };
    // P4-097: a load that runs under a held frame or a screen still waiting for its delay is loading too (its sync swap
    // stalls the page there, not in play); the screen fading out over the started game is `reveal` (judged as play).
    if (loading.covering || loading.running || loading.dipping) return { phase: 'loading' };
    if (loading.visible) return { phase: 'reveal' };
    if (chapterCards.visible) return { phase: 'card' };
    if (resultsScreen.shell.visible) return { phase: 'results' };
    if (endBeat.active) return { phase: 'beat' };
    if (game.scene === 'title') return { phase: 'title' };
    if (cutscenes.playing) return { phase: 'cutscene' };
    if (pause.visible || cooking.visible) return { phase: 'menu' };
    return { phase: 'play' };
  };

  // ---- P7-227: never a black window: a lost WebGL context and full screen covers nothing took down -----------------------
  const gfxNote = createGfxNote(uiRoot);
  // P7-087: a phone or tablet held upright shows "Turn your phone sideways" and the game waits; landscape resumes it.
  // P7-007: the touch controls (stick, drag, context buttons, pause) and the full screen offer on the first touch.
  const touchControls = createTouchControls(uiRoot, { device: touchDevice, toggleSneak: () => settings.controls.toggleSneak });
  const fullscreenOffer = createFullscreenOffer(uiRoot, fullscreen);
  // P7-336: the page never zooms (a pinch or double tap in a cutscene left the 3D view cropped and the stick off the thumb).
  installNoZoom();
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') fullscreenOffer.noteTouch();
      // P7-335: on a phone the step's hint folds after a few seconds; a tap on the tracker brings it back.
      const tr = e.pointerType === 'touch' ? hud.trackerRect() : null;
      if (tr && e.clientX >= tr.x0 && e.clientX <= tr.x1 && e.clientY >= tr.y0 && e.clientY <= tr.y1) hud.peekHint();
    },
    true,
  );
  const rotatePrompt = createRotatePrompt(uiRoot, {
    keyartUrl: assets.getImageUrl('keyart_title'),
    onChange: (shown) => {
      game.setHold(shown);
      if (shown) audio.pauseChatter();
      else if (dialogue.currentId && !pause.visible && !cooking.visible) audio.resumeChatter();
    },
  });
  const gfx = new GfxRecovery();
  /** Debug: the WEBGL_lose_context extension (got once: restoreContext must be called on the same object). */
  let loseExt: { loseContext(): void; restoreContext(): void } | null = null;
  render.onContext((e) => {
    const now = performance.now();
    // A lost canvas is blank (some browsers draw it white): hide it, so the page's ink and the note show until it is back.
    renderer.domElement.style.visibility = e === 'lost' ? 'hidden' : '';
    if (e === 'lost') {
      gfx.lost(now);
      console.warn('[gfx] WebGL context lost: waiting for the browser to restore it');
      // The player cannot see: the game waits in the pause menu (as when the mouse is lost) until the picture is back.
      if (game.scene === 'test' && !pause.visible && !resultsScreen.shell.visible && !loading.covering && !loading.dipping && !retryFlow.active && !endBeat.active && !game.loop.paused) openPause();
    } else {
      gfx.restored(now);
      console.warn(`[gfx] WebGL context restored after ${Math.round(now - (gfx.log.at(-1)?.lostAt ?? now))} ms: rebuilding`);
    }
    gfxNote.set(gfx.tick(now, () => false).note);
  });
  const blackGuard = new BlackGuard();
  const coverReadings = (): CoverReading[] => {
    const swapAt = regions.swapCoveredAt;
    const loadHeld = loading.running || loading.visible || (swapAt !== null && performance.now() - swapAt < STALL_MS);
    const onTop = chapterCards.visible || creditsRoll.visible || resultsScreen.shell.visible || pause.visible;
    const retryHeld = retryFlow.active && (retryFlow.phase === 'choice' || retryFlow.phase === 'load' || retryFlow.describe().holdAt !== null);
    return [
      { id: 'fade', on: (blackFade.lastRun()?.target ?? 0) >= 0.5, held: loadHeld || loading.dipping || onTop || retryHeld || endBeat.active },
      { id: 'dip', on: loading.dipping, held: loadHeld || onTop || cutscenes.playing },
      { id: 'freeze', on: freezeFrame.active, held: loadHeld || loading.dipping || onTop },
      { id: 'cutscene', on: cutsceneView.visible && Number(cutsceneView.describe()['fade'] ?? 0) >= 0.5, held: cutscenes.playing },
    ];
  };
  const clearCover = (id: CoverId): void => {
    console.warn(`[gfx] the ${id} cover was up with nothing holding it: cleared`);
    if (id === 'fade') void blackFade.to(0, 300);
    else if (id === 'dip') void loading.dismiss();
    else if (id === 'freeze') void freezeFrame.release(240);
    else {
      cutsceneView.setFade(0);
      cutsceneView.hide();
    }
  };
  const blackGuardOff = new URLSearchParams(location.search).get('blackguard') === '0';
  setInterval(() => {
    const now = performance.now();
    const t = gfx.tick(now, () => takeAutoReload(session, Date.now()));
    gfxNote.set(t.note);
    if (t.reload) {
      // The browser did not give the context back: reload and pick up from the save (the running mission, else Continue).
      console.warn('[gfx] WebGL context not restored in time: reloading from the save');
      if (game.scene === 'test') {
        const f = missions.facts();
        const live = f.status === 'starting' || f.status === 'running' || f.status === 'retrying';
        writeResume(session, { target: resumeTarget({ flow: storyTarget, mission: live ? f.id : null, resume: save.get().resume }), at: Date.now(), why: 'gfx', stage: 'play', kind: 'gfx' });
      }
      save.flush();
      location.reload();
      return;
    }
    if (blackGuardOff || render.contextLost) return;
    for (const id of blackGuard.tick(now, coverReadings(), document.visibilityState === 'hidden')) clearCover(id);
  }, 250);

  // P7-249 (debug pages): per drawn frame, what the canvas holds (nothing, the placeholder, a region scene and whether its
  // load had finished) and how much of it the full screen covers hide (`ui('frameTruth')`, scenario p7_249_load_frames).
  const frameTruth = new URLSearchParams(location.search).has('debug') ? new FrameTruthLog() : null;
  const sceneIds = new WeakMap<THREE.Scene, number>();
  let sceneSerial = 0;
  const finishedScenes = new WeakSet<THREE.Scene>();
  let canvasNow: { content: CanvasContent; scene: number; finished: boolean } = { content: 'blank', scene: 0, finished: false };
  if (frameTruth) {
    game.bus.on('region:loaded', () => {
      const s = render.currentScene;
      if (s) finishedScenes.add(s);
    });
  }
  const noteFrameTruth = (drawn: boolean): void => {
    if (!frameTruth) return;
    const s = render.currentScene;
    if (drawn && s) {
      if (!sceneIds.has(s)) sceneIds.set(s, ++sceneSerial);
      canvasNow = { content: s === bootScene ? 'placeholder' : 'scene', scene: sceneIds.get(s) ?? 0, finished: s !== bootScene && finishedScenes.has(s) };
    }
    const cover = Math.round(readCover(document) * 1000) / 1000;
    frameTruth.note({ w: Date.now(), ...canvasNow, cover });
    // P7-356: the hitch trace's recorder reads how much of the last drawn frame was covered (a stall under a cover is hidden).
    (window as unknown as { __coverLast?: number }).__coverLast = cover;
  };
  let hudWasOn = false;
  let renderFrame = 0;
  let last = performance.now();
  attachFrameProbe(renderer.getContext());
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    frameBegin();
    const dtMs = now - last;
    last = now;
    frameStats.lastFrameMs = dtMs;
    renderFrame++;
    frameStats.fps += (1000 / Math.max(1, dtMs) - frameStats.fps) * 0.1;
    // Lockstep (verify, P2-093): the frame is worth a fixed slice of sim, so injected look (a rate) adds the same each frame.
    // P2-113: the first frame after the caught flow gave control back (its input poll below moves the rat).
    retryFlow.frame(now);
    input.poll(game.loop.lockstep ? game.loop.lockFrameSec() : dtMs / 1000);
    // P2-016: the cooking runs on the frame clock (a fixed 1/60 per frame in lockstep, so scripts repeat).
    cooking.frame(game.loop.lockstep ? 1 / 60 : dtMs / 1000);
    overlay?.update();
    const tA = performance.now();
    const { alpha } = game.loop.advance(dtMs / 1000);
    slowFrameWork();
    const tB = performance.now();
    world.pose(game.loop.simTime + alpha * game.loop.stepSec);
    const tP = performance.now();
    // P2B-013/P2B-014: once a frame, the occlusion rays (at most 8) and the wet bus.
    audio.frame(musicInput());
    const tC = performance.now();
    // Cutscenes (P2-032): the camera on its rail, bars, still pan, fades and the skip hold; the HUD is hidden meanwhile.
    if (!pause.visible && !resultsScreen.shell.visible) cutscenes.frame(alpha, dtMs / 1000);
    cutsceneView.tick();
    // P3-049: and never under the loading screen (in, up or fading out): the objective panel showed through its crossfade.
    const hudOn = game.scene === 'test' && !pause.visible && !resultsScreen.shell.visible && !cutscenes.playing && !hub.cardVisible && !cooking.visible && !loading.visible && !loading.dipping && !endBeat.active;
    if (hudOn !== hudWasOn) {
      hud.setActive(hudOn);
      hudWasOn = hudOn;
    }
    hub.frame(hudOn && !loading.visible);
    hud.update(dtMs / 1000);
    // P7-007: the touch controls while touch is the device in use and play (or a cutscene: Skip only) is on screen.
    // Nothing is read for them (no HUD facts, no player snapshot) unless touch is the device in use.
    if (input.promptDevice === 'touch' || touchControls.visible) {
      const cutTouch = cutscenes.playing && !pause.visible && !resultsScreen.shell.visible && !loading.visible;
      const show = input.promptDevice === 'touch' && !rotatePrompt.visible && (hudOn || cutTouch) && !retryFlow.active;
      touchControls.update({ show, mode: hudOn ? 'play' : 'cutscene', hud: show && hudOn ? hud.touchContext() : NO_TOUCH_HUD, player: show && hudOn ? (regions.playerSnapshot() ?? null) : null });
    }
    subtitleBox.suppress(pause.visible);
    subtitleBox.tick();
    title?.tick();
    loadingView.tick();
    chapterCards.tick();
    creditsRoll.tick();
    pause.tick();
    resultsScreen.shell.tick();
    resultsScreen.tick(dtMs);
    hub.tickMenus();
    cooking.tick();
    const tD = performance.now();
    gameplayFx.frame();
    // P7-249: the P0 test scene is drawn only when asked for (`bootSceneShown`): before that the page ink shows.
    const drawn = world.scene !== bootScene || bootSceneShown ? render.render(dtMs / 1000, game.loop.simTime + alpha * game.loop.stepSec) : false;
    noteFrameTruth(drawn);
    // P2B-112: the render call is its own part (it can wait on a GPU shared with other pages), and audio is apart from pose.
    const tE = performance.now();
    // P2B-018: the ambience work done in this frame's sim steps (mixer, one-shot schedule) counts as audio, not advance.
    const ambMs = Math.min(tB - tA, audio.takeStepMs());
    const parts = { pre: tA - now, advance: tB - tA - ambMs, pose: tP - tB, audio: tC - tP + ambMs, ui: tD - tC, render: tE - tD };
    frameEnd(tE - now, parts);
    // P7-305: the debug frame trace (off unless a probe turns it on).
    if (frameTraceOn()) {
      const info = renderer.info as THREE.WebGLInfo & { programs?: unknown[] | null };
      const ev = frameTraceEvents();
      frameTracePush({ w: tE, ms: tE - now, parts, prog: info.programs?.length ?? 0, tex: info.memory.textures, geo: info.memory.geometries, ...(ev ? { ev } : {}) });
    }
    debugFrameDone();
  });

  await loadUiFonts();

  title = createTitleScreen(uiRoot, {
    version: __APP_VERSION__,
    build: __BUILD_ID__,
    input,
    settings: { settings, input, capture: shellCapture(() => title?.shell ?? null), fullscreen },
    touch: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
    keyartUrl: imageUrl('keyart_title'),
    hasSave: hasProgress,
    onNewGame: () => {
      openingPrefetch.stop(); // P7-372: New Game streams what it needs now; the prefetch starts no more files
      return newGame();
    },
    // P2-026: Continue resumes a mission left unfinished (P4-070: at its saved checkpoint), else opens the den hub.
    onContinue: () => {
      openingPrefetch.stop();
      return continueFromSave();
    },
    // P6-040: Extras > Credits plays the ending's roll over the title.
    onCredits: () => void titleCredits(),
  });
  // P7-372: on a fresh save (New Game is the title's first choice) the service worker prefetches the opening's files while
  // the title shows; leaving the title any way stops it. A ship build only (src/web/swRegister.ts, swSource.ts).
  game.bus.on('scene:change', ({ scene, from }) => {
    if (scene === 'title' && !hasProgress()) openingPrefetch.start();
    else if (from === 'title') openingPrefetch.stop();
  });
  game.setScene('title');
  // P7-008: the player's body and the den's pups are meshed in workers while the title shows (each look was 0.2 to 0.5 s
  // of the first den load on the main thread).
  void regions.looksAhead(['den']);
  // P7-397: on a fresh save the opening's first place builds while the title shows.
  openingWarm.start(
    async () => {
      const def = await loadCutscene(INTRO.id);
      return def ? (introFirstRegion(def) ?? null) : null;
    },
    () => game.scene === 'title' && !storyBusy && !regions.regionId,
  );

  // Seeded randomness (P2-093): debug, verify and automated pages keep the fixed seed so every run draws the same numbers;
  // a player's game gets a new stream per boot.
  if (!new URLSearchParams(location.search).has('debug') && navigator.webdriver !== true) seedGameRandom(Date.now() >>> 0);
  // P7-197: a ship build (`npm run build:ship`, __SHIP__) has no debug API at all: the whole block folds away at build time.
  if (!__SHIP__ && new URLSearchParams(location.search).has('debug')) {
    overlay = createInputOverlay(input, inputOverlayWanted(location.search, navigator.webdriver === true));
    // P2-101: `move=<preset>` starts the page on a movement preset (debug only, not saved); the tuning panel opens with F8.
    const urlMove = new URLSearchParams(location.search).get('move');
    if (urlMove !== null) setMovePreset(urlMove);
    // P4-084 negative control: `talkFixedBox=1` makes the talk shot choose by the old fixed box (talkStillCheck must fail).
    talkShotDebug.fixedBox = new URLSearchParams(location.search).get('talkFixedBox') === '1';
    createTuningPanel();
    const api = installDebugApi(
      {
        renderer,
        getRegion: () => regions.regionId,
        loadRegion: async (id, variant) => {
          missions.abandon();
          startGame();
          await regions.load(id, variant);
          world.resize(window.innerWidth, window.innerHeight);
        },
        setTime: (t) => regions.setTime(t),
        setWeather: (w) => regions.setWeather(w),
        setNamedCamera: (name) => regions.setPose(name),
        cameraPoses: () => regions.poses(),
        getScene: () => game.scene,
        setTimeScale: (n) => game.setTimeScale(n),
        setCamera: (pose) => {
          if (world.scene === bootScene) {
            bootSceneShown = true; // P7-249: a debug camera on the P0 test scene draws it
            bootWorld.dress?.();
          }
          world.manualCamera = true;
          world.camera.position.set(...pose.pos);
          world.camera.lookAt(new THREE.Vector3(...pose.target));
        },
        setColliderDebug: (on) => regions.setColliderDebug(on),
        colliderDebug: () => regions.colliderDebug,
        colliderCount: () => regions.colliderCount(),
        playerSnapshot: () => regions.playerSnapshot(),
        respawn: (anchor) => regions.respawn(anchor),
        regionCommand: (cmd, args) => regions.regionCommand(cmd, args),
        setHudVisible: (v) => hudRoot.classList.toggle('hud-hidden', !v),
        onAnyEvent: (fn) => game.bus.onAny(fn),
        injectInput: (action, value) => input.inject(action, value as Parameters<InputManager['inject']>[1]),
        activeActions: () => input.snapshot().active,
        now: () => game.loop.simTime,
        setLockstep: (on) => game.loop.setLockstep(on),
        clock: () => ({ t: game.loop.simTime, steps: game.loop.stepCount, frame: renderFrame, paused: game.loop.paused, lockstep: game.loop.lockstep, scale: game.loop.timeScale, feel: { ...game.loop.feelInfo(), stats: { ...game.loop.feelStats } } }),
        startMission: async (id, opts) => {
          // P7-354: `story` starts it the player's way (the story flow: its intro on a first start, its loading screen).
          if (opts?.story) {
            void startStory(id, undefined, opts.checkpoint !== undefined ? { checkpoint: opts.checkpoint } : {});
            for (let i = 0; i < 1200 && !cutscenes.playing && missions.facts().status !== 'running'; i++) await painted();
            return;
          }
          if (!opts?.newGame) return missions.start(id, opts);
          // P2-121: the New Game way (a fresh save, the intro, the chapter card): resolves once the intro plays or the mission runs.
          void newGame();
          for (let i = 0; i < 1200 && !cutscenes.playing && missions.facts().status !== 'running'; i++) await painted();
        },
        missionCommand: (cmd, args) => missions.command(cmd, args),
        audioCommand: (cmd, args = {}) => {
          if (cmd === 'state') return audio.probeState();
          if (cmd === 'log') return audio.drainLog();
          // P7-351: staging for checks only: `voiceFiles {on: false}` makes every voice file count as not delivered (the chatter fallback).
          if (cmd === 'voiceFiles') {
            audio.voiceFilesOff = args['on'] === false;
            return audio.voiceFilesOff;
          }
          if (cmd === 'meter') return audio.meter();
          // P7-195: every mix bus's RMS and peak ({window?: seconds, at most 1}) and its trim.
          if (cmd === 'buses') return audio.busMeters(typeof args['window'] === 'number' ? Math.min(1, Math.max(0.05, args['window'])) : 1);
          // P2B-013: an offline render of a click through a space's IR ({kind}), and the wet bus footprint reset.
          if (cmd === 'reverbOffline') return offlineTail(String(args['kind'] ?? 'kitchen') as IrKind, typeof args['sampleRate'] === 'number' ? args['sampleRate'] : 48000);
          if (cmd === 'reverbResetPeak') {
            audio.reverb.resetPeak();
            return audio.reverb.probe();
          }
          // P2B-014: the occlusion schedule's stats (`reset: true` starts a new window).
          if (cmd === 'occlusion') {
            if (args['reset'] === true) audio.occlusion.resetStats();
            return audio.occlusion.stats();
          }
          // P2B-016/017: the music's own CPU a frame (`reset: true` starts a new window), the offline render of placeholder
          // stems through the master limiter ({ids, gains?, loops?}), and staging for checks only (never for the autopilot,
          // which may call state, log and meter alone): `emit` plays an sfx event as the game would ({id, gain?, pos?}).
          if (cmd === 'musicCpu') return audio.musicCpu(args['reset'] === true);
          // P3-043: one stem render piece timed again ({id, index} from musicCpu's longestSliceLast or pieceMaxAt).
          if (cmd === 'retimePiece') return audio.retimeMusicPiece(String(args['id']), Number(args['index']));
          if (cmd === 'musicOffline') {
            const ids = Array.isArray(args['ids']) ? (args['ids'] as unknown[]).map(String) : ['mus_stealth_ch1'];
            const gains = Array.isArray(args['gains']) ? (args['gains'] as unknown[]).map(Number) : undefined;
            return offlineMusicMix(ids, { ...(gains ? { gains } : {}), ...(typeof args['loops'] === 'number' ? { loops: args['loops'] } : {}), ...(typeof args['sampleRate'] === 'number' ? { sampleRate: args['sampleRate'] } : {}) });
          }
          if (cmd === 'emit') {
            const pos = (Array.isArray(args['pos']) ? args['pos'] : (regions.playerFeet() ?? [0, 0, 0])) as Vec3Tuple;
            game.bus.emit('sfx:play', { id: String(args['id'] ?? '') as SfxId, pos: [pos[0], pos[1], pos[2]], ...(typeof args['gain'] === 'number' ? { gain: args['gain'] } : {}), ...(args['loop'] === 'start' || args['loop'] === 'stop' ? { loop: args['loop'] } : {}) });
            return true;
          }
          // P7-192 staging for checks only: `stageFiles {audio: {id: {path}}}` lays a fixture manifest over the real one;
          // `music {id, layer?, gain?, fade?}` / `stopMusic` put a track on a layer; `speak {speaker, text, seconds, voice?, key?}` says a line.
          if (cmd === 'stageFiles') {
            const entries = (args['audio'] ?? {}) as Record<string, { path: string }>;
            assets.stageAudio(entries);
            return Object.keys(entries).map((id) => ({ id, url: assets.getAudioUrl(id as AudioId) }));
          }
          // P7-198: `format {format: 'webm' | 'm4a' | null}` picks the audio twin later fetches use; `urls {ids}` names the files.
          if (cmd === 'format') {
            const f = args['format'];
            assets.setAudioFormat(f === 'webm' || f === 'm4a' ? f : null);
            return assets.compressedStats().audioFormat;
          }
          if (cmd === 'urls') return (Array.isArray(args['ids']) ? (args['ids'] as unknown[]).map(String) : []).map((id) => ({ id, url: assets.getAudioUrl(id as AudioId) }));
          if (cmd === 'music') {
            audio.music(String(args['id']), { ...(typeof args['layer'] === 'string' ? { layer: args['layer'] as 'bed' | 'tension' | 'chase' | 'fight' } : {}), ...(typeof args['gain'] === 'number' ? { gain: args['gain'] } : {}), ...(typeof args['fade'] === 'number' ? { fade: args['fade'] } : {}) });
            return true;
          }
          if (cmd === 'stopMusic') {
            audio.stopMusic();
            return true;
          }
          if (cmd === 'speak') {
            const h = audio.speak({ speaker: String(args['speaker'] ?? 'ginko'), text: String(args['text'] ?? '...'), seconds: Number(args['seconds'] ?? 2), ...(typeof args['voice'] === 'string' ? { voice: args['voice'] } : {}), ...(typeof args['key'] === 'string' ? { key: args['key'] } : {}) });
            return { real: h.real };
          }
          throw new Error(`unknown audio command: ${cmd} (state, log, voiceFiles, meter, buses, reverbOffline, reverbResetPeak, occlusion, musicCpu, retimePiece, musicOffline, emit, stageFiles, music, stopMusic, speak)`);
        },
        fxCommand: (cmd, args) => gameplayFx.command(cmd, args),
        uiCommand: (cmd, args = {}) => {
          const describeShell = (sh: MenuShell | null): unknown =>
            sh && sh.visible
              ? {
                  page: sh.stack.page.id,
                  title: sh.stack.page.title,
                  depth: sh.stack.depth,
                  focus: sh.stack.focused?.id ?? null,
                  capturing: sh.capturing,
                  footnote: sh.stack.page.footnote ?? null,
                  keyHint: sh.keyHint,
                  items: sh.stack.page.items.map((it) => ({
                    id: it.id,
                    label: it.label,
                    kind: it.kind,
                    ...(it.kind === 'slider' ? { value: it.get() } : {}),
                    ...(it.kind === 'toggle' ? { value: it.get() } : {}),
                    ...(it.kind === 'choice' ? { value: it.get() } : {}),
                    ...(it.kind === 'rebind' ? { key: it.keyLabel(), pad: it.padLabel() } : {}),
                    ...(it.kind === 'button' && it.disabled ? { disabled: true } : {}),
                    ...(it.kind === 'button' && it.tag ? { tag: it.tag } : {}),
                  })),
                }
              : null;
          switch (cmd) {
            case 'state': {
              const ld = loading.describe();
              return {
                // 'loading' while the loading screen is coming in or up (not while it fades off the playable region).
                screen: pause.visible ? 'pause' : resultsScreen.shell.visible ? 'results' : chapterCards.visible ? 'chapterCard' : cooking.visible ? 'cooking' : ld['phase'] === 'in' || ld['phase'] === 'up' || loading.dipping ? 'loading' : game.scene === 'title' ? 'title' : endBeat.active ? 'missionEnd' : 'play',
                // P4-071: the mission end beat (phase, title, time into it, the last one played).
                endBeat: { ...endBeat.describe(), camera: regions.endBeatBlend },
                paused: game.loop.paused,
                rotatePrompt: { visible: rotatePrompt.visible, held: game.holding },
                // P7-007: the touch controls (buttons shown with their boxes, the stick, the drag) and the full screen offer.
                touch: { ...touchControls.describe(), offer: fullscreenOffer.describe() },
                title: describeShell(title?.shell ?? null),
                pause: describeShell(pause),
                results: describeShell(resultsScreen.shell),
                hud: { ...hud.describe(), noiseRingWorld: regions.noiseRingInfo(), goalRingWorld: regions.goalRingInfo() },
                settings: settings.get(),
                bindings: JSON.parse(serializeBindings(input.getBindings())),
                device: input.lastDevice,
                // P2-075: what the prompts draw, the pad used last, and the frame clock for the one frame switch check.
                promptDevice: input.promptDevice,
                pad: { id: input.padId, family: input.padFamily },
                frame: renderFrame,
                inputSerial: input.pollSerial,
                promptChangedAt: input.promptChangedAt,
                rumble: rumble.describe(),
                fullscreen: { active: fullscreen.active, supported: fullscreen.supported, refusal: fullscreen.lastRefusal, canvas: [renderer.domElement.clientWidth, renderer.domElement.clientHeight], hud: [hudRoot.clientWidth, hudRoot.clientHeight], window: [window.innerWidth, window.innerHeight] },
                // What the settings did to the running game (not only what was stored).
                applied: {
                  quality: render.quality.level,
                  volumes: { master: audio.volume('master'), music: audio.volume('music'), sfx: audio.volume('sfx'), voice: audio.volume('voice') },
                  subtitles: dialogue.subtitles,
                  subtitleSize: document.documentElement.dataset['subSize'] ?? null,
                  lightning: render.lightningEnabled,
                  cameraRaindrops: { setting: render.cameraRaindrops, reducedMotion: render.reducedMotion, on: render.lensDropsAllowed },
                  movePreset: movePresetName(),
                },
                // P2-112 and P2-111: the story screens, the last region change (timings) and the recent ones.
                loading: ld,
                loadingLast: loading.last,
                loadingLog: loading.log,
                // P2-113: the caught flow (phase, the last run's timings, quoted by m02_caught_flow).
                retry: retryFlow.describe(),
                // P4-057: the card on the caught flow's black (reason, checkpoint, step), null while it is away.
                retryCard: retryCard.describe(),
                fade: Number(getComputedStyle(document.getElementById('fade-overlay') ?? document.body).opacity),
                // P2-139: the overlay's own animation clock per fade call (clockMs, timeline start and end, how it ended).
                fadeRuns: blackFade.runs().map((r) => ({ ...r })),
                // P2-182: the held last frame over quick region swaps (state, opacity now, the last holds).
                freeze: freezeFrame.describe(),
                chapterCard: chapterCards.describe(),
                // P7-397: the title's warm of the opening's first place (state, region, build ms, New Game's wait).
                openingWarm: openingWarm.describe(),
                credits: creditsRoll.describe(),
                cutscene: { ...cutscenes.describe(), view: cutsceneView.describe(), inputMuted: input.gameplayMuted, cast: cutsceneCast.describe() },
                save: { cardsSeen: save.get().cardsSeen },
                // P2-134: the portrait cache (url to loading, ready or failed) and the last mission preload.
                portraits: { cache: portraitCache.describe(), preload: portraitPreload },
              };
            }
            case 'chapterCardHold':
              // Debug (P2-184): {on: true} stops the chapter card's hold (a shot of the card under load), {on: false} goes on.
              chapterCards.setDebugHold(args['on'] === true);
              return true;
            case 'chapterCard': {
              // Debug: show a chapter card ({chapter, kind}); resolves at once, the card runs on its own.
              const n = Number(args['chapter'] ?? 1);
              if (!chapterInfo(n)) return false;
              void chapterCards.show(n, { kind: args['kind'] === 'complete' ? 'complete' : 'start' });
              return true;
            }
            case 'retryFadeMs':
              // Debug (negative control, P2-139): the caught flow fades to black over {ms} instead of its real timing;
              // {ms: null} restores it. URL `retryfade=900` sets it at boot.
              retryFlow.setDebugFadeMs(typeof args['ms'] === 'number' ? args['ms'] : null);
              return true;
            case 'retryOffer':
              // Debug (P7-171): {wait: true} makes the skip offer wait for a pick on this automated page (keys, a click or
              // `retryChoice`); {wait: false} goes back to retrying at once. Never used by the autopilot.
              retryOfferWait = args['wait'] === true;
              return true;
            case 'retryChoice':
              // Debug (P7-171): picks on the waiting skip offer ({pick: 'retry' | 'skip'}).
              retryCard.pick(args['pick'] === 'skip' ? 'skip' : 'retry');
              return retryCard.describe();
            case 'retryHold':
              // Debug (shots): stop the next caught flow at the end of a phase or half way to black ({phase: 'midfade'}), then
              // {phase: null} to go on. The held time is reported apart (`retry.last.heldMs`), never in the timed numbers.
              retryFlow.setDebugHold(typeof args['phase'] === 'string' ? (args['phase'] as RetryHoldPoint) : null);
              return true;
            case 'toastHold':
              // Debug (shots, P7-097): keep the HUD toast up once shown ({on: true}: the current one or the next) until {on:
              // false}, so a still meant to show it never misses it on a loaded page (the toast is wall clock).
              hud.debugToastHold(args['on'] === true);
              return true;
            case 'toastDemo':
              // P7-335 (UI checks and shots): a HUD toast ({text, sub}) as the caught flow shows one; `toastHold` holds it.
              hud.toast(String(args['text'] ?? 'Back to the last checkpoint'), 2600, typeof args['sub'] === 'string' ? { sub: args['sub'], icon: 'retry' } : undefined);
              return true;
            case 'checkpointDemo':
              // P4-083 (UI checks and shots): the checkpoint save mark as a save in play shows it ({n, total}); `toastHold` holds it.
              hud.checkpointSaved(typeof args['n'] === 'number' ? args['n'] : null, typeof args['total'] === 'number' ? args['total'] : null);
              return true;
            case 'loadStall':
              // P4-070 (debug): the next load stops at `stage` ({stage: 'region'}) as a hung import would, or throws there
              // ({stage, fail: 'message'}, a stale page's missing chunk: 'Failed to fetch dynamically imported module');
              // {stage: null} releases a held stall.
              loading.setDebugStall(typeof args['stage'] === 'string' ? args['stage'] : null, typeof args['fail'] === 'string' ? args['fail'] : null);
              return true;
            case 'transition':
              // P4-071: what the screen shows for the transition frame sequences (cheap: read every frame by the scenario).
              return transitionState();
            case 'loadTrouble':
              // P4-070: the load watchdog (the stage it watches), the troubles reported, the stuck panel, the resume note this
              // page booted with (after a Retry) and the save's writes.
              return { watch: loading.watchdog.describe(), troubles: loading.troubles, panel: loadingView.describe()['trouble'] ?? null, resumedFrom, save: { writes: save.writes, readOnly: save.readOnly, resume: save.get().resume } };
            case 'gfx': {
              // P7-227: the WebGL context guard. {lose: true} drops the context (WEBGL_lose_context), {restore: true} gives
              // it back; returns the phase, the note, the losses and the RenderSystem's restore count.
              const gl = renderer.getContext();
              if (args['lose'] === true || args['restore'] === true) {
                loseExt ??= gl.getExtension('WEBGL_lose_context');
                if (args['lose'] === true) loseExt?.loseContext();
                else loseExt?.restoreContext();
              }
              return { phase: gfx.phase, note: gfxNote.text, log: gfx.log, lost: gl.isContextLost(), contextLost: render.contextLost, restores: render.restores, lastRestoreMs: render.lastRestoreMs, badExposure: render.badExposure, guardOff: render.contextGuardOff };
            }
            case 'frameTruth': {
              // P7-249: the frame truth log since `since` (Date.now() ms): each drawn frame's canvas content and cover, and
              // the frames that showed a scene that was not ready ({clear: true} empties it).
              if (!frameTruth) return null;
              if (args['clear'] === true) frameTruth.clear();
              const since = typeof args['since'] === 'number' ? args['since'] : 0;
              return { now: Date.now(), bootSceneShown, frames: args['frames'] === false ? null : frameTruth.since(since), ...frameTruth.judge(since) };
            }
            case 'blackGuard': {
              // P7-227: the stuck cover guard. {force: 'fade' | 'dip' | 'freeze' | 'cutscene'} puts that cover up with nothing
              // to take it down (the bug it guards against); returns each cover's state and what was cleared.
              const force = args['force'];
              if (force === 'fade') void blackFade.to(1, 0);
              else if (force === 'dip') {
                const here = regions.regionId;
                if (here) void loading.cover({ region: here, title: 'debug', chapter: null }, { story: true, instant: true });
              } else if (force === 'freeze') void freezeFrame.hold();
              else if (force === 'cutscene') cutsceneView.show(true);
              const now = performance.now();
              return { covers: coverReadings(), unheldMs: blackGuard.describe(now), cleared: blackGuard.cleared, off: blackGuardOff };
            }
            case 'loadingHold':
              // Debug: keep the next finished load's screen up for a shot ({on: true}), then {on: false}.
              loading.setDebugHold(args['on'] === true);
              return true;
            case 'loadingDemo': {
              // Debug: the loading screen as a still for shots ({chapter, title, tipId}), or {hide: true} (a cut; with
              // `fadeMs` it fades out like a finished load, P3-042: cutscene_test presses Escape during that fade).
              if (args['hide']) {
                void loadingView.hide(typeof args['fadeMs'] === 'number' ? Math.max(0, args['fadeMs']) : 0);
                return true;
              }
              // P7-186: {mission: 'M41'} shows that mission's card (its own key art, MISSION_KEYART) in place of the chapter's.
              const ch = (typeof args['mission'] === 'string' ? missionCardChapter(args['mission']) : chapterInfo(Number(args['chapter'] ?? 1))) ?? null;
              const tip = typeof args['tipId'] === 'string' ? tips.byId(args['tipId']) : tips.pick(ch?.n ?? null);
              loadingView.show({ title: String(args['title'] ?? 'Kitchen After Close'), chapter: ch, tip }, 0);
              if (typeof args['progress'] === 'number') loadingView.progress(args['progress'], 'demo');
              return loadingView.describe();
            }
            case 'demoObjective': {
              if (args['text'] === undefined) {
                hud.setDemo(null);
                return true;
              }
              const anchor = typeof args['anchor'] === 'string' ? regions.anchorPos(args['anchor']) : null;
              hud.setDemo({
                title: String(args['title'] ?? 'Demo'),
                text: String(args['text']),
                step: Number(args['step'] ?? 1),
                total: Number(args['total'] ?? 1),
                target: anchor ?? (Array.isArray(args['target']) ? (args['target'] as [number, number, number]) : null),
                ...(args['progress'] ? { progress: args['progress'] as { have: number; need: number } } : {}),
                ...(typeof args['hint'] === 'string' ? { hint: args['hint'] } : {}),
              });
              return true;
            }
            case 'stepHints':
              return stepHints.probe();
            // P6-030: a rebind as the Key bindings page makes it, unsaved: `{action, source}` (`{reset: true}` back to the defaults).
            case 'rebind': {
              if (args['reset'] === true) {
                input.setBindings(defaultBindings());
                return { ok: true };
              }
              const r = applyRebind(input.getBindings(), args['action'] as RebindableAction, String(args['source']));
              if (r.ok) input.setBindings(r.map);
              return { ok: r.ok, reason: r.reason ?? null };
            }
            case 'setting': {
              // Debug: set one stored setting by path ('access.objectiveMarker'). The menu is the real way; this is for scripts.
              const [group, name] = String(args['path']).split('.');
              settings.update((d) => {
                const g = (d as unknown as Record<string, Record<string, unknown>>)[group ?? ''];
                if (g && name !== undefined) g[name] = args['value'];
              }, String(args['path']));
              return settings.get();
            }
            case 'demoEyes': {
              // Debug: fake AIs around the rat (`{list: [{state, meter, dx, dz}]}`), or none to clear.
              const list = args['list'];
              const feet = regions.playerFeet() ?? [0, 0, 0];
              hud.setDemoAis(
                Array.isArray(list)
                  ? list.map((a: { state?: string; meter?: number; dx?: number; dz?: number }, i: number) => ({ id: `demo${i}`, state: a.state ?? 'patrol', meter: a.meter ?? 0, pos: [feet[0] + (a.dx ?? 0), 0, feet[2] + (a.dz ?? 0)] as [number, number, number] }))
                  : null,
              );
              return true;
            }
            case 'cutsceneCamera':
              // Debug (P6-026, negative controls of framing checks): {shot, camera} plays that shot with that camera; camera null clears it.
              setCutsceneCameraOverride(String(args['shot'] ?? ''), (args['camera'] ?? null) as Parameters<typeof setCutsceneCameraOverride>[1]);
              return true;
            case 'cutscene': {
              // Debug (P2-032): play a cutscene by id ({id}); resolves at once, the cutscene runs on its own. {skip: true} skips.
              if (args['skip'] === true) {
                cutscenes.skip();
                return true;
              }
              const id = String(args['id'] ?? '');
              if (!hasCutscene(id)) return false;
              // P2-121: {from: shot id} starts at that shot (iteration and stills).
              void playCutscene(id, typeof args['from'] === 'string' ? { from: args['from'] } : {});
              return true;
            }
            case 'hudOverlap': {
              // P2-115: the rat's screen box and the HUD elements on it (verify checks this on every shot; it must be empty).
              const rat = hud.ratRect();
              const items = hud.items();
              return { rat: rat ? [rat.x0, rat.y0, rat.x1, rat.y1].map((v) => Math.round(v)) : null, overlap: ratOverlaps(rat, items), items: items.map((i) => ({ name: i.name, rect: [i.rect.x0, i.rect.y0, i.rect.x1, i.rect.y1].map((v) => Math.round(v)) })) };
            }
            case 'cooking':
              // P2-016: the cooking minigame's state ({open: false} when closed): step, needle, markers, timing, input.
              return cooking.describe();
            case 'cookingDemo': {
              // P2-016: opens the minigame without a mission ({dish, seed}); {close: true} leaves it.
              if (args['close'] === true) {
                cooking.close();
                return cooking.describe();
              }
              cooking.close();
              const ok = cooking.open(String(args['dish'] ?? 'cheese_rind_ramen'), { seed: Number(args['seed'] ?? 1), demo: true, ...(typeof args['speed'] === 'number' ? { speed: args['speed'] } : {}) });
              return ok ? cooking.describe() : false;
            }
            case 'cookingHold':
              // P2-016 (shots): stops the cooking clock ({on: true}) for a still, then {on: false}.
              cooking.setHold(args['on'] === true);
              return true;
            case 'results': {
              // P6-004: the reveal's state; {play} runs the reveal under debug, {reduced} stands in for the preference,
              // {holdAt: 'row' | 'stamp' | 'forS' | 'card'} stops it after that stage's first event (null lets it go).
              return resultsScreen.debug(args as Parameters<typeof resultsScreen.debug>[0]);
            }
            case 'den': {
              // P2-026: the den hub state ({} reads it). {enter: true} enters the hub (shots), {card: true} opens Ginko's card.
              const read = (): Record<string, unknown> => ({ ...hub.describe(), variant: hub.isActive ? regions.currentVariant() : null });
              if (args['enter'] === true) return enterDen().then(read);
              if (args['card'] === true) hub.openCard();
              if (typeof args['cook'] === 'string') hub.cook(args['cook']);
              // P2-017: {stove: true} opens the stove's dish picker (shots); {kitchen: {ingredients, dishes, buff, tipsSeen}}
              // patches the save's kitchen (a debug save for den_cook).
              if (args['stove'] === true) hub.openPicker();
              // P2-027: {shop: true} / {wardrobe: true} open them (shots), {buy: id} and {wear: {slot, item}} act like the rows,
              // {save: {cheese, rank, completed, owned, equipped, cardsSeen, eventsSeen, codes}} patches the save (the shop's debug save).
              if (args['shop'] === true) hub.openShop();
              if (args['wardrobe'] === true) hub.openWardrobe();
              if (typeof args['buy'] === 'string') hub.purchase(args['buy']);
              // P3-018: {workshop: true} opens Denki's workshop, {gadgetPage: id} its gadget page, {upgrade: id} acts like
              // the upgrade row; {save: {parts, gadgets: {owned, equipped, upgrades}}} patches the save (a debug save).
              if (args['workshop'] === true) hub.openWorkshop();
              if (typeof args['gadgetPage'] === 'string') hub.workshop.openGadget(args['gadgetPage']);
              if (typeof args['upgrade'] === 'string') hub.upgrade(args['upgrade']);
              const wear = args['wear'] as { slot?: string; item?: string | null } | undefined;
              if (wear && typeof wear.slot === 'string') hub.wear(wear.slot as WardrobeSlot, wear.item ?? null);
              const sv = args['save'] as { cheese?: number; rank?: string; completed?: string[]; owned?: string[]; equipped?: Record<string, string>; cardsSeen?: string[]; eventsSeen?: string[]; codes?: Record<string, string>; parts?: Record<string, number>; gadgets?: { owned?: string[]; equipped?: string | null; pouch?: string | null; upgrades?: Record<string, number> }; records?: Record<string, { bestGrade?: Grade | null; bestTimeSec?: number | null; cheeseFound?: string[]; optionalDone?: string[] }> } | undefined;
              if (sv && typeof sv === 'object') {
                save.update((d) => {
                  if (typeof sv.cheese === 'number') d.cheese = sv.cheese;
                  // P5-034: the rank (a finale's debug save: Chapter 4 done but M40 keeps Made Rat).
                  if (typeof sv.rank === 'string' && sv.rank !== '') d.rank = sv.rank;
                  for (const id of sv.completed ?? []) d.missions[id] = { ...(d.missions[id] ?? emptyMissionRecord()), completed: true, plays: Math.max(1, d.missions[id]?.plays ?? 0) };
                  // P5-053: a mission select row's record (best grade and time, cheese found, the optional done).
                  for (const [id, r] of Object.entries(sv.records ?? {})) d.missions[id] = { ...(d.missions[id] ?? emptyMissionRecord()), ...r };
                  // P5-021: the save's secret codes (M26's page: a debug save with its own evidence room code for M35).
                  for (const [k, c] of Object.entries(sv.codes ?? {})) if (/^\d{4}$/.test(c)) d.codes[k] = c;
                  if (sv.owned) d.cosmetics.owned = [...sv.owned];
                  if (sv.equipped) d.cosmetics.equipped = { ...sv.equipped } as typeof d.cosmetics.equipped;
                  if (sv.cardsSeen) d.cardsSeen = [...sv.cardsSeen];
                  if (sv.eventsSeen) d.eventsSeen = [...sv.eventsSeen];
                  if (sv.parts) d.parts = { ...sv.parts };
                  if (sv.gadgets) {
                    if (sv.gadgets.owned) d.gadgets.owned = [...sv.gadgets.owned];
                    if (sv.gadgets.equipped !== undefined) d.gadgets.equipped = sv.gadgets.equipped;
                    if (sv.gadgets.pouch !== undefined) d.gadgets.pouch = sv.gadgets.pouch;
                    if (sv.gadgets.upgrades) d.gadgets.upgrades = { ...sv.gadgets.upgrades };
                  }
                });
              }
              const k = args['kitchen'] as { ingredients?: Record<string, number>; dishes?: string[]; buff?: { dish: string; grade: 'S' | 'A' | 'B' | 'C' } | null; tipsSeen?: string[] } | undefined;
              if (k && typeof k === 'object') {
                save.update((d) => {
                  if (k.ingredients) d.ingredients = { ...k.ingredients };
                  if (k.dishes) d.dishes = [...k.dishes];
                  if (k.buff !== undefined) d.buff = k.buff;
                  if (k.tipsSeen) d.tipsSeen = [...k.tipsSeen];
                });
              }
              return read();
            }
            case 'light':
              hud.setLight(args['v'] === null || args['v'] === undefined ? null : Number(args['v']));
              return true;
            case 'catSees':
              // Staging for UI shots only (P2-065): forces the gem's cat state on or off; null returns to the real one.
              hud.setCatSees(args['on'] === null || args['on'] === undefined ? null : args['on'] === true);
              return true;
            case 'creditsDemo':
              // Debug (P7-186): the title's Extras > Credits roll (a replay) for shots of its backdrops; resolves at once.
              void titleCredits();
              return true;
            case 'say':
              // Staging for UI checks only (P2-134): plays a dialogue by id through the normal subtitle path ({stop: true} ends it).
              if (args['stop'] === true) dialogue.stop();
              else void dialogue.play(String(args['id'] ?? ''));
              return true;
            default:
              return undefined;
          }
        },
        cutsceneFacts: () => {
          if (!cutscenes.playing) return null;
          const c = cutscenes.describe();
          return { id: cutscenes.id ?? '', shot: (c['shot'] as string | null) ?? null, t: Number(c['t'] ?? 0), shotT: Number(c['shotT'] ?? 0) };
        },
        missionFacts: () => {
          const f = missions.facts();
          return { id: f.id, status: f.status, objective: f.objective ? `${f.objective.id}: ${f.objective.text}` : null };
        },
      },
      __BUILD_ID__,
    );
    // Scenario option `lockstep: true` (P2-093): fixed sim per render frame from the first step of the scenario.
    if (new URLSearchParams(location.search).get('lockstep') === '1') game.loop.setLockstep(true);
    // P2B-031: `aitrace=1` records what the guards are told (`region('aiTrace')`), for the idle layer perception test fixtures.
    if (new URLSearchParams(location.search).get('aitrace') === '1') AI_TRACE.on = true;
    // Slow frame negative control (P2-118): `slowframe=25` burns 25 ms inside every frame's update, so the frame time gate must fail.
    const slow = Number(new URLSearchParams(location.search).get('slowframe'));
    if (slow > 0) setSlowFrame(slow);
    // Caught flow fade negative control (P2-139): `retryfade=900` makes the fade to black 900 ms, so the fade checks must fail.
    const retryFade = Number(new URLSearchParams(location.search).get('retryfade'));
    if (retryFade > 0) retryFlow.setDebugFadeMs(retryFade);
    // Caught flow stall negative control (P5-040): `reloadstall=2500` adds 2.5 s of busy main thread work to a checkpoint
    // reload, so m02_caught_flow's control back check must fail on any machine.
    const reloadStall = Number(new URLSearchParams(location.search).get('reloadstall'));
    if (reloadStall > 0) retryFlow.setDebugStallMs(reloadStall);
    // P5-040: `reloadloud=1` drops the quiet flag of checkpoint reloads (the loading screen comes up), the second negative control.
    if (new URLSearchParams(location.search).get('reloadloud') === '1') loading.debugLoudReloads = true;
    // Reverb swap negative control (P2B-112): `reverbslow=50` burns 50 ms each time the wet bus makes a convolver (the node
    // swap two frames after a region swap), so audio_reverb's 40 ms audio part check must fail.
    // Chapter card skip negative control (P5-050): `cardskipslow=400` makes Enter end a card 400 ms after the press, so the
    // finale skip scenarios' "leaving on the next frame or within 200 ms" check must fail.
    const cardSkipSlow = Number(new URLSearchParams(location.search).get('cardskipslow'));
    if (cardSkipSlow > 0) chapterCards.setDebugSkipDelay(cardSkipSlow);
    const reverbSlow = Number(new URLSearchParams(location.search).get('reverbslow'));
    if (reverbSlow > 0) audio.reverb.setDebugSlowSwap(reverbSlow);
    // P5-107: the bots' chunk is in before a script can call one, so a first bot run starts on the frame it is called.
    await preloadAutopilot().catch(() => undefined);
    api.ready = true;
  }
  // P4-070: a page reloaded by Retry (or by a stale page's own reload) goes straight back where it was going.
  resumedFrom = takeResume(session, Date.now());
  if (resumedFrom) resumeFrom(resumedFrom.target);
}

void boot();
