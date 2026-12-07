import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../../types/settings';
import { ApiError } from '../../../lib/api';
import type { CommunitySummary } from '../../../lib/community-templates';

const update = vi.fn();
const updateMultiple = vi.fn();
let user: { id: string; emailVerified: boolean } | null = null;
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

const summary = (over: Partial<CommunitySummary> = {}): CommunitySummary => ({
  id: 'tpl-aaaaaa',
  name: 'Calm focus',
  description: 'Clock only',
  tags: ['focus'],
  v: 2,
  minApp: null,
  likes: 3,
  author: { name: 'Dana' },
  preview: [{ i: 'clock', x: 4, y: 4, w: 20, h: 8 }],
  createdAt: '',
  updatedAt: '',
  ...over,
});
const data = {
  v: 2,
  id: 'tpl-aaaaaa',
  name: 'Calm focus',
  items: [{ i: 'clock', x: 4, y: 4, w: 20, h: 8 }],
  pinned: [],
  off: ['finance'],
  settings: { weather: { show: false } },
};

function route(list: CommunitySummary[], next: string | null = null) {
  api.apiGetPublic.mockImplementation(async (path: string) => {
    if (path.includes('/data')) return data;
    if (path.startsWith('/templates?')) return { items: list, nextCursor: next };
    return list[0];
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  user = null;
  api.apiGet.mockResolvedValue({ items: [], nextCursor: null });
});
afterEach(cleanup);

describe('Templates window, community', () => {
  it('links to the community on windom.app in a new tab, also while the list is loading', () => {
    api.apiGetPublic.mockReturnValue(new Promise(() => undefined));
    community();
    const link = screen.getByRole('link', { name: 'Open the community on windom.app' });
    expect(link.getAttribute('href')).toBe('https://windom.app/community');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it("links a creator's name to their page when the API gives a handle", async () => {
    route([summary({ author: { name: 'Dana', handle: 'dana-k' } })]);
    community();
    const link = await screen.findByRole('link', { name: 'Dana' });
    expect(link.getAttribute('href')).toBe('https://windom.app/u/dana-k');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it.each([
    ['no handle field (an older server)', undefined],
    ['a null handle (private profile)', null],
    ['something that is not a handle', '../account'],
  ])('shows the name as plain text with %s', async (_, handle) => {
    route([summary({ author: { name: 'Dana', handle } })]);
    community();
    expect(await screen.findByText('Dana')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Dana' })).toBeNull();
  });

  it('lists templates signed out, with no token call, and asks for sign-in on like', async () => {
    route([summary()]);
    community();
    expect(await screen.findByText('Calm focus')).toBeTruthy();
    expect(api.apiGet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Like Calm focus/ }));
    expect(screen.getByText(/Sign in to like templates/)).toBeTruthy();
    expect(api.apiPut).not.toHaveBeenCalled();
  });

  it('shows loading, empty and error states, and retries', async () => {
    route([]);
    const { unmount } = community();
    expect(screen.getByText('Loading templates…')).toBeTruthy();
    expect(await screen.findByText(/Nothing shared yet/)).toBeTruthy();
    unmount();
    api.apiGetPublic.mockRejectedValue(new Error('Network error'));
    community();
    expect(await screen.findByText(/Could not load templates: Network error/)).toBeTruthy();
    route([summary()]);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Calm focus')).toBeTruthy();
  });

  it('loads more with the cursor', async () => {
    route([summary()], 'CUR');
    community();
    await screen.findByText('Calm focus');
    route([summary({ id: 'tpl-bbbbbb', name: 'Second' })], null);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Second')).toBeTruthy();
    expect(api.apiGetPublic).toHaveBeenLastCalledWith(expect.stringContaining('cursor=CUR'));
  });

  it('searches after a pause', async () => {
    route([summary()]);
    community();
    await screen.findByText('Calm focus');
    fireEvent.change(screen.getByLabelText('Search community templates'), { target: { value: 'dark' } });
    await waitFor(() => expect(api.apiGetPublic).toHaveBeenLastCalledWith(expect.stringContaining('q=dark')));
  });

  it('applies through the undo, noting what it turns off', async () => {
    route([summary()]);
    community();
    await screen.findByText('Calm focus');
    fireEvent.click(screen.getByRole('button', { name: 'Apply Calm focus' }));
    expect(await screen.findByText(/Applied Calm focus\. Turns off: .*Weather/)).toBeTruthy();
    expect(updateMultiple).toHaveBeenCalledWith(
      expect.objectContaining({ layout: expect.objectContaining({ template: 'tpl-aaaaaa' }) }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(updateMultiple).toHaveBeenCalledTimes(2);
  });

  it('disables a template from a newer WindoM', async () => {
    route([summary({ v: 99 })]);
    community();
    const apply = (await screen.findByRole('button', { name: 'Apply Calm focus' })) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(apply.textContent).toBe('Update WindoM');
  });

  it('saves to my templates with a visible status', async () => {
    route([summary()]);
    community();
    await screen.findByText('Calm focus');
    preview('Calm focus');
    fireEvent.click(screen.getByRole('button', { name: 'Save Calm focus to my templates' }));
    expect(await screen.findByText(/Saved Calm focus to your templates \(1 of 6\)/)).toBeTruthy();
    expect(update.mock.calls[0]![0]).toBe('templates');
  });

  it('opens a pasted link', async () => {
    route([]);
    community();
    await screen.findByText(/Nothing shared yet/);
    route([summary()]);
    fireEvent.change(screen.getByLabelText('Paste link or id'), {
      target: { value: 'https://windom.app/templates/tpl-aaaaaa' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('Calm focus')).toBeTruthy();
    expect(api.apiGetPublic).toHaveBeenCalledWith('/templates/tpl-aaaaaa');
  });

  it('likes when signed in', async () => {
    user = { id: 'u1', emailVerified: true };
    route([summary()]);
    api.apiPut.mockResolvedValue({ liked: true, likes: 4 });
    community();
    await screen.findByText('Calm focus');
    fireEvent.click(screen.getByRole('button', { name: /Like Calm focus/ }));
    expect(await screen.findByRole('button', { name: /Unlike Calm focus, 4 likes/ })).toBeTruthy();
  });

  it('a double-click on the heart sends one request, and the next click un-likes from the server answer', async () => {
    user = { id: 'u1', emailVerified: true };
    route([summary()]);
    let finish: (v: { liked: boolean; likes: number }) => void = () => undefined;
    api.apiPut.mockReturnValueOnce(new Promise((res) => (finish = res)));
    api.apiDelete.mockResolvedValue({ liked: false, likes: 3 });
    community();
    await screen.findByText('Calm focus');
    const heart = screen.getByRole('button', { name: /Like Calm focus/ });
    fireEvent.click(heart);
    fireEvent.click(heart);
    expect(api.apiPut).toHaveBeenCalledTimes(1);
    expect(api.apiDelete).not.toHaveBeenCalled();
    finish({ liked: true, likes: 4 });
    fireEvent.click(await screen.findByRole('button', { name: /Unlike Calm focus, 4 likes/ }));
    expect(await screen.findByRole('button', { name: /^Like Calm focus, 3 likes/ })).toBeTruthy();
    expect(api.apiDelete).toHaveBeenCalledTimes(1);
  });

  it('says credentials in a link are not allowed instead of calling it a bad link', async () => {
    route([summary()]);
    community();
    await screen.findByText('Calm focus');
    fireEvent.change(screen.getByLabelText('Paste link or id'), {
      target: { value: 'https://user:pass@windom.app/templates/abcdef12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText(/username or password/)).toBeTruthy();
    expect(screen.queryByText(/Paste a windom.app\/templates link/)).toBeNull();
  });

  it('publishes, and says so plainly when the email is not verified', async () => {
    user = { id: 'u1', emailVerified: true };
    route([summary()]);
    api.apiPost.mockRejectedValueOnce(new ApiError('Verify', 403, 'EMAIL_NOT_VERIFIED'));
    community();
    await screen.findByText('Calm focus');
    view(/^Publish$/);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mine' } });
    expect(screen.getByText(/does not contain API keys/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish layout' }));
    expect(await screen.findByText(/Verify your email address to publish/)).toBeTruthy();
    api.apiPost.mockResolvedValueOnce({ id: 'new' });
    fireEvent.click(screen.getByRole('button', { name: 'Publish layout' }));
    expect(await screen.findByText('Published Mine')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'https://windom.app/templates/new' });
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    const body = api.apiPost.mock.calls[1]![1] as { name: string; template: { v: number } };
    expect(body.name).toBe('Mine');
    expect(body.template.v).toBe(2);
  });

  it('asks for sign-in when signed out, and blocks an unverified account', async () => {
    route([summary()]);
    community();
    view(/^Publish$/);
    expect(screen.getByText(/Sign in to publish/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish layout' })).toBeNull();
    cleanup();
    user = { id: 'u1', emailVerified: false };
    community();
    view(/^Publish$/);
    expect((screen.getByRole('button', { name: 'Publish layout' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/Verify your email/);
  });

  it('shows what will be published before it is posted', () => {
    route([]);
    community();
    view(/^Publish$/);
    expect(screen.getByRole('img', { name: 'Preview of your layout' })).toBeTruthy();
    expect(screen.getByText('Shows')).toBeTruthy();
  });

  it('reports from the detail view, and Escape goes back to the grid without closing', async () => {
    user = { id: 'u1', emailVerified: true };
    route([summary()]);
    api.apiPost.mockResolvedValue({});
    community();
    await screen.findByText('Calm focus');
    preview('Calm focus');
    fireEvent.click(screen.getByRole('button', { name: 'Report Calm focus' }));
    fireEvent.click(screen.getByRole('button', { name: 'Spam' }));
    expect(await screen.findByText(/it has been reported/)).toBeTruthy();
    const back = screen.getByRole('button', { name: 'Back' });
    expect(fireEvent.keyDown(back, { key: 'Escape' })).toBe(false); // default prevented: the dialog stays
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Preview Calm focus' }));
  });

  it('searches a tag from its chip, and a second press clears it', async () => {
    route([summary()]);
    community();
    await screen.findByText('Calm focus');
    const chip = await within(screen.getByRole('group', { name: 'Tags' })).findByRole('button', { name: 'focus' });
    fireEvent.click(chip);
    await waitFor(() => expect(api.apiGetPublic).toHaveBeenLastCalledWith(expect.stringContaining('q=focus')));
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip);
    expect((screen.getByLabelText('Search community templates') as HTMLInputElement).value).toBe('');
  });

  it('lists and deletes my published templates', async () => {
    user = { id: 'u1', emailVerified: true };
    route([]);
    api.apiGet.mockImplementation(async (p: string) =>
      p.startsWith('/me/templates')
        ? { items: [{ ...summary(), status: 'visible' }], nextCursor: null }
        : { items: [], nextCursor: null },
    );
    api.apiDelete.mockResolvedValue({ success: true });
    community();
    view(/^Publish$/);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Calm focus' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).slice(-1)[0]!);
    expect(await screen.findByText('Deleted Calm focus')).toBeTruthy();
    expect(api.apiDelete).toHaveBeenCalledWith('/templates/tpl-aaaaaa');
  });
});
