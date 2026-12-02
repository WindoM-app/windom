import { describe, expect, it } from 'vitest';
import { destinationFor, resolveAsUrl } from '../search-engines';

describe('search engines', () => {
  it.each([
    ['example.com', 'https://example.com'],
    ['localhost:3000/x', 'http://localhost:3000/x'],
    ['http://a.io', 'http://a.io'],
    ['just words', ''],
    ['', ''],
  ])('resolveAsUrl(%s)', (input, out) => expect(resolveAsUrl(input)).toBe(out));

  it('opens addresses and searches for anything else, with the chosen engine', () => {
    expect(destinationFor('example.com/a b', 'google')).toBe('https://example.com/a%20b');
    expect(destinationFor(' cats & dogs ', 'duckduckgo')).toBe('https://duckduckgo.com/?q=cats%20%26%20dogs');
    expect(destinationFor('javascript:alert(1)', 'bing')).toBe('https://www.bing.com/search?q=javascript%3Aalert(1)');
  });
});
