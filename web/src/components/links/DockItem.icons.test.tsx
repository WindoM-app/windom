import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import manifest from '../../../manifest.json';
import { findLocalIcon } from '../../lib/site-icon';
import { DockItem } from './DockItem';

/** Chrome's `_favicon`: the pages it saved an icon for; anything else gets the default globe. */
let saved: Record<string, number[]> = {};
const fetchMock = vi.fn(async (address: string) => {
  const page = new URL(address).searchParams.get('pageUrl')!;
  return new Response(new Uint8Array(saved[page] ?? [0, 0, 0]));
});

beforeEach(() => {
  saved = {};
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => `chrome-extension://abc${path}` } });
});
afterEach(() => vi.unstubAllGlobals());

const link = (url: string) => ({ name: 'Site', url, icon: '' });

describe('quick link icons by default', () => {
  it('shows the icon the browser saved, without asking anyone else', async () => {
    saved['https://visited.example/'] = [1, 2, 3];
    const { container } = render(<DockItem link={link('https://visited.example')} />);
    await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
    const src = container.querySelector('img')!.getAttribute('src')!;
    expect(src.startsWith('chrome-extension://abc/_favicon/?')).toBe(true);
    for (const [address] of fetchMock.mock.calls) expect(address.startsWith('chrome-extension://abc/')).toBe(true);
  });

  it("keeps the letter instead of the browser's default globe", async () => {
    const { container } = render(<DockItem link={link('https://unvisited.example')} />);
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.link-avatar')?.textContent).toBe('S');
  });

  it('has the permission `_favicon` needs', () => {
    expect(manifest.permissions).toContain('favicon');
  });
});

describe('findLocalIcon', () => {
  it.each([
    ['https://front.example/deep/page', 'https://front.example/'],
    ['https://bare.example', 'https://www.bare.example/'],
    ['https://www.dubbed.example', 'https://dubbed.example/'],
  ])('finds the icon for %s under %s', async (url, visited) => {
    saved[visited] = [9];
    expect(await findLocalIcon(url)).toContain(encodeURIComponent(visited));
  });

  it('answers nothing for an unsafe address or when the store cannot be read', async () => {
    expect(await findLocalIcon('javascript:alert(1)')).toBe('');
    fetchMock.mockRejectedValueOnce(new Error('blocked'));
    expect(await findLocalIcon('https://broken.example')).toBe('');
  });
});
