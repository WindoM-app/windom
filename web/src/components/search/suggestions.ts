import { ExternalLink, Copy, Pin, Plus, RotateCcw, X, type LucideIcon } from 'lucide-react';
import { hasHistoryApi, hasHistoryPermission, searchHistory } from '../../lib/history-permission';
import { hasChromeApi } from '../../lib/chrome-runtime';
import { searchTerms } from '../../lib/search-suggest';
import {
  closeActiveTab,
  duplicateActiveTab,
  openNewTab,
  openUrlInNewTab,
  searchOpenTabs,
  togglePinActiveTab,
} from '../../lib/chrome-tabs';
import { ENGINE_LABELS, destinationFor, resolveAsUrl } from '../../lib/search-engines';
import type { Settings } from '../../types/settings';

type Engine = Settings['general']['searchEngine'];

// ── Types ─────────────────────────────────────────────────────────────────────

export type SuggestionKind = 'tab' | 'history' | 'search' | 'command';

export interface Suggestion {
  kind: SuggestionKind;
  text: string;
  subtext?: string;
  url?: string;
  tabId?: number;
  windowId?: number;
  favicon?: string;
  /** For command suggestions - called instead of navigation */
  action?: () => void | Promise<void>;
  /** Icon component to render in the suggestion row */
  Icon?: LucideIcon;
}

// ── Command definitions ────────────────────────────────────────────────────────

interface CommandDef {
  label: string;
  description: string;
  keywords: string[];
  Icon: LucideIcon;
  makeAction: (setOpen: (v: boolean) => void) => () => void | Promise<void>;
}

const COMMAND_DEFS: CommandDef[] = [
  {
    label: 'New Tab',
    description: 'Open a new browser tab',
    keywords: ['new', 'n', 'tab', 'newtab', 'open'],
    Icon: Plus,
    makeAction: (setOpen) => () => {
      openNewTab();
      setOpen(false);
    },
  },
  {
    label: 'Close Tab',
    description: 'Close the current tab',
    keywords: ['close', 'c', 'x', 'exit', 'quit'],
    Icon: X,
    makeAction: (setOpen) => async () => {
      await closeActiveTab();
      setOpen(false);
    },
  },
  {
    label: 'Reload Page',
    description: 'Reload the current page',
    keywords: ['reload', 'r', 'refresh'],
    Icon: RotateCcw,
    makeAction: (setOpen) => () => {
      window.location.reload();
      setOpen(false);
    },
  },
  {
    label: 'Duplicate Tab',
    description: 'Open a copy of the current tab',
    keywords: ['dup', 'duplicate', 'd', 'clone', 'copy'],
    Icon: Copy,
    makeAction: (setOpen) => async () => {
      await duplicateActiveTab();
      setOpen(false);
    },
  },
  {
    label: 'Pin / Unpin Tab',
    description: 'Toggle the pinned state of the current tab',
    keywords: ['pin', 'p', 'unpin'],
    Icon: Pin,
    makeAction: (setOpen) => async () => {
      await togglePinActiveTab();
      setOpen(false);
    },
  },
];

// ── Suggestion fetchers ────────────────────────────────────────────────────────

async function getTabSuggestions(q: string): Promise<Suggestion[]> {
  const tabs = await searchOpenTabs(q);
  return tabs.map(({ title, ...tab }) => ({ kind: 'tab' as const, text: title, subtext: tab.url, ...tab }));
}

async function getHistorySuggestions(q: string, tabUrls: Set<string>, enabled: boolean): Promise<Suggestion[]> {
  try {
    // `history` is an optional permission (#256): only the History app's
    // toggle grants it, and it can be revoked at any time. Check it per query
    // rather than trusting the synced setting or the presence of chrome.history.
    if (!enabled || !hasChromeApi || !(await hasHistoryPermission()) || !hasHistoryApi()) return [];
    const items = await searchHistory({ text: q, maxResults: 10 });
    return items
      .filter((item) => item.url && !tabUrls.has(item.url))
      .slice(0, 4)
      .map((item) => ({
        kind: 'history' as const,
        text: item.title || item.url || '',
        subtext: item.url,
        url: item.url,
      }));
  } catch {
    return [];
  }
}

async function getSearchSuggestions(q: string): Promise<Suggestion[]> {
  const terms = await searchTerms(q);
  return terms.map((term) => ({ kind: 'search' as const, text: term }));
}

// ── Command mode ('>' prefix) ──────────────────────────────────────────────────

/**
 * The commands matching `query` (the text after '>'). With text that matches
 * none, one entry that opens it - as an address or a search - in a new tab.
 */
export function commandSuggestions(query: string, engine: Engine, setOpen: (v: boolean) => void): Suggestion[] {
  const q = query.toLowerCase();
  const matched: Suggestion[] = COMMAND_DEFS.filter(
    (cmd) => !q || cmd.keywords.some((kw) => kw.startsWith(q)) || cmd.label.toLowerCase().includes(q),
  ).map((cmd) => ({
    kind: 'command' as const,
    text: cmd.label,
    subtext: cmd.description,
    Icon: cmd.Icon,
    action: cmd.makeAction(setOpen),
  }));
  if (query && matched.length === 0) {
    matched.push({
      kind: 'command',
      text: query,
      subtext: resolveAsUrl(query) ? 'Open URL in new tab' : `Search in new tab · ${ENGINE_LABELS[engine] ?? 'Google'}`,
      Icon: ExternalLink,
      action: () => {
        openUrlInNewTab(destinationFor(query, engine));
        setOpen(false);
      },
    });
  }
  return matched;
}

/** Open tabs first, then history not already open, then search terms. */
export async function fetchSuggestions(q: string, historyEnabled: boolean): Promise<Suggestion[]> {
  const tabs = await getTabSuggestions(q);
  const tabUrls = new Set(tabs.map((t) => t.url ?? '').filter(Boolean));
  const [history, searches] = await Promise.all([
    getHistorySuggestions(q, tabUrls, historyEnabled),
    getSearchSuggestions(q),
  ]);
  return [...tabs, ...history, ...searches];
}
