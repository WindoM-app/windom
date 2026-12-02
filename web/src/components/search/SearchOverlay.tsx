import { useState, useEffect, useRef, useCallback, useMemo, useId } from 'react';
import { Search, Globe, Terminal } from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { OVERLAY_OPEN_FOCUS_DELAY_MS, OVERLAY_CLOSE_RESET_DELAY_MS } from '../../lib/timing-constants';
import { hasChromeApi } from '../../lib/chrome-runtime';
import { isValidUrl } from '../../utils/url';
import { focusTab, openUrlInNewTab } from '../../lib/chrome-tabs';
import { destinationFor, resolveAsUrl } from '../../lib/search-engines';
import { useSearchSuggestions } from '../../hooks/useSearchSuggestions';
import { commandSuggestions, type Suggestion } from './suggestions';
import { SuggestionIcon } from './SuggestionIcon';
import { EnginePicker } from './EnginePicker';

// ── Component ──────────────────────────────────────────────────────────────────

/** `defaultOpen` is for the web-page overlay, which is first mounted by the shortcut itself. */
export function SearchOverlay({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { settings, update } = useSettings();
  const historyEnabled = settings.general.showHistory;
  const [open, setOpen] = useState(defaultOpen);
  const [value, setValue] = useState('');
  const [activeIdx, setActiveIdx] = useState(-1);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [enginePickerOpen, setEnginePickerOpen] = useState(false);
  const enginePillRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const openerRef = useRef<HTMLElement | null>(null);

  // Command mode: any value that starts with '>'
  const isCommandMode = value.startsWith('>');
  const commandQuery = isCommandMode ? value.slice(1).trimStart() : '';

  const engine = settings.general.searchEngine;
  const commands = useMemo(
    () => (isCommandMode ? commandSuggestions(commandQuery, engine, setOpen) : []),
    [isCommandMode, commandQuery, engine],
  );
  const suggestions = useSearchSuggestions(isCommandMode || !value.trim() ? null : value, historyEnabled);
  // A new list (or none) starts with nothing highlighted.
  useEffect(() => setActiveIdx(-1), [suggestions]);

  // Global shortcut: Ctrl+Super+H (Ctrl+Meta+H)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.metaKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // Auto-focus when opened; delay state reset so exit animation plays fully
  useEffect(() => {
    if (open) {
      if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
        openerRef.current = document.activeElement;
      }
      setTimeout(() => inputRef.current?.focus(), OVERLAY_OPEN_FOCUS_DELAY_MS);
    } else {
      // The overlay goes inert when closed, which drops focus to <body>:
      // hand it back to whatever had it before the overlay opened.
      const active = document.activeElement;
      if (openerRef.current?.isConnected && (!active || active === document.body)) openerRef.current.focus();
      openerRef.current = null;
      const timer = setTimeout(() => {
        setValue(''); // which also empties the suggestions
        setActiveIdx(-1);
        setDropdownOpen(false);
        setEnginePickerOpen(false);
      }, OVERLAY_CLOSE_RESET_DELAY_MS);
      return () => clearTimeout(timer);
    }
  }, [open]);

  const go = useCallback(
    (overrideText?: string, suggestion?: Suggestion) => {
      // Command suggestions carry their own action
      if (suggestion?.action) {
        suggestion.action();
        return;
      }

      // Tab switch
      if (suggestion?.kind === 'tab' && suggestion.tabId !== null && suggestion.tabId !== undefined && hasChromeApi) {
        focusTab(suggestion.tabId, suggestion.windowId);
        setOpen(false);
        return;
      }

      // Command mode with no suggestion selected: open query in new tab
      if (isCommandMode) {
        if (!commandQuery) return;
        openUrlInNewTab(destinationFor(commandQuery, engine));
        setOpen(false);
        return;
      }

      // Normal navigation
      const input = (overrideText ?? value).trim();
      if (!input) return;
      const url = suggestion?.url ?? resolveAsUrl(input);
      // Only web addresses are navigated to; anything else is searched for.
      window.location.href = isValidUrl(url) ? new URL(url).href : destinationFor(input, engine);
      setOpen(false);
    },
    [value, isCommandMode, commandQuery, engine],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dropdownOpen) {
          setDropdownOpen(false);
          setActiveIdx(-1);
        } else setOpen(false);
        return;
      }

      const activeSuggestions = isCommandMode ? commands : suggestions;
      const hasDropdown = isCommandMode ? commands.length > 0 : dropdownOpen && suggestions.length > 0;

      if (!hasDropdown) {
        if (e.key === 'Enter') go();
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (i < activeSuggestions.length - 1 ? i + 1 : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (i > 0 ? i - 1 : -1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (activeIdx >= 0) go(activeSuggestions[activeIdx].text, activeSuggestions[activeIdx]);
        else go();
      }
    },
    [dropdownOpen, suggestions, commands, activeIdx, go, isCommandMode],
  );

  /**
   * Keys that reach the dialog from anywhere inside it. Tab wraps between the
   * dialog's own controls - it used to send every Tab back to the input, which
   * left the engine picker and the clear button unreachable by keyboard.
   * Escape from a control other than the input (the input handles its own)
   * closes the engine picker first, then the overlay.
   */
  const handleBoxKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape' && e.target !== inputRef.current) {
        e.preventDefault();
        if (enginePickerOpen) {
          setEnginePickerOpen(false);
          enginePillRef.current?.focus();
        } else setOpen(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const controls = Array.from(
        e.currentTarget.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled])'),
      );
      if (controls.length === 0) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      const active = document.activeElement ?? (e.target as Element);
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [enginePickerOpen],
  );

  const isUrl = !isCommandMode && !!resolveAsUrl(value);
  let InputIcon = isUrl ? Globe : Search;
  if (isCommandMode) InputIcon = Terminal;
  const visibleSuggestions = isCommandMode ? commands : suggestions;
  const showDropdown = isCommandMode ? commands.length > 0 : dropdownOpen && suggestions.length > 0;

  return (
    // dir="ltr" forces left-to-right layout regardless of the host page's direction
    <div
      className={`search-overlay-backdrop${open ? ' open' : ''}`}
      dir="ltr"
      inert={!open}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        className="search-overlay-box"
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onKeyDown={handleBoxKeyDown}
      >
        <div
          className={`search-overlay-input-row${showDropdown ? ' dropdown-open' : ''}${isCommandMode ? ' command-mode' : ''}`}
        >
          <span className="search-bar-icon" aria-hidden="true">
            <InputIcon size={18} strokeWidth={1.8} />
          </span>
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setDropdownOpen(true);
              setActiveIdx(-1);
            }}
            onFocus={() => {
              if (!isCommandMode && value.trim()) setDropdownOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={isCommandMode ? 'Type a command…' : 'Search or enter URL…'}
            aria-label={isCommandMode ? 'Command' : 'Search or enter URL'}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showDropdown}
            aria-controls={listboxId}
            aria-activedescendant={showDropdown && activeIdx >= 0 ? `${listboxId}-${activeIdx}` : undefined}
            className="search-bar-input"
            autoComplete="off"
            spellCheck={false}
          />
          <EnginePicker
            engine={engine}
            open={enginePickerOpen}
            pillRef={enginePillRef}
            onToggle={() => setEnginePickerOpen((p) => !p)}
            onChoose={(eng) => {
              update('general', { searchEngine: eng });
              setEnginePickerOpen(false);
              inputRef.current?.focus();
            }}
          />
          {value && !isCommandMode && (
            <button
              className="search-bar-submit"
              onClick={() => (activeIdx >= 0 ? go(suggestions[activeIdx].text, suggestions[activeIdx]) : go())}
              tabIndex={-1}
              type="button"
              aria-label="Go"
            >
              ↵
            </button>
          )}
        </div>

        {showDropdown && (
          <div
            id={listboxId}
            role="listbox"
            aria-label="Suggestions"
            className="search-dropdown search-overlay-dropdown"
          >
            {visibleSuggestions.map((s, i) => (
              <button
                key={`${s.kind}-${s.text}`}
                id={`${listboxId}-${i}`}
                role="option"
                aria-selected={i === activeIdx}
                tabIndex={-1}
                className={`search-suggestion${i === activeIdx ? ' active' : ''}${s.kind === 'command' ? ' command' : ''}`}
                onMouseEnter={() => setActiveIdx(i)}
                onMouseLeave={() => setActiveIdx(-1)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  go(s.text, s);
                }}
                type="button"
              >
                <span className="suggestion-icon">
                  <SuggestionIcon suggestion={s} />
                </span>
                <span className="suggestion-text">
                  <span className="suggestion-label">{s.text}</span>
                  {s.subtext && <span className="suggestion-sub">{s.subtext}</span>}
                </span>
                {s.kind === 'tab' && <span className="suggestion-tab-badge">Switch</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
