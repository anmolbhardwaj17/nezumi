import type { DialogueLine } from '../../narrative/dialogue';
import type { SubtitleSink } from '../../narrative/dialogueSystem';
import type { GlyphSource } from '../glyphs/context';
import { renderPromptText } from '../glyphs/draw';
import { hasActionTokens } from '../glyphs/promptText';
import type { PortraitCache } from './portraitCache';
import { isFullBodyPortrait } from './portraits';

const NAMES: Record<string, string> = {
  haru: 'Haru', ginko: 'Ginko', tetsu: 'Tetsu', miso: 'Obaa Miso', denki: 'Denki', kobu: 'Kobu', gonzo: 'Gonzo', karasu: 'Karasu', shiro: 'Shiro',
  young_tetsu: 'Young Tetsu',
  // P4-029: young Shiro (M24's kitten, portrait_kit_shiro) and the old cook of the flashbacks; the white cat until Haru learns
  // the name (M23 to M27, Shiro's portrait through PORTRAIT_ALIASES).
  kit_shiro: 'Kitten',
  old_cook: 'Old cook',
  white_cat: 'White cat',
};

export const speakerName = (speaker: string): string => NAMES[speaker] ?? speaker.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * Minimal bottom subtitle box: speaker name, portrait and the line. The portrait box shows only when the speaker has a
 * painted portrait (`portraitUrl`, see `portraits.ts`); a speaker with no art gets no box at all, never a letter (P2-116).
 * P1-008 restyles it; the structure (`.subtitle-box`, `.sub-portrait`, `.sub-name`, `.sub-text`) is what it builds on.
 * P2-134: with a `portraits` cache the box shows only a decoded portrait: one still loading is hidden (the line shows as a
 * speaker with no art) and appears when it is ready, if the same line is still up. `data-portrait` says which:
 * `ready`, `pending` or `none`.
 */
export function createSubtitleBox(
  root: HTMLElement,
  portraitUrl: (speaker: string, lineId?: string) => string | null,
  glyphs?: GlyphSource,
  portraits?: PortraitCache,
): SubtitleSink & { tick(): void; suppress(on: boolean): void } {
  const box = document.createElement('div');
  box.className = 'subtitle-box';
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  box.hidden = true;
  const portrait = document.createElement('div');
  portrait.className = 'sub-portrait';
  const body = document.createElement('div');
  body.className = 'sub-body';
  const name = document.createElement('div');
  name.className = 'sub-name';
  const text = document.createElement('div');
  text.className = 'sub-text';
  body.append(name, text);
  box.append(portrait, body);
  root.appendChild(box);
  // A line with `{action}` tokens ("Press {interact} to talk", P2-075) draws the device's glyphs and redraws on a switch.
  let tokenLine: string | null = null;
  let drawnKey = '';
  const drawText = (line: string): void => {
    if (glyphs && hasActionTokens(line)) {
      tokenLine = line;
      drawnKey = glyphs.promptKey;
      renderPromptText(text, line, glyphs.getBindings(), glyphs.promptDevice, glyphs.padFamily, 24);
    } else {
      tokenLine = null;
      text.textContent = line;
    }
  };

  /** Counts shown lines, so a portrait that finishes loading only appears on the line that asked for it. */
  let shown = 0;
  const setPortrait = (url: string | null, state: 'ready' | 'pending' | 'none'): void => {
    const on = state === 'ready' && !!url;
    portrait.hidden = !on;
    portrait.classList.toggle('head-crop', on && !!url && isFullBodyPortrait(url));
    portrait.style.backgroundImage = on && url ? `url("${url}")` : '';
    box.classList.toggle('no-portrait', !on);
    box.dataset['portrait'] = state;
  };

  return {
    show(line: DialogueLine): void {
      const url = portraitUrl(line.speaker, line.id);
      const n = ++shown;
      if (!url) setPortrait(null, 'none');
      else if (!portraits || portraits.ready(url)) setPortrait(url, 'ready');
      else {
        setPortrait(url, 'pending');
        void portraits.load(url).then((ok) => {
          if (n === shown && !box.hidden) setPortrait(ok ? url : null, ok ? 'ready' : 'none');
        });
      }
      name.textContent = speakerName(line.speaker);
      drawText(line.text);
      box.dataset['speaker'] = line.speaker;
      box.classList.remove('sub-fading');
      box.style.transitionDuration = '';
      box.hidden = false;
    },
    hide(): void {
      box.hidden = true;
      box.classList.remove('sub-fading');
      box.style.transitionDuration = '';
      tokenLine = null;
    },
    fadeOut(ms: number): void {
      if (box.hidden) return;
      box.style.transitionDuration = `${Math.max(0, Math.round(ms))}ms`;
      box.classList.add('sub-fading');
    },
    /** P7-013: hides the box without ending the line (the pause menu is up: a bark's subtitle must not show under it). */
    suppress(on: boolean): void {
      box.classList.toggle('sub-suppressed', on);
    },
    tick(): void {
      if (tokenLine !== null && glyphs && !box.hidden && drawnKey !== glyphs.promptKey) drawText(tokenLine);
    },
  };
}
