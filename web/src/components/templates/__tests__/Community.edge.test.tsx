import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../../types/settings';
import { ApiError } from '../../../lib/api';
import type { CommunitySummary } from '../../../lib/community-templates';

const update = vi.fn();
const updateMultiple = vi.fn();
const user: { id: string; emailVerified: boolean } | null = null;
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('../../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: defaultSettings, update, updateMultiple }),
  useSettingsSection: (s: keyof typeof defaultSettings) => defaultSettings[s],
}));

const api = vi.hoisted(() => ({
  apiGetPublic: vi.fn(),
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
}));
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<{ ApiError: typeof ApiError }>()), ...api }));

const { TemplatesDialog } = await import('../TemplatesDialog');

HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};

const community = () => render(<TemplatesDialog onClose={() => undefined} initialView="community" />);
const preview = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Preview ${name}` }));
const view = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

const summary = (id: string, name: string): CommunitySummary => ({
  id,
  name,
  description: '',
  tags: [],
  v: 2,
  minApp: null,
  likes: 0,
  author: { name: 'Dana' },
  preview: [{ i: 'clock', x: 4, y: 4, w: 20, h: 8 }],
  createdAt: '',
  updatedAt: '',
});
const dataFor = (id: string) => ({
  v: 2,
  id,
  name: id,
  items: [{ i: 'clock', x: 4, y: 4, w: 20, h: 8 }],
  pinned: [],
  settings: {},
});

beforeEach(() => {
  vi.clearAllMocks();
  api.apiGet.mockResolvedValue({ items: [], nextCursor: null });
});
afterEach(cleanup);

describe('Templates window, community edge cases', () => {
  it('saving two different cards in quick succession keeps both (no lost update)', async () => {
    const resolvers: Record<string, (v: unknown) => void> = {};
    api.apiGetPublic.mockImplementation((path: string) => {
      if (path.includes('/data')) {
        const id = /templates\/([^/]+)\/data/.exec(path)![1]!;
        return new Promise((res) => (resolvers[id] = res));
      }
      return Promise.resolve({ items: [summary('aaaaaa', 'First'), summary('bbbbbb', 'Second')], nextCursor: null });
    });
    community();
    await screen.findByText('First');
    preview('First');
    fireEvent.click(screen.getByRole('button', { name: 'Save First to my templates' }));
    view(/^Back$/);
    preview('Second');
    fireEvent.click(screen.getByRole('button', { name: 'Save Second to my templates' }));
    await act(async () => {
      resolvers['aaaaaa']?.(dataFor('aaaaaa'));
      resolvers['bbbbbb']?.(dataFor('bbbbbb'));
      await Promise.resolve();
    });
    await waitFor(() => expect(update).toHaveBeenCalled());
    // Whatever was saved last must still contain everything saved before it.
    const writes = update.mock.calls.map((c) => (c[1] as { saved: { name: string }[] }).saved.map((s) => s.name));
    const last = writes[writes.length - 1]!;
    for (const w of writes) for (const name of w) expect(last).toContain(name);
  });

  it('the pasted-link box takes odd urls and refuses hostile ones without throwing', async () => {
    api.apiGetPublic.mockImplementation(async (path: string) =>
      path.startsWith('/templates?') ? { items: [], nextCursor: null } : summary('abcdef12', 'Linked'),
    );
    community();
    await screen.findByText(/Nothing shared yet/);
    const box = screen.getByLabelText('Paste link or id');
    const open = screen.getByRole('button', { name: 'Open' });
    for (const bad of [
      'javascript:alert(1)',
      'https://windom.app/templates/%E0%A4%A',
      'https://evil.com/templates/abcdef12',
    ]) {
      fireEvent.change(box, { target: { value: bad } });
      expect(() => fireEvent.click(open)).not.toThrow();
      expect(await screen.findByText(/Paste a windom.app\/templates link/)).toBeTruthy();
    }
    fireEvent.change(box, { target: { value: '  https://windom.app/templates/abcdef12?x=1#h  ' } });
    fireEvent.click(open);
    expect(await screen.findByRole('heading', { name: 'Linked' })).toBeTruthy();
    expect(api.apiGetPublic).toHaveBeenCalledWith('/templates/abcdef12');
  });

  it('says why a pasted link failed: a rate limit is not "no template found"', async () => {
    api.apiGetPublic.mockImplementation(async (path: string) => {
      if (path.startsWith('/templates?')) return { items: [], nextCursor: null };
      throw new ApiError('Too many requests', 429);
    });
    community();
    await screen.findByText(/Nothing shared yet/);
    fireEvent.change(screen.getByLabelText('Paste link or id'), { target: { value: 'abcdef12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText(/Too many requests/)).toBeTruthy();
    expect(screen.queryByText(/No template found/)).toBeNull();
  });

  it('a template that moves between pages is listed once', async () => {
    api.apiGetPublic.mockResolvedValueOnce({ items: [summary('aaaaaa', 'First')], nextCursor: 'C' });
    community();
    await screen.findByText('First');
    api.apiGetPublic.mockResolvedValueOnce({
      items: [summary('aaaaaa', 'First'), summary('bbbbbb', 'Second')],
      nextCursor: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('Second');
    expect(screen.getAllByText('First')).toHaveLength(1);
  });

  it('a slow answer for an earlier search never replaces a newer one', async () => {
    const pending: Record<string, (v: unknown) => void> = {};
    api.apiGetPublic.mockImplementation((path: string) => {
      const q = new URLSearchParams(path.split('?')[1]).get('q') ?? '';
      return new Promise((res) => (pending[q] = res));
    });
    community();
    await waitFor(() => expect(pending['']).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Search community templates'), { target: { value: 'dark' } });
    await waitFor(() => expect(pending['dark']).toBeTruthy());
    await act(async () => {
      pending['dark']?.({ items: [summary('dddddd', 'Dark one')], nextCursor: null });
    });
    await act(async () => {
      pending['']?.({ items: [summary('aaaaaa', 'Everything')], nextCursor: null });
    });
    expect(screen.getByText('Dark one')).toBeTruthy();
    expect(screen.queryByText('Everything')).toBeNull();
  });
});
