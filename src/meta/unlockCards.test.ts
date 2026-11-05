import { describe, expect, it } from 'vitest';
import { rankLine } from './rewards';
import { unlockCards } from './unlockCards';

describe('results unlock cards (P6-004)', () => {
  it('a shop cosmetic shows on Haru and says where to get it', () => {
    const [card] = unlockCards(['aviators_gold']);
    expect(card?.kind).toBe('cosmetic');
    expect(card?.wear).toEqual([['eyes', 'aviatorsGold']]);
    expect(card?.sub).toBe("Now at Obaa Miso's stall");
  });
  it('a reward only cosmetic is his already', () => {
    expect(unlockCards(['gold_chain'])[0]?.sub).toBe('Yours. Wear it from the wardrobe');
  });
  it('two cosmetics share one Haru; dishes come after, with their buff', () => {
    const cards = unlockCards(['sunglasses', 'cheese_rind_ramen', 'toothpick']);
    expect(cards.map((c) => c.kind)).toEqual(['cosmetic', 'dish']);
    expect(cards[0]?.wear).toEqual([
      ['eyes', 'sunglasses'],
      ['mouth', 'toothpick'],
    ]);
    expect(cards[0]?.title).toBe('Sunglasses, Toothpick');
    expect(cards[1]?.icon).toBe('icon_dish_cheese_rind_ramen');
    expect(cards[1]?.sub).toBe('Bigger stamina bar on your next job');
  });
  it('a gadget gets its own card, an unknown id none', () => {
    expect(unlockCards(['thread_line'])[0]?.kind).toBe('gadget');
    expect(unlockCards(['not_an_item'])).toEqual([]);
  });
  it('every rank past the first has a line from Tetsu', () => {
    for (const id of ['runner', 'courier', 'made_rat', 'wakagashira']) expect(rankLine(id)).toBeTruthy();
  });
});
