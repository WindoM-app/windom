import { describe, expect, it } from 'vitest';
import { canonicalHandle, checkHandle, isReservedHandle } from '../handle.js';

describe('creator handle rules', () => {
  it('accepts plain lowercase slugs and lowercases the rest', () => {
    expect(checkHandle('ada-lovelace')).toEqual({ ok: true, handle: 'ada-lovelace' });
    expect(checkHandle('  Ada99 ')).toEqual({ ok: true, handle: 'ada99' });
    expect(checkHandle('a1b')).toEqual({ ok: true, handle: 'a1b' });
    expect(checkHandle('x'.repeat(24))).toMatchObject({ ok: true });
  });

  it.each(['', 'ab', 'x'.repeat(25), '-ada', 'ada-', 'ad--a', 'ada_b', 'ada b', 'ada.b', 'ada@b', 'ada/b', '../ada'])(
    'refuses the wrong shape %j',
    (raw) => {
      expect(checkHandle(raw)).toEqual({ ok: false, reason: 'invalid' });
    },
  );

  it('refuses reserved words, in any case and with hyphens inserted', () => {
    for (const raw of ['admin', 'ADMIN', 'windom', 'api', 'support', 'ad-min', 'wind-om', 'moderator', 'trending']) {
      expect(checkHandle(raw), raw).toEqual({ ok: false, reason: 'reserved' });
    }
  });

  it('refuses digit-for-letter spoofs of the guarded names', () => {
    for (const raw of ['adm1n', 'w1ndom', 'supp0rt', 'st4ff', '0fficial', 'sec-ur1ty', 'm0derat0r']) {
      expect(isReservedHandle(canonicalHandle(raw)), raw).toBe(true);
    }
    expect(isReservedHandle('adam')).toBe(false);
  });

  it('NFKC-folds full-width and compatibility forms, then applies the rules', () => {
    expect(canonicalHandle('ａｄａ')).toBe('ada');
    expect(checkHandle('ａｄａ９９')).toEqual({ ok: true, handle: 'ada99' });
    // Full-width "admin" is the reserved word once folded.
    expect(checkHandle('ａｄｍｉｎ')).toEqual({ ok: false, reason: 'reserved' });
    // A ligature and a superscript fold to plain ASCII too.
    expect(checkHandle('ﬁsh')).toEqual({ ok: true, handle: 'fish' });
  });

  it('refuses homoglyphs and other non-ASCII that survive NFKC', () => {
    // Cyrillic a, e, o, p, c; Greek omicron; Armenian o; Turkish dotless i; Kelvin sign folds to k (ASCII, so allowed).
    for (const raw of ['аdmin', 'wіndom', 'adaо', 'аpple', 'mιke', 'adaı', 'ada​', 'ada‮', '‮ada', 'עדה']) {
      expect(checkHandle(raw), JSON.stringify(raw)).toEqual({ ok: false, reason: 'invalid' });
    }
    expect(checkHandle('Ken')).toEqual({ ok: true, handle: 'ken' });
  });
});
