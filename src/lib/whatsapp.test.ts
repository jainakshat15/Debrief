import { describe, expect, it } from 'vitest';
import { whatsAppHref, whatsAppMessage } from './whatsapp';

describe('WhatsApp message', () => {
  it('has the title, the note and the link', () => {
    expect(whatsAppMessage('Quiz: 2*3 & more', ' Closes Friday ', 'https://a.test/q')).toBe(
      '*Quiz: 23 & more*\n\nCloses Friday\n\nhttps://a.test/q',
    );
    expect(whatsAppMessage('Notes', null, 'https://a.test/n')).toBe('*Notes*\n\nhttps://a.test/n');
  });

  it('shortens a long note at a word and keeps the link', () => {
    const text = whatsAppMessage('Class', 'word '.repeat(400), 'https://a.test/c');
    expect(text.length).toBeLessThan(640);
    expect(text).toMatch(/word…\n\nhttps:\/\/a\.test\/c$/);
  });

  it('survives the trip through the link', () => {
    const message = whatsAppMessage('गणित & "graphs"', '50% done? #1', 'https://a.test/?tab=x');
    expect(new URL(whatsAppHref(message)).searchParams.get('text')).toBe(message);
  });
});
