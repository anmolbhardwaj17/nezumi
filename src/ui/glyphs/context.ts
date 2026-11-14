import { defaultBindings, type BindingMap, type PadFamily, type PromptDevice } from '../../core/input';

/**
 * What any prompt needs to draw its glyphs (P2-075). The InputManager provides all of it; UI code takes this narrow
 * shape so the art bench and tests can pass a fixed device.
 */
export interface GlyphSource {
  /** keyboard, or the family of the pad used last. */
  readonly promptDevice: PromptDevice;
  /** Family of the pad used last (the rebinding page shows it while the keyboard is in use). */
  readonly padFamily: PadFamily;
  /** Changes when the device, the pad family or the bindings change: a live prompt redraws on a new key. */
  readonly promptKey: string;
  getBindings(): BindingMap;
}

/** A fixed source (art bench, tests). */
export function fixedGlyphs(device: PromptDevice = 'keyboard', bindings: BindingMap = defaultBindings()): GlyphSource {
  return { promptDevice: device, padFamily: device === 'keyboard' || device === 'touch' ? 'xbox' : device, promptKey: device, getBindings: () => bindings };
}
