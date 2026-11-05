import type { FacePreset } from './presets';

/**
 * P6-003 (the first part of P2-074): the face a dialogue line's `emotion` puts on its speaker. Each word of
 * `src/data/dialogue/*.json` maps to a preset; a word the table does not name reads neutral (`emotion.test.ts` keeps the
 * table complete).
 */
const FACE_GROUPS: ReadonlyArray<[FacePreset, readonly string[]]> = [
  ['scared', ['scared', 'panicked', 'panic', 'nervous', 'worried', 'alarmed', 'shaken', 'uneasy', 'strained']],
  ['surprised', ['surprised', 'awed', 'shouting', 'shout', 'urgent']],
  ['determined', ['determined', 'focused', 'alert', 'whisper', 'quiet', 'tense', 'earnest', 'steady', 'professional', 'solemn', 'reverent', 'grave', 'grim']],
  ['suspicious', ['suspicious', 'wary', 'puzzled', 'confused', 'scolding', 'cold', 'bored', 'dry', 'wry', 'rueful']],
  ['curious', ['curious', 'thinking', 'thoughtful', 'hopeful', 'dreamy']],
  ['smug', ['smug', 'cocky', 'cheeky', 'sly', 'mocking', 'proud', 'amused']],
  ['laugh', ['happy', 'delighted', 'excited', 'cheerful', 'merry', 'drunk']],
  ['neutral', ['warm', 'calm', 'tender', 'fond', 'relieved', 'sheepish']],
  ['sad', ['sad', 'somber', 'wistful', 'tired']],
  ['angry', ['angry', 'annoyed', 'grumpy', 'disgusted']],
  ['pain', ['pained']],
  ['sleepy', ['sleepy', 'groggy', 'dazed']],
];

const EMOTION_FACE = new Map<string, FacePreset>(FACE_GROUPS.flatMap(([preset, words]) => words.map((w) => [w, preset] as const)));

/** The preset of a line's emotion: neutral for none or a word the table does not know. */
export const faceForEmotion = (emotion: string | undefined): FacePreset => (emotion ? (EMOTION_FACE.get(emotion) ?? 'neutral') : 'neutral');

/** Whether the table names this emotion. */
export const hasEmotionFace = (emotion: string): boolean => EMOTION_FACE.has(emotion);
