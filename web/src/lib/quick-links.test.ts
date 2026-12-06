import { describe, expect, it } from 'vitest';
import type { QuickLink } from '../types/settings';
import {
  MAX_LINKS,
  avatarOf,
  describePosition,
  exportLinks,
  linksFit,
  moveItem,
  normaliseLinks,
  parseImport,
  resolveLink,
  sameAddress,
} from './quick-links';

const L = (name: string, url: string, id?: string): QuickLink => ({ name, url, icon: '', ...(id ? { id } : {}) });

describe('normaliseLinks', () => {
  it('gives every link a unique stable id and keeps ids it has', () => {
    const out = normaliseLinks([L('A', 'https://a.com'), L('B', 'https://b.com', 'x1'), L('C', 'https://c.com', 'x1')]);
    expect(out.links.map((l) => l.id)).toEqual(['m0', 'x1', 'm2']);
    expect(new Set(out.links.map((l) => l.id)).size).toBe(3);
  });
  it('drops junk entries and enforces the one maximum on load', () => {
    const many = Array.from({ length: MAX_LINKS + 5 }, (_, i) => L(`n${i}`, `https://e${i}.com`));
    expect(normaliseLinks([...many, null, 'x', { name: 1 }]).links).toHaveLength(MAX_LINKS);
    expect(normaliseLinks('nope').links).toEqual([]);
  });
});

describe('linksFit', () => {
  const widgets = { showLinks: true, showFocus: true, showQuotes: true, quoteSource: 'local' as const, quickLinks: [] };
  it('accepts a normal list and refuses one past the 8 KB sync item', () => {
    expect(linksFit(widgets, [L('GitHub', 'https://github.com', 'a')])).toBe(true);
    const fat = Array.from({ length: MAX_LINKS }, (_, i) =>
      L('ש'.repeat(60), 'https://e.com/' + 'a'.repeat(480) + i, `i${i}`),
    );
    expect(linksFit(widgets, fat)).toBe(false);
  });
});

describe('resolveLink', () => {
  it('falls back to the hostname for an empty name and normalises the address', () => {
    expect(resolveLink('  ', 'www.example.com/x')).toEqual({
      ok: true,
      link: { name: 'example.com', url: 'https://www.example.com/x', icon: '' },
    });
  });
  it('refuses a name over 60 characters and a bad address', () => {
    expect(resolveLink('x'.repeat(61), 'a.com').ok).toBe(false);
    expect(resolveLink('x', 'not a url').ok).toBe(false);
  });
});

describe('sameAddress', () => {
  it('ignores case, www and a trailing slash', () => {
    expect(sameAddress('https://Example.com/', 'https://www.example.com')).toBe(true);
    expect(sameAddress('https://a.com/x', 'https://a.com/y')).toBe(false);
  });
});

describe('avatarOf', () => {
  it('uses the first letter and differs between sites', () => {
    const a = avatarOf(L('github', 'https://github.com'));
    const b = avatarOf(L('Gmail', 'https://gmail.com'));
    expect(a.letter).toBe('G');
    expect(a.hue).not.toBe(b.hue);
  });
  it('works for Hebrew and an empty name', () => {
    expect(avatarOf(L('שלום', 'https://a.co.il')).letter).toBe('ש');
    expect(avatarOf(L('', 'https://zed.com')).letter).toBe('Z');
  });
});

describe('export and import', () => {
  it('round-trips a small, versioned document', () => {
    const text = exportLinks([L('A', 'https://a.com', 'q'), L('B', 'https://b.com')]);
    expect(JSON.parse(text)).toEqual({
      v: 1,
      links: [
        { name: 'A', url: 'https://a.com' },
        { name: 'B', url: 'https://b.com' },
      ],
    });
    const r = parseImport(text, []);
    expect(r.ok && r.add.map((l) => l.url)).toEqual(['https://a.com', 'https://b.com']);
  });
  it('skips duplicates and invalid rows, and caps at the free space', () => {
    const doc = JSON.stringify({
      v: 1,
      links: [
        { name: 'dup', url: 'https://a.com/' },
        { name: 'bad', url: 'javascript:alert(1)' },
        { name: 'ok', url: 'b.com' },
        { name: 'ok2', url: 'c.com' },
      ],
    });
    const existing = Array.from({ length: MAX_LINKS - 1 }, (_, i) => L('n', `https://e${i}.com`));
    existing[0] = L('A', 'https://a.com');
    const r = parseImport(doc, existing);
    expect(r.ok && { add: r.add.length, dup: r.duplicates, bad: r.invalid, cut: r.truncated }).toEqual({
      add: 1,
      dup: 1,
      bad: 1,
      cut: 1,
    });
  });
  it('rejects text that is not our document', () => {
    expect(parseImport('nope', []).ok).toBe(false);
    expect(parseImport('{"v":2,"links":[]}', []).ok).toBe(false);
    expect(parseImport('{"v":1}', []).ok).toBe(false);
  });
});
describe('moveItem', () => {
  it('moves forwards and backwards', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });
  it('clamps the target and ignores a bad source', () => {
    expect(moveItem(['a', 'b', 'c'], 1, 99)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 1, -4)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
  it('returns a copy', () => {
    const items = ['a', 'b'];
    expect(moveItem(items, 0, 0)).not.toBe(items);
  });
});

it('describes a position one-based', () => {
  expect(describePosition('Mail', 0, 4)).toBe('Mail, position 1 of 4');
});
