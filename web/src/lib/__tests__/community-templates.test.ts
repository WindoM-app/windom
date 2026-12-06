import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import { describeError, hasLinkCredentials, parseTags, parseTemplateRef, turnsOff } from '../community-templates';

describe('hasLinkCredentials', () => {
  it('spots user:pass@host in a link, and nothing else', () => {
    expect(hasLinkCredentials('https://user:pass@windom.app/templates/abcdef12')).toBe(true);
    expect(hasLinkCredentials(' http://x@windom.app/templates/abcdef12')).toBe(true);
    expect(hasLinkCredentials('https://windom.app/templates/abcdef12')).toBe(false);
    expect(hasLinkCredentials('https://windom.app/templates/abcdef12?e=a@b')).toBe(false);
    expect(hasLinkCredentials('abcdef12')).toBe(false);
  });
});

describe('parseTemplateRef', () => {
  it('reads a windom.app link, with or without a trailing slash or query', () => {
    expect(parseTemplateRef('https://windom.app/templates/abc123XYZ')).toBe('abc123XYZ');
    expect(parseTemplateRef(' https://windom.app/templates/abc123XYZ/?ref=x ')).toBe('abc123XYZ');
  });
  it('takes a bare id', () => {
    expect(parseTemplateRef('3f2a9c1e-0000-4000-8000-123456789abc')).toBe('3f2a9c1e-0000-4000-8000-123456789abc');
  });
  it('refuses other hosts and junk', () => {
    expect(parseTemplateRef('https://evil.example/templates/abc123XYZ')).toBeNull();
    expect(parseTemplateRef('')).toBeNull();
    expect(parseTemplateRef('a b')).toBeNull();
    expect(parseTemplateRef('x')).toBeNull();
  });
});

describe('parseTags', () => {
  it('makes slugs, drops short and repeated ones, keeps five', () => {
    expect(parseTags('Dark Mode, focus, focus, a, b1 c2 d3 e4 f5')).toEqual(['dark', 'mode', 'focus', 'b1', 'c2']);
  });
});

describe('turnsOff', () => {
  it('names what it hides outright and what its switches turn off', () => {
    const list = turnsOff({ off: ['finance'], settings: { weather: { show: false } }, pinned: [] });
    expect(list).toContain('Weather');
    expect(list.length).toBeGreaterThanOrEqual(2);
  });
  it('is empty for a template that hides nothing', () => {
    expect(turnsOff({ settings: {} })).toEqual([]);
  });
});

describe('describeError', () => {
  it('explains an unverified email', () => {
    expect(describeError(new ApiError('x', 403, 'EMAIL_NOT_VERIFIED'), 'publish')).toMatch(/Verify your email/);
  });
  it('explains too large and bad requests', () => {
    expect(describeError(new ApiError('x', 413, 'TEMPLATE_TOO_LARGE'), 'publish')).toMatch(/too large/);
    expect(describeError(new ApiError('bad name', 400), 'publish')).toMatch(/bad name/);
  });
});
