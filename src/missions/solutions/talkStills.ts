import { cutscene, shot, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';

/** Whether line `index` (0 based) of dialogue `dialogue` has started this run (the debug event log's `dialogue:line`). */
const said =
  (dialogue: string, index: number) =>
  (w: World): boolean =>
    w.events().some((e) => {
      if (e.type !== 'dialogue:line') return false;
      const d = e.data as { dialogue?: string | null; index?: number } | undefined;
      return d?.dialogue === dialogue && d.index === index;
    });

/** A talk objective is current in a running mission. */
const inTalk = (w: World): boolean => w.mission().status === 'running' && w.mission().objective?.type === 'talk';

/**
 * P4-084: a still for each line of a mission's end talk (`<prefix>_talk_<n>`, browser.mjs `talkStillCheck`: the talk two-shot
 * is on, Haru and the speaker whole on screen and under no HUD). Up to `lines` lines; a line that never comes (an optional
 * last line, M01's "not one pup woke") ends the stills once the talk is over. The rat stands still meanwhile (no moves).
 */
export function talkStills(prefix: string, dialogue: string, lines: number): Step[] {
  const out: Step[] = [];
  for (let i = 0; i < lines; i++) {
    out.push(waitUntil(`line ${i + 1} of ${dialogue}, or the talk over`, (w) => said(dialogue, i)(w) || !inTalk(w), { timeout: 40 }));
    out.push(when((w) => said(dialogue, i)(w) && inTalk(w), [wait(0.3), shot(`${prefix}_talk_${i + 1}`)]));
  }
  return out;
}

/** P7-190: the run is past its last step (the outro objective is current, or the mission ended): a goto `until`. */
export const atOutro = (w: World): boolean => w.mission().status !== 'running' || w.mission().objective?.type === 'cutscene';

/**
 * P7-190: a still in each shot of mission `mission`'s outro (`<prefix>_outro_<n>`, 1.2 s into the shot: past the fade in, and
 * the closing shot's fade out comes later). The outro is the mission's last objective, so the bot watches it to the results.
 * P7-180: one cutscene step that waits up to `startWait` s for the outro: any other step that starts while a cutscene plays
 * watches it to its end with no stills (the runner's rule), and the outro starts the frame its node binds, so a waitUntil
 * before it raced the start (M22 and M26 lost every still). Put no step between the last move and this.
 */
export function outroStills(prefix: string, mission: string, shots = 3, startWait = 30): Step[] {
  return [cutscene({ start: startWait, timeout: 120, shots: Array.from({ length: shots }, (_, i) => ({ name: `${prefix}_outro_${i + 1}`, shot: `${mission}_outro_s${i + 1}`, after: 1.2 })) })];
}
