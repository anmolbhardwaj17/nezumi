import type { MissionScriptHost } from './def';

/** The members of `MissionScriptHost` that most script tests do not care about (P2-015). Spread it under the members a test does use. */
export const scriptHostDefaults = (): Pick<MissionScriptHost, 'region' | 'done' | 'complete' | 'spawnActors' | 'addProps' | 'addObject' | 'addInteractable' | 'guards' | 'tipGuard' | 'setMarker'> => ({
  region: () => undefined,
  done: () => [],
  complete: () => undefined,
  spawnActors: () => () => undefined,
  addProps: () => () => undefined,
  addObject: () => () => undefined,
  addInteractable: () => () => undefined,
  guards: () => [],
  tipGuard: () => false,
  setMarker: () => undefined,
});
