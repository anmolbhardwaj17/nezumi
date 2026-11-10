/**
 * P6-040: the ending credits as data (src/data/credits.json) and the rows the roll draws. Pure: `validateCredits` is the
 * file's schema (credits.test.ts), `buildCredits` turns the sections into blocks of rows. A `kind: assets` section is filled
 * at run time from the delivered audio files of the asset manifest (`source: music` the music files, `sfx_voice` the sounds
 * and the voices); with none delivered the section is left out (nothing to credit). Japanese shows only when it is a word of
 * the signage list (`knownJa`), as every other screen does.
 */

export type CreditsKind = 'roll' | 'cast' | 'assets';
export const CREDITS_KINDS: readonly CreditsKind[] = ['roll', 'cast', 'assets'];
export const CREDITS_SOURCES = ['music', 'sfx_voice'] as const;
export type CreditsSource = (typeof CREDITS_SOURCES)[number];

export interface CreditsEntry {
  role?: string;
  name?: string;
  ja?: string;
  license?: string;
  character?: string;
  text?: string;
}

export interface CreditsSection {
  id: string;
  kind: CreditsKind;
  heading: string;
  ja?: string;
  entries?: CreditsEntry[];
  source?: CreditsSource;
}

export interface CreditsData {
  version: number;
  note?: string;
  sections: CreditsSection[];
}

/** One delivered audio file of the manifest (its id and the ingest type: music, sfx or voice). */
export interface DeliveredAudio {
  id: string;
  type?: string;
}

/** One row of a block: a role and a name side by side, or one centred line. */
export interface CreditsRow {
  role?: string;
  name?: string;
  /** The name's Japanese (a signage word), drawn after the name. */
  ja?: string;
  text?: string;
}

export interface CreditsBlock {
  id: string;
  heading: string;
  ja: string | null;
  rows: CreditsRow[];
  /** The opening title block (NEZUMI), drawn large. */
  title: boolean;
}

const str = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** Problems with a credits file (an empty list: it can play). */
export function validateCredits(raw: unknown): string[] {
  const out: string[] = [];
  const d = raw as Partial<CreditsData> | null;
  if (!d || typeof d !== 'object') return ['credits: not an object'];
  if (d.version !== 1) out.push(`credits: version ${String(d.version)} (wanted 1)`);
  if (!Array.isArray(d.sections) || d.sections.length === 0) return [...out, 'credits: no sections'];
  const ids = new Set<string>();
  d.sections.forEach((s, i) => {
    const at = `section ${i}${s && str(s.id) ? ` (${s.id})` : ''}`;
    if (!s || typeof s !== 'object') return void out.push(`${at}: not an object`);
    if (!str(s.id)) out.push(`${at}: no id`);
    else if (ids.has(s.id)) out.push(`${at}: duplicate id`);
    else ids.add(s.id);
    if (!CREDITS_KINDS.includes(s.kind)) out.push(`${at}: kind ${String(s.kind)} is not one of ${CREDITS_KINDS.join(', ')}`);
    if (!str(s.heading)) out.push(`${at}: no heading`);
    if (s.ja !== undefined && !str(s.ja)) out.push(`${at}: an empty ja`);
    if (s.kind === 'assets') {
      if (!(CREDITS_SOURCES as readonly string[]).includes(String(s.source))) out.push(`${at}: an assets section needs a source (${CREDITS_SOURCES.join(' or ')})`);
      if (s.entries !== undefined) out.push(`${at}: an assets section is filled at run time (no entries)`);
      return;
    }
    if (!Array.isArray(s.entries) || s.entries.length === 0) return void out.push(`${at}: no entries`);
    s.entries.forEach((e, j) => {
      const where = `${at} entry ${j}`;
      if (!e || typeof e !== 'object') return void out.push(`${where}: not an object`);
      for (const k of Object.keys(e)) if (!['role', 'name', 'ja', 'license', 'character', 'text'].includes(k)) out.push(`${where}: unknown key ${k}`);
      if (s.kind === 'cast') {
        if (!str(e.character) || !str(e.name) || !str(e.role)) out.push(`${where}: a cast entry needs character, name and role`);
      } else if (!str(e.text) && !(str(e.role) && str(e.name))) out.push(`${where}: needs text, or a role and a name`);
      for (const k of ['role', 'name', 'ja', 'license', 'text'] as const) if (e[k] !== undefined && !str(e[k])) out.push(`${where}: an empty ${k}`);
    });
  });
  if (!d.sections.some((s) => s && s.kind === 'roll' && str(s.heading))) out.push('credits: no roll section');
  return out;
}

/** "mus_oath_feast_warm" as a track title: "Oath Feast Warm". */
export const trackTitle = (id: string): string =>
  id
    .replace(/^mus_/, '')
    .split('_')
    .filter(Boolean)
    .map((w) => (w.length <= 2 && /\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');

/** Who made the delivered audio (the request system's maker: decisions.md 2026-11-10, P6-040). */
export const AUDIO_MAKER = 'Anmol';

/** The rows of a `kind: assets` section from the delivered audio (none: no rows, the section is left out). */
export function assetRows(source: CreditsSource, audio: readonly DeliveredAudio[]): CreditsRow[] {
  const typeOf = (a: DeliveredAudio): string => a.type ?? (a.id.startsWith('mus_') ? 'music' : a.id.startsWith('vo_') ? 'voice' : 'sfx');
  if (source === 'music') {
    return audio
      .filter((a) => typeOf(a) === 'music')
      .map((a) => a.id)
      .sort()
      .map((id) => ({ role: trackTitle(id), name: AUDIO_MAKER }));
  }
  const sfx = audio.filter((a) => typeOf(a) === 'sfx').length;
  const voice = audio.filter((a) => typeOf(a) === 'voice').length;
  const rows: CreditsRow[] = [];
  if (sfx > 0) rows.push({ role: `Sound effects (${sfx})`, name: AUDIO_MAKER });
  if (voice > 0) rows.push({ role: `Voice lines (${voice})`, name: AUDIO_MAKER });
  return rows;
}

/** The blocks the roll draws, in the file's order (empty asset sections left out). */
export function buildCredits(data: CreditsData, audio: readonly DeliveredAudio[], knownJa: (ja: string) => boolean): CreditsBlock[] {
  const ja = (v: string | undefined): string | null => (v && knownJa(v) ? v : null);
  const out: CreditsBlock[] = [];
  data.sections.forEach((s, i) => {
    let rows: CreditsRow[];
    if (s.kind === 'assets') rows = s.source ? assetRows(s.source, audio) : [];
    else
      rows = (s.entries ?? []).map((e): CreditsRow => {
        if (e.text) return { text: e.text };
        if (s.kind === 'cast') {
          const j = ja(e.ja);
          return { role: e.role ?? '', name: e.name ?? '', ...(j ? { ja: j } : {}) };
        }
        return { role: e.role ?? '', name: e.license ? `${e.name ?? ''} (${e.license})` : (e.name ?? '') };
      });
    if (rows.length === 0) return;
    out.push({ id: s.id, heading: s.heading, ja: ja(s.ja), rows, title: i === 0 });
  });
  return out;
}

/** The save's `eventsSeen` key once the roll has played (a later roll is a replay: skippable at once). */
export const CREDITS_SEEN = 'credits_seen';

/** The closing card after the credits (a text card in the chapter card style; its Japanese is the signage word 鼠). */
export const CLOSING_CARD = {
  id: 'ending_close',
  kicker: 'The end',
  ja: '鼠',
  en: 'Kurohama wakes. Tomorrow brings another message.',
  keyart: 'keyart_credits_epilogue',
} as const;

/** The music under the roll (the ending's track; its placeholder stem until the file arrives). */
export const CREDITS_MUSIC = 'mus_ending';
