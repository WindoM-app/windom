import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LAYOUT_EVENT } from '../../../lib/settings-events';
import { EditCoachMark } from '../EditCoachMark';
import { UnfitChip } from '../UnfitChip';

describe('UnfitChip', () => {
  it('renders nothing when everything fits', () => {
    const { container } = render(<UnfitChip ids={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('counts, lists on click, and opens the editor', () => {
    const edit = vi.fn();
    document.addEventListener(LAYOUT_EVENT.EDIT, edit);
    render(<UnfitChip ids={['todo', 'calendar']} />);
    fireEvent.click(screen.getByRole('button', { name: /2 widgets don't fit this window/ }));
    expect(screen.getByText('Tasks')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Arrange widgets' }));
    expect(edit).toHaveBeenCalled();
    document.removeEventListener(LAYOUT_EVENT.EDIT, edit);
  });
});

describe('EditCoachMark', () => {
  it('shows once and remembers the dismissal', async () => {
    const store: Record<string, unknown> = {};
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (k: string[]) => Object.fromEntries(k.filter((x) => x in store).map((x) => [x, store[x]])),
          set: async (o: Record<string, unknown>) => void Object.assign(store, o),
        },
      },
    });
    render(<EditCoachMark />);
    fireEvent.click(await screen.findByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(store.windom_edit_coach_dismissed).toBe(true));
    expect(screen.queryByRole('note')).toBeNull();
    vi.unstubAllGlobals();
  });
});
