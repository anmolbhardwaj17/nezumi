import type { MissionDef, MissionScript, MissionScriptHost } from '../runtime/def';
import { nearestResponder } from '../../systems/heist';
import { CODE_KEY } from '../m26/data';

/**
 * HEISTLAB (a debug mission, not part of the story, P5-015): heist_lab as a running mission, the heist toolkit the way M35
 * uses it (GAME.md "Chapter 4 systems", Heist toolkit). Steps: pick a vent (two markers, either commits: `heist:entry`), then
 * the either-order pair (`anyOf`) open the desk drawer (`drawer:open`) and enter the code on the floor pad (`keypad:ok`, the
 * save's M26 evidence room code), then go through the door it opened. Three wrong presses in a row ring the alarm
 * (`heist:alarm`): the nearest officer walks from the guard room to look at the pad. In the lab he is deaf and blind
 * (`overrides`), so a run tests the toolkit, not stealth. Scenario heist_lab.
 */
export const HEISTLAB_GROUP = 'desk_and_pad';

function heistScript(host: MissionScriptHost): MissionScript {
  // The pad takes the save's code (drawn once per save, the one M26's page shows); every start, restart and load of the lab
  // resets the set (staged on the first step the lab is the current region).
  const code = host.secretCode?.(CODE_KEY) ?? null;
  let staged = false;
  let sent: string | null = null;
  const offs = [
    host.bus.on('region:loaded', () => {
      staged = false;
    }),
    host.bus.on('heist:entry', () => {
      if (host.current() === 'entry') host.complete('entry');
    }),
    host.bus.on('drawer:open', (e) => {
      if (e.id === 'desk') host.complete('drawer');
    }),
    host.bus.on('keypad:ok', (e) => {
      if (e.id === 'evidence') host.complete('keypad');
    }),
    host.bus.on('heist:alarm', (e) => {
      // The nearest officer comes to look at the pad (once a run).
      if (sent) return;
      const id = nearestResponder(host.guards(), e.pos);
      const watch = host.anchor('guard_watch');
      if (!id || !watch) return;
      sent = id;
      host.routeGuard?.(id, [{ pos: watch, wait: 600, look: false, yaw: -Math.PI / 2 }], 'pingpong');
      host.emit('officer_sent', { id });
    }),
  ];
  return {
    step: () => {
      if (staged || host.region() !== 'heist_lab') return;
      staged = true;
      host.stageRegion?.({ heist: { reset: true, code } });
    },
    dispose: () => {
      for (const off of offs) off();
    },
  };
}

export const HEISTLAB_MISSION: MissionDef = {
  id: 'HEISTLAB',
  title: 'Heist Lab',
  regions: ['heist_lab'],
  start: { region: 'heist_lab', anchor: 'start' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [
    { id: 'entry', type: 'scripted', text: 'Pick a vent to get in', hint: 'Walk into either vent', region: 'heist_lab', marker: 'vent_a', markers: ['vent_b'] },
    { id: 'drawer', type: 'scripted', text: 'Open the desk drawer', hint: '{interact} Pull the drawer', region: 'heist_lab', marker: 'drawer', anyOf: HEISTLAB_GROUP, after: ['entry'] },
    { id: 'keypad', type: 'scripted', text: 'Enter the code on the floor pad', hint: 'Stand still on each digit in turn', region: 'heist_lab', marker: 'keypad', anyOf: HEISTLAB_GROUP, after: ['entry'] },
    { id: 'evidence', type: 'reach', text: 'Go into the evidence room', anchor: 'evidence_in', radius: 0.3, region: 'heist_lab', after: ['drawer', 'keypad'] },
  ],
  checkpoints: [],
  cheese: [],
  reward: 0,
  actors: [{ id: 'officer', archetype: 'officer', at: 'guard_post', overrides: { fillRate: 0, hearing: 0 } }],
  spots: [
    { objective: 'entry', region: 'heist_lab', at: 'vent_a', radius: 0.15, note: 'either vent: the commit zone just inside each (vent_a, vent_b)' },
    { objective: 'drawer', region: 'heist_lab', at: 'drawer', radius: 0.26, note: 'the drawer handle interactable' },
    { objective: 'keypad', region: 'heist_lab', at: 'keypad', radius: 0.64, note: 'the whole pad (its ring round it); judged by the code entered on it' },
  ],
  script: heistScript,
};
