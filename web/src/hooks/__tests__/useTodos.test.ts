import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TodoItem } from '../../types/calendar';

type Changes = Record<string, { newValue?: unknown; oldValue?: unknown }>;
const store = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  listeners: new Set<(c: Changes) => void>(),
  unsub: vi.fn(),
}));

vi.mock('../../lib/chrome-storage', () => ({
  syncStorage: {
    get: store.get,
    set: store.set,
    onChange: (cb: (c: Changes) => void) => {
      store.listeners.add(cb);
      return () => {
        store.unsub();
        store.listeners.delete(cb);
      };
    },
  },
}));

import { useTodos } from '../useTodos';

const a: TodoItem = { id: 'a', text: 'Buy milk', completed: false };
const b: TodoItem = { id: 'b', text: 'Walk dog', completed: true };

let stored: TodoItem[];

beforeEach(() => {
  stored = [a, b];
  store.listeners.clear();
  store.get.mockImplementation(async (key: string, fallback: unknown) => (key === 'todos' ? stored : fallback));
  store.set.mockImplementation(async (_key: string, value: TodoItem[]) => {
    stored = value;
    return true;
  });
});

async function mounted() {
  const hook = renderHook(() => useTodos());
  await waitFor(() => expect(hook.result.current.loaded).toBe(true));
  return hook;
}

describe('useTodos', () => {
  it('is not loaded and empty until the first read lands', async () => {
    const { result } = renderHook(() => useTodos());
    expect(result.current.loaded).toBe(false);
    expect(result.current.todos).toEqual([]);
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.todos).toEqual([a, b]);
    expect(store.get).toHaveBeenCalledWith('todos', []);
  });

  it('adds a trimmed, unchecked task with a unique id and saves the list', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    const { result } = await mounted();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.addTodo('  Call mum  ');
    });
    expect(ok).toBe(true);
    const added = result.current.todos[2]!;
    expect(added.text).toBe('Call mum');
    expect(added.completed).toBe(false);
    expect(added.id).toMatch(/^todo_1700000000000_[a-z0-9]{1,7}$/);
    expect(store.set).toHaveBeenCalledWith('todos', [a, b, added]);
    vi.restoreAllMocks();
  });

  it('refuses a blank task without writing', async () => {
    const { result } = await mounted();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.addTodo('   ');
    });
    expect(ok).toBe(false);
    expect(store.set).not.toHaveBeenCalled();
    expect(result.current.todos).toEqual([a, b]);
  });

  it('toggles only the task asked for', async () => {
    const { result } = await mounted();
    await act(async () => {
      await result.current.toggleTodo('a');
    });
    expect(result.current.todos).toEqual([{ ...a, completed: true }, b]);
    await act(async () => {
      await result.current.toggleTodo('b');
    });
    expect(result.current.todos).toEqual([
      { ...a, completed: true },
      { ...b, completed: false },
    ]);
    expect(stored).toEqual(result.current.todos);
  });

  it('removes only the task asked for', async () => {
    const { result } = await mounted();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.removeTodo('a');
    });
    expect(ok).toBe(true);
    expect(result.current.todos).toEqual([b]);
    expect(store.set).toHaveBeenCalledWith('todos', [b]);
  });

  it('shows what is really stored when a write fails', async () => {
    const { result } = await mounted();
    store.set.mockResolvedValue(false);
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.removeTodo('a');
    });
    expect(ok).toBe(false);
    expect(result.current.todos).toEqual([a, b]);
  });

  it('shows an empty list when a write fails and nothing is stored', async () => {
    const { result } = await mounted();
    store.set.mockResolvedValue(false);
    store.get.mockImplementation(async (_key: string, fallback: unknown) => fallback);
    await act(async () => {
      await result.current.addTodo('x');
    });
    expect(result.current.todos).toEqual([]);
  });

  it('does not re-read after a successful write', async () => {
    const { result } = await mounted();
    store.get.mockClear();
    await act(async () => {
      await result.current.removeTodo('b');
    });
    expect(store.get).not.toHaveBeenCalled();
  });

  it('follows another tab, and empties when the key is removed', async () => {
    const { result } = await mounted();
    act(() => {
      for (const l of store.listeners) l({ todos: { newValue: [b] } });
    });
    expect(result.current.todos).toEqual([b]);

    act(() => {
      for (const l of store.listeners) l({ other: { newValue: 1 } });
    });
    expect(result.current.todos).toEqual([b]);

    act(() => {
      for (const l of store.listeners) l({ todos: { oldValue: [b] } });
    });
    expect(result.current.todos).toEqual([]);
  });

  it('stops listening on unmount', async () => {
    const { unmount } = await mounted();
    expect(store.listeners.size).toBe(1);
    unmount();
    expect(store.unsub).toHaveBeenCalled();
    expect(store.listeners.size).toBe(0);
  });
});
