import { describe, expect, it } from 'vitest';
import { padFamily, parsePadId } from './padFamily';

/** Real Gamepad API id strings, as Chrome, Firefox and Safari report them (P2-075). */
const REAL_IDS: Array<[string, 'xbox' | 'playstation' | 'generic']> = [
  // Xbox style
  ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox'],
  ['Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'xbox'],
  ['Xbox One Controller (STANDARD GAMEPAD Vendor: 045e Product: 02ea)', 'xbox'],
  ['045e-0b13-Xbox Wireless Controller', 'xbox'],
  ['45e-2e0-Xbox Wireless Controller', 'xbox'],
  ['Xbox Wireless Controller', 'xbox'],
  ['Controller (Xbox One For Windows) (STANDARD GAMEPAD Vendor: 045e Product: 02ff)', 'xbox'],
  ['Logitech Gamepad F310 (STANDARD GAMEPAD Vendor: 046d Product: c21d)', 'xbox'],
  ['PowerA Xbox Series X Controller (STANDARD GAMEPAD Vendor: 20d6 Product: 2001)', 'xbox'],
  ['Controller (Vendor: 24c6 Product: 543a)', 'xbox'],
  ['Steam Virtual Gamepad (Vendor: 28de Product: 11ff)', 'xbox'],
  // PlayStation
  ['DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'playstation'],
  ['054c-0ce6-DualSense Wireless Controller', 'playstation'],
  ['54c-ce6-DualSense Wireless Controller', 'playstation'],
  ['DualSense Wireless Controller', 'playstation'],
  ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)', 'playstation'],
  ['54c-9cc-Wireless Controller', 'playstation'],
  ['DUALSHOCK 4 Wireless Controller', 'playstation'],
  ['PLAYSTATION(R)3 Controller (STANDARD GAMEPAD Vendor: 054c Product: 0268)', 'playstation'],
  ['DualSense Edge Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0df2)', 'playstation'],
  // Other pads: numbered glyphs
  ['Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', 'generic'],
  ['57e-2009-Pro Controller', 'generic'],
  ['8BitDo SN30 Pro (Vendor: 2dc8 Product: 6101)', 'generic'],
  ['Logitech Dual Action (STANDARD GAMEPAD Vendor: 046d Product: c216)', 'generic'],
  ['Stadia Controller rev. A (STANDARD GAMEPAD Vendor: 18d1 Product: 9400)', 'generic'],
  ['USB Gamepad (Vendor: 0079 Product: 0011)', 'generic'],
  ['Wireless Controller', 'generic'],
  ['fake pad', 'generic'],
  ['', 'generic'],
];

describe('pad family from the Gamepad API id (P2-075)', () => {
  it.each(REAL_IDS)('%s is %s', (id, family) => {
    expect(padFamily(id)).toBe(family);
  });
  it('reads the vendor and product in the Chrome and the Firefox form, and the plain name', () => {
    expect(parsePadId('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toEqual({ family: 'playstation', vendor: '054c', product: '0ce6', name: 'DualSense Wireless Controller' });
    expect(parsePadId('45e-b13-Xbox Wireless Controller')).toEqual({ family: 'xbox', vendor: '045e', product: '0b13', name: 'Xbox Wireless Controller' });
    expect(parsePadId('Xbox Wireless Controller')).toEqual({ family: 'xbox', vendor: null, product: null, name: 'Xbox Wireless Controller' });
  });
});
