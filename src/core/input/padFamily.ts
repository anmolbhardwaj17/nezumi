/**
 * Which kind of controller a Gamepad API id string names (P2-075). Prompts draw that family's glyphs: Xbox style letters,
 * PlayStation shapes, or plain numbers for any other pad. Pure, so it is tested against real id strings.
 *
 * Id formats seen in browsers:
 * - Chrome and Edge: `Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)`, `Xbox 360 Controller (XInput STANDARD GAMEPAD)`
 * - Firefox: `045e-0b13-Xbox Wireless Controller`, on macOS without leading zeros: `54c-ce6-DualSense Wireless Controller`
 * - Safari: the product name only, `DualSense Wireless Controller`, `Xbox Wireless Controller`
 */
export type PadFamily = 'xbox' | 'playstation' | 'generic';
/** What the prompts draw: key caps and mouse, one pad family, or (P7-007) the on screen touch buttons. */
export type PromptDevice = 'keyboard' | PadFamily | 'touch';
export const PROMPT_DEVICES: readonly PromptDevice[] = ['keyboard', 'xbox', 'playstation', 'generic', 'touch'];

export interface PadIdInfo {
  family: PadFamily;
  /** USB vendor id, 4 lower case hex digits, when the id carries one. */
  vendor: string | null;
  product: string | null;
  /** The product name without the vendor and mapping parts. */
  name: string;
}

/** Sony. */
const PLAYSTATION_VENDORS = new Set(['054c']);
/** Microsoft, and makers whose pads are Xbox licensed or XInput only: PDP, PowerA, Mad Catz, Valve (Steam Input and the Steam Deck present an Xbox pad). */
const XBOX_VENDORS = new Set(['045e', '0e6f', '24c6', '0738', '28de']);
/** Logitech F310, F510 and F710 in XInput mode (their DirectInput mode is a numbered pad). */
const XINPUT_PRODUCTS: Record<string, ReadonlySet<string>> = { '046d': new Set(['c21d', 'c21e', 'c21f']) };

const hex4 = (s: string): string => s.toLowerCase().padStart(4, '0');

export function parsePadId(id: string): PadIdInfo {
  const raw = String(id ?? '').trim();
  let vendor: string | null = null;
  let product: string | null = null;
  let name = raw;
  const chrome = /vendor:\s*([0-9a-f]{1,4})\s*product:\s*([0-9a-f]{1,4})/i.exec(raw);
  const firefox = /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-(.*)$/i.exec(raw);
  if (chrome && chrome[1] && chrome[2]) {
    vendor = hex4(chrome[1]);
    product = hex4(chrome[2]);
    name = raw.replace(/\s*\(.*\)\s*$/, '');
  } else if (firefox && firefox[1] && firefox[2]) {
    vendor = hex4(firefox[1]);
    product = hex4(firefox[2]);
    name = firefox[3] ?? '';
  } else {
    name = raw.replace(/\s*\(.*\)\s*$/, '');
  }
  return { family: familyOf(raw, vendor, product), vendor, product, name: name.trim() };
}

function familyOf(raw: string, vendor: string | null, product: string | null): PadFamily {
  const s = raw.toLowerCase();
  if (vendor && PLAYSTATION_VENDORS.has(vendor)) return 'playstation';
  if (/dualsense|dualshock|playstation|\bps[345]\b|ps[345] controller/.test(s)) return 'playstation';
  if (vendor && XBOX_VENDORS.has(vendor)) return 'xbox';
  if (vendor && product && XINPUT_PRODUCTS[vendor]?.has(product)) return 'xbox';
  if (/xbox|xinput/.test(s)) return 'xbox';
  return 'generic';
}

/** The family alone. */
export const padFamily = (id: string): PadFamily => parsePadId(id).family;
