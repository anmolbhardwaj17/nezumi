import type { DialogueLine } from '../../narrative/dialogue';
import type { SubtitleSink } from '../../narrative/dialogueSystem';

const NAMES: Record<string, string> = {
  haru: 'Haru', ginko: 'Ginko', tetsu: 'Tetsu', miso: 'Obaa Miso', denki: 'Denki', kobu: 'Kobu', gonzo: 'Gonzo', karasu: 'Karasu', shiro: 'Shiro',
  young_tetsu: 'Tetsu',
};

export const speakerName = (speaker: string): string => NAMES[speaker] ?? speaker.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * Minimal bottom subtitle box: speaker name, portrait (when the file exists, else an initial) and the line.
 * P1-008 restyles it; the structure (`.subtitle-box`, `.sub-portrait`, `.sub-name`, `.sub-text`) is what it builds on.
 */
export function createSubtitleBox(root: HTMLElement, portraitUrl: (speaker: string) => string | null): SubtitleSink {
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

  return {
    show(line: DialogueLine): void {
      const url = portraitUrl(line.speaker);
      portrait.textContent = url ? '' : speakerName(line.speaker).charAt(0);
      portrait.style.backgroundImage = url ? `url("${url}")` : '';
      name.textContent = speakerName(line.speaker);
      text.textContent = line.text;
      box.dataset['speaker'] = line.speaker;
      box.hidden = false;
    },
    hide(): void {
      box.hidden = true;
    },
  };
}
