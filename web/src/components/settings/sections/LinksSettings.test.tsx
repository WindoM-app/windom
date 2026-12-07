import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuickLink } from '../../../types/settings';
import { MAX_LINKS, moveItem } from '../../../lib/quick-links';
import { LinksSettings } from './LinksSettings';

const store = vi.hoisted(() => ({
  links: [] as QuickLink[],
  siteIcons: false,
  update: undefined as never as ReturnType<typeof vi.fn>,
}));
vi.mock('../../../contexts/SettingsContext', () => ({
  useSettings: () => ({
    loaded: true,
    update: store.update,
    settings: { widgets: { showLinks: true, siteIcons: store.siteIcons } },
  }),
}));
vi.mock('../../../hooks/useLinks', () => ({
  useLinks: () => {
    const [links, setState] = useState<QuickLink[]>(store.links);
    const set = async (next: QuickLink[]) => {
      store.links = next;
      setState(next);
      return { ok: true as const };
    };
    return {
      links,
      addLink: (l: QuickLink) => set([...links, { ...l, id: `id${links.length}` }]),
      addLinks: (ls: QuickLink[]) => set([...links, ...ls]),
      removeLink: (i: number) => set(links.filter((_, j) => j !== i)),
      updateLink: (i: number, l: QuickLink) => set(links.map((x, j) => (j === i ? l : x))),
      moveLink: (a: number, b: number) => set(moveItem(links, a, b)),
      insertLink: (i: number, l: QuickLink) => set([...links.slice(0, i), l, ...links.slice(i)]),
    };
  },
}));

const L = (name: string, url: string, id: string): QuickLink => ({ name, url, icon: '', id });
beforeEach(() => {
  store.links = [L('GitHub', 'https://github.com', 'g'), L('Mail', 'https://mail.example.com', 'm')];
  store.siteIcons = false;
  store.update = vi.fn();
});

describe('LinksSettings', () => {
  it('explains itself with no links', () => {
    store.links = [];
    render(<LinksSettings />);
    expect(screen.getByText(/appear in the dock/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /add link/i })).toBeTruthy();
  });

  it('does not persist an invalid URL: shows an inline error tied by aria-describedby', async () => {
    render(<LinksSettings />);
    const url = screen.getByLabelText('Address for GitHub') as HTMLInputElement;
    fireEvent.change(url, { target: { value: 'not a url' } });
    fireEvent.blur(url);
    const err = await screen.findByRole('alert');
    expect(url.getAttribute('aria-invalid')).toBe('true');
    expect(url.getAttribute('aria-describedby')).toContain(err.id);
    expect(store.links[0]!.url).toBe('https://github.com');
  });

  it('normalises a bare host on Enter and saves it', async () => {
    render(<LinksSettings />);
    const url = screen.getByLabelText('Address for GitHub');
    fireEvent.change(url, { target: { value: 'localhost:3000' } });
    fireEvent.keyDown(url, { key: 'Enter' });
    await waitFor(() => expect(store.links[0]!.url).toBe('http://localhost:3000'));
  });

  it('an empty name falls back to the hostname', async () => {
    render(<LinksSettings />);
    const name = screen.getByLabelText('Name for GitHub');
    fireEvent.change(name, { target: { value: '' } });
    fireEvent.blur(name);
    await waitFor(() => expect(store.links[0]!.name).toBe('github.com'));
  });

  it('adds an empty draft row that is focused and saved only when valid', async () => {
    render(<LinksSettings />);
    fireEvent.click(screen.getByRole('button', { name: /add link/i }));
    const name = screen.getByLabelText('Name for new link');
    await waitFor(() => expect(document.activeElement).toBe(name));
    expect(store.links).toHaveLength(2);
    const url = screen.getByLabelText('Address for new link');
    fireEvent.change(url, { target: { value: 'nope nope' } });
    fireEvent.keyDown(url, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(store.links).toHaveLength(2);
    fireEvent.change(url, { target: { value: 'example.org' } });
    fireEvent.keyDown(url, { key: 'Enter' });
    await waitFor(() => expect(store.links).toHaveLength(3));
    expect(store.links[2]!.url).toBe('https://example.org');
  });

  it('moves a link down with a button', async () => {
    render(<LinksSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Move GitHub down' }));
    await waitFor(() => expect(store.links.map((l) => l.name)).toEqual(['Mail', 'GitHub']));
    expect((screen.getByRole('button', { name: 'Move Mail up' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('remove offers Undo and moves focus to the next row', async () => {
    render(<LinksSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove GitHub' }));
    await waitFor(() => expect(store.links).toHaveLength(1));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove Mail' })));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(store.links.map((l) => l.name)).toEqual(['GitHub', 'Mail']));
  });

  it('disables Add at the cap and says why', () => {
    store.links = Array.from({ length: MAX_LINKS }, (_, i) => L(`n${i}`, `https://e${i}.com`, `i${i}`));
    render(<LinksSettings />);
    expect((screen.getByRole('button', { name: /add link/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(`${MAX_LINKS} of ${MAX_LINKS} links used`)).toBeTruthy();
  });

  it('warns about a duplicate address without blocking', () => {
    store.links = [L('A', 'https://a.com', 'a'), L('B', 'https://www.a.com/', 'b')];
    render(<LinksSettings />);
    const row = screen.getByLabelText('Address for B').closest('[data-link-id]') as HTMLElement;
    expect(within(row).getByText(/same address as/i)).toBeTruthy();
  });

  it('site icons are off by default and the toggle names the cost', () => {
    render(<LinksSettings />);
    const box = screen.getByRole('checkbox', {
      name: /Get icons from Google \(sends hostnames to Google\)/,
    }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(document.querySelector('img')).toBeNull();
    fireEvent.click(box);
    expect(store.update).toHaveBeenCalledWith('widgets', { siteIcons: true });
  });

  it('text inputs isolate mixed-direction text', () => {
    render(<LinksSettings />);
    expect(screen.getByLabelText('Name for GitHub').getAttribute('dir')).toBe('auto');
  });
});
