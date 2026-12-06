import { describe, expect, it } from 'vitest';
import { MAX_LINKS, moveItem, normaliseLinks, parseImport, resolveLink, sameAddress } from '../quick-links';
import { checkLinkUrl } from '../../utils/url';
import { parseTemplateRef, parseTags } from '../community-templates';

describe('checkLinkUrl table', () => {
  const ok: [string, string][] = [
    ['localhost:3000', 'http://localhost:3000'],
    ['192.168.1.10:8080/admin', 'http://192.168.1.10:8080/admin'],
    ['  example.com  ', 'https://example.com'],
    ['HTTPS://EXAMPLE.COM/Path', 'HTTPS://EXAMPLE.COM/Path'],
    ['[::1]:3000', 'https://[::1]:3000'],
    ['http://[::1]:3000/x', 'http://[::1]:3000/x'],
    ['מדוע.קום', 'https://מדוע.קום'],
    ['münchen.de', 'https://münchen.de'],
  ];
  it.each(ok)('accepts %s', (typed, want) => {
    expect(checkLinkUrl(typed)).toEqual({ ok: true, url: want });
  });

  const bad = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>1</script>',
    'file:///etc/passwd',
    'chrome-extension://abcdefgh/page.html',
    'chrome://settings',
    'mailto:a@b.com',
    'vbscript:x',
    'java\tscript:alert(1)',
    'http://exa mple.com',
    'http://',
    'https://exa%20mple.com',
    'example.com:99999',
    '',
    '   ',
    'a'.repeat(600) + '.com',
  ];
  it.each(bad)('rejects %j', (typed) => {
    expect(checkLinkUrl(typed).ok).toBe(false);
  });
});

describe('sameAddress', () => {
  it('ignores case, www and a trailing slash, and keeps ports and paths apart', () => {
    expect(sameAddress('https://WWW.Example.com/', 'https://example.com')).toBe(true);
    expect(sameAddress('https://example.com/a/', 'https://example.com/a')).toBe(true);
    expect(sameAddress('https://example.com:8080', 'https://example.com')).toBe(false);
    expect(sameAddress('https://example.com/a', 'https://example.com/b')).toBe(false);
    expect(sameAddress('http://example.com', 'https://example.com')).toBe(false);
  });

  it('does not run a port into the host name: x.com:81 is not x.com81', () => {
    expect(sameAddress('http://x.com:81', 'http://x.com81')).toBe(false);
  });
});

describe('resolveLink', () => {
  it('names a link after its host when the name is empty, and keeps Hebrew names whole', () => {
    expect(resolveLink('  ', 'www.example.com')).toMatchObject({ ok: true, link: { name: 'example.com' } });
    expect(resolveLink('חדשות', 'ynet.co.il')).toMatchObject({ ok: true, link: { name: 'חדשות' } });
    expect(resolveLink('x'.repeat(61), 'a.com').ok).toBe(false);
  });
});

describe('normaliseLinks with hostile stored data', () => {
  it('gives duplicates and missing ids unique ids, drops junk, and caps the count', () => {
    const raw = [
      { id: 'a', name: 'A', url: 'https://a.com' },
      { id: 'a', name: 'A2', url: 'https://a2.com' },
      { name: 'No id', url: 'https://b.com' },
      { id: 'm1', name: 'Clash', url: 'https://c.com' },
      null,
      7,
      'str',
      { name: 5, url: 'x' },
      { name: 'x', url: null },
      JSON.parse('{"id":"__proto__","name":"P","url":"https://p.com"}'),
    ];
    const { links } = normaliseLinks(raw);
    const ids = links.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(links).toHaveLength(5);
    const many = Array.from({ length: 500 }, (_, n) => ({ name: `n${n}`, url: `https://x${n}.com` }));
    expect(normaliseLinks(many).links).toHaveLength(MAX_LINKS);
    for (const v of [null, undefined, 'x', 3, {}, { length: 3 }]) expect(normaliseLinks(v).links).toEqual([]);
  });
});

describe('parseImport with hostile files', () => {
  const doc = (links: unknown) => JSON.stringify({ v: 1, links });
  it('rejects wrong shapes without throwing', () => {
    for (const t of ['', 'null', '[]', '"x"', '{"v":2,"links":[]}', '{"v":1}', '{"v":1,"links":{}}', '{', '\u0000']) {
      expect(parseImport(t, []).ok, t).toBe(false);
    }
  });

  it('counts invalid rows, duplicates (also inside the file) and truncation', () => {
    const res = parseImport(
      doc([
        { name: 'A', url: 'a.com' },
        { name: 'A again', url: 'https://www.a.com/' },
        { name: 'bad', url: 'javascript:alert(1)' },
        null,
        5,
        { name: 7, url: 'b.com' },
        JSON.parse('{"__proto__":{"x":1},"name":"P","url":"p.com"}'),
      ]),
      [],
    );
    expect(res).toMatchObject({ ok: true, duplicates: 1, invalid: 3 });
    if (res.ok) {
      expect(res.add.map((l) => l.url)).toEqual(['https://a.com', 'https://b.com', 'https://p.com']);
      expect(({} as Record<string, unknown>).x).toBeUndefined();
      expect(new Set(res.add.map((l) => l.id)).size).toBe(3);
    }
  });

  it('survives a 10 MB file of rows and caps what it adds', () => {
    const rows = Array.from({ length: 150_000 }, (_, n) => ({ name: `n${n}`, url: `https://h${n}.example.com/path` }));
    const text = doc(rows);
    expect(text.length).toBeGreaterThan(5_000_000);
    const res = parseImport(text, []);
    expect(res.ok && res.add.length).toBe(MAX_LINKS);
    expect(res.ok && res.truncated).toBe(150_000 - MAX_LINKS);
  });
});

describe('moveItem under rapid reordering', () => {
  it('never loses or duplicates an item, whatever the indexes', () => {
    let list = ['a', 'b', 'c', 'd', 'e'];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let n = 0; n < 500; n++) list = moveItem(list, (next() % 9) - 2, (next() % 9) - 2);
    expect([...list].sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(moveItem([], 0, 3)).toEqual([]);
  });
});

describe('parseTemplateRef table', () => {
  const id = 'b6f1c2d4-0000-4000-8000-123456789abc';
  it.each([
    [id, id],
    [`  ${id}  `, id],
    [id.toUpperCase(), id.toUpperCase()],
    [`https://windom.app/templates/${id}`, id],
    [`https://windom.app/templates/${id}/`, id],
    [`https://windom.app/templates/${id}?x=1#h`, id],
    [`HTTPS://WWW.WINDOM.APP/templates/${id}#frag`, id],
    [`http://windom.app/templates/${id}`, id],
  ])('reads %s', (input, want) => expect(parseTemplateRef(input)).toBe(want));

  it.each([
    '',
    '   ',
    'abc',
    'javascript:alert(1)',
    `javascript://windom.app/templates/${id}`,
    `https://evil.com/templates/${id}`,
    `https://windom.app.evil.com/templates/${id}`,
    `https://windom.app/templates/${id}/extra`,
    'https://windom.app/templates/%E0%A4%A',
    'https://windom.app/templates/%2F%2E%2E',
    `${id} ${id}`,
    'x'.repeat(65),
    'id with space',
    '<script>',
  ])('refuses %j without throwing', (input) => expect(parseTemplateRef(input)).toBeNull());
});

describe('parseTags', () => {
  it('slugs, de-duplicates and caps at five', () => {
    expect(parseTags('Dark, dark  MINIMAL a b-c  x_y --z-- 1 2 3 4 5 6')).toEqual(['dark', 'minimal', 'b-c', 'x-y']);
    expect(parseTags('😀 שלום')).toEqual([]);
    expect(parseTags('a'.repeat(30))).toEqual([]);
  });
});
