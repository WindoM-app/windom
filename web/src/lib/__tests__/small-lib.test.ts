import { beforeEach, describe, expect, it, vi } from 'vitest';

const runtime = vi.hoisted(() => ({
  contentScript: true,
  sendToBackground: vi.fn(),
  fetchSearchTerms: vi.fn(),
}));

vi.mock('../chrome-runtime', () => ({
  get isContentScript() {
    return runtime.contentScript;
  },
  sendToBackground: runtime.sendToBackground,
}));
vi.mock('../web-search', () => ({ fetchSearchTerms: runtime.fetchSearchTerms }));

import { searchTerms } from '../search-suggest';
import { getGmailAvailable, setGmailAvailable, subscribeServerFeatures } from '../server-features';

describe('searchTerms', () => {
  beforeEach(() => {
    runtime.sendToBackground.mockReset();
    runtime.fetchSearchTerms.mockReset();
  });

  it('fetches directly on the new tab', async () => {
    runtime.contentScript = false;
    runtime.fetchSearchTerms.mockResolvedValue(['cats', 'cat food']);
    await expect(searchTerms('cat')).resolves.toEqual(['cats', 'cat food']);
    expect(runtime.fetchSearchTerms).toHaveBeenCalledWith('cat');
    expect(runtime.sendToBackground).not.toHaveBeenCalled();
  });

  it('asks the worker from a web page', async () => {
    runtime.contentScript = true;
    runtime.sendToBackground.mockResolvedValue({ terms: ['dogs'] });
    await expect(searchTerms('dog')).resolves.toEqual(['dogs']);
    expect(runtime.sendToBackground).toHaveBeenCalledWith({ type: 'WINDOM_CMD_SUGGEST', query: 'dog' });
    expect(runtime.fetchSearchTerms).not.toHaveBeenCalled();
  });

  it('gives no terms when the worker cannot answer or answers without terms', async () => {
    runtime.contentScript = true;
    runtime.sendToBackground.mockResolvedValue(null);
    await expect(searchTerms('x')).resolves.toEqual([]);
    runtime.sendToBackground.mockResolvedValue({});
    await expect(searchTerms('x')).resolves.toEqual([]);
  });
});

describe('server features', () => {
  it('starts unavailable and notifies only on a real change', () => {
    expect(getGmailAvailable()).toBe(false);
    const listener = vi.fn();
    const unsubscribe = subscribeServerFeatures(listener);

    setGmailAvailable(false);
    expect(listener).not.toHaveBeenCalled();

    setGmailAvailable(true);
    expect(getGmailAvailable()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    setGmailAvailable(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    setGmailAvailable(false);
    expect(getGmailAvailable()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reports whether the unsubscribe removed anything', () => {
    const unsubscribe = subscribeServerFeatures(() => {});
    expect(unsubscribe()).toBe(true);
    expect(unsubscribe()).toBe(false);
  });
});
