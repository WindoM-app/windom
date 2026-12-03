import { useState, useCallback, useEffect, useRef } from 'react';
import { HelpCircle, X, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { SETTINGS_EVENT } from '../../lib/settings-events';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';

const GUIDE_URL = 'https://windom.app/guide.html';

// ── Types ────────────────────────────────────────────────────────────────────

interface GuideBlock {
  type: 'steps' | 'note' | 'tip';
  content: string | string[];
}

interface GuideSection {
  id: string;
  title: string;
  summary: string;
  blocks: GuideBlock[];
}

// ── Condensed fallback content (shown when offline or preferred) ──────────────

const SECTIONS: GuideSection[] = [
  {
    id: 'music',
    title: 'Play music',
    summary: 'Ready-made playlists - no account or setup.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Press the music note beside the Spotify logo at the top of the new tab.',
          'Choose a kind of music, then a playlist.',
          "Spotify's player appears in the bottom corner: press play. With Premium set up, it plays inside WindoM instead.",
        ],
      },
      {
        type: 'tip',
        content: 'Hearing only a preview? Sign in at open.spotify.com in this browser. Spotify decides what plays.',
      },
    ],
  },
  {
    id: 'spotify-player',
    title: 'Play Spotify inside WindoM',
    summary: 'Spotify Premium and your own free Spotify app. No WindoM account.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Open WindoM Settings → Apps → Spotify and press "Set up Premium playback".',
          'Open the Spotify dashboard and create an app with "Web API" and "Web Playback SDK".',
          "Copy the Redirect URI WindoM shows into your app's Redirect URIs, then save.",
          'Paste your app\'s Client ID, press "Connect and play" and approve once.',
          'Press play in the Spotify dock, or pick a playlist from the music note.',
        ],
      },
      {
        type: 'tip',
        content:
          'Music keeps playing after you close the tab. After a pause, press play again: WindoM returns to where you were. The speaker button moves music from another device into WindoM.',
      },
    ],
  },
  {
    id: 'spotify',
    title: 'Connect Spotify',
    summary: 'Needs a free Spotify Developer app (BYOA) - takes ~2 min.',
    blocks: [
      {
        type: 'note',
        content:
          "WindoM uses your own Spotify app so your account stays private. It's free and takes about 2 minutes to set up.",
      },
      {
        type: 'steps',
        content: [
          'Go to developer.spotify.com/dashboard and create a free app. Set API to "Web API".',
          'Open WindoM Settings → Apps → Spotify. Copy the Redirect URI shown there using the Copy button.',
          'Back in the Spotify Dashboard → your app → Settings → Redirect URIs → paste it → Add → Save.',
          'Copy the Client ID from your Spotify app dashboard.',
          'Paste it into WindoM Settings → Apps → Spotify and click "Save & Connect".',
          'Authorize in the Spotify popup. Done - now-playing appears in your dock.',
        ],
      },
      {
        type: 'tip',
        content:
          'Getting "Invalid Client"? The Redirect URI wasn\'t saved in your Spotify app, or the Client ID is wrong. Use the Copy button - don\'t type the URI by hand.',
      },
      {
        type: 'tip',
        content:
          'Nothing open to play on? Press play and WindoM opens the Spotify web player in a background tab. Sign in there if it asks.',
      },
      {
        type: 'tip',
        content:
          'Spotify ends access after six months. When the player says "Reconnect", press it and authorize again.',
      },
    ],
  },
  {
    id: 'calendar',
    title: 'Connect Google Calendar',
    summary: 'Shows upcoming events in the right sidebar. Needs a WindoM account.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Sign in or create a WindoM account (Settings → Account tab).',
          'Open Settings → Apps hub → Calendar.',
          'Click "Connect" and authorize in the Google popup - read-only access only.',
          'Your events appear in the right sidebar, grouped by day.',
        ],
      },
      {
        type: 'tip',
        content: 'Change the look-ahead window (7 / 14 / 30 days) in Settings → Apps hub → Calendar.',
      },
    ],
  },
  {
    id: 'gmail',
    title: 'Connect Gmail',
    summary: 'Shows unread count and recent messages in the sidebar. Needs a WindoM account.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Sign in or create a WindoM account (Settings → Account tab).',
          'Open Settings → Apps hub → Gmail.',
          'Click "Connect" and authorize in the Google popup - grants gmail.readonly and calendar.readonly together.',
          'Your unread count badge and up to 5 recent messages appear in the right sidebar.',
        ],
      },
      {
        type: 'note',
        content:
          'Gmail access requires the Gmail API to be enabled in your Google Cloud project. If you see an "API access denied" error, go to console.cloud.google.com → APIs & Services → Library → search "Gmail API" → Enable.',
      },
      {
        type: 'tip',
        content: 'Toggle the Gmail widget on or off in Settings → Apps hub → Gmail → "Show Gmail in sidebar".',
      },
    ],
  },
  {
    id: 'finance',
    title: 'Finance Dashboard',
    summary: 'Live stock and crypto prices on your dashboard - no API key needed.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Open Settings → Apps hub → Finance.',
          'Search and add stock tickers (e.g. AAPL, TSLA, SPY) using the search bar.',
          'Add crypto coins from the grid (Bitcoin, Ethereum, Solana, and more).',
          'Two scrollable cards appear on your dashboard - one for stocks, one for crypto.',
        ],
      },
      {
        type: 'tip',
        content: 'Use the show/hide toggle at the top of each card to collapse stocks or crypto independently.',
      },
    ],
  },
  {
    id: 'focus',
    title: 'Focus Timer',
    summary: 'Set an intention - the tab dims while you work.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Click the focus input in the center of your tab.',
          "Type what you're working on and press Enter.",
          'Click anywhere or press Escape to exit focus mode.',
        ],
      },
      {
        type: 'tip',
        content: 'Save common tasks as presets in Settings → Focus.',
      },
    ],
  },
  {
    id: 'background',
    title: 'Change Your Background',
    summary: 'Rotating Unsplash photos or upload your own image.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Open Settings → Background tab.',
          'Choose Unsplash for curated rotating photos, or Local to upload your own.',
          'For Unsplash: paste a Collection ID from the URL of any unsplash.com/collections page to curate the style.',
        ],
      },
    ],
  },
  {
    id: 'weather',
    title: 'Weather Widget',
    summary: 'Live temperature in the top bar. No API key, no account.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Open Settings → Weather tab.',
          'Choose °C or °F under Temperature Unit.',
          'Start typing a city under Location and pick it from the list - or press "Use my current location". The browser asks for permission only then; WindoM never asks on its own.',
        ],
      },
      {
        type: 'note',
        content:
          'Weather comes from Open-Meteo, which needs no API key and no account. Readings are cached for 30 minutes, and there is no Save button - a change applies as soon as you make it.',
      },
    ],
  },
  {
    id: 'account',
    title: 'Create a WindoM Account',
    summary: 'Optional - only needed for Spotify and Google Calendar.',
    blocks: [
      {
        type: 'steps',
        content: [
          'Open Settings → Account tab.',
          'Enter your email and a password (min 8 characters), then click "Create account".',
          'Verify your email via the link sent to your inbox.',
        ],
      },
    ],
  },
];

// ── Renderers ─────────────────────────────────────────────────────────────────

function renderBlock(block: GuideBlock, idx: number): React.ReactElement {
  if (block.type === 'steps' && Array.isArray(block.content)) {
    return (
      <ol className="guide-block-steps" key={idx}>
        {block.content.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    );
  }
  if (block.type === 'note') {
    return (
      <div className="guide-block-note" key={idx}>
        <span className="guide-block-label">Note</span>
        <p>{block.content as string}</p>
      </div>
    );
  }
  return (
    <div className="guide-block-tip" key={idx}>
      <span className="guide-block-label">Tip</span>
      <p>{block.content as string}</p>
    </div>
  );
}

function GuideSectionItem({
  section,
  defaultOpen = false,
}: {
  section: GuideSection;
  defaultOpen?: boolean;
}): React.ReactElement {
  const [open, setOpen] = useState(defaultOpen);
  return (
    // <details> keeps collapsed text in the page, so find-in-page can open it.
    <details
      className={`guide-section${open ? ' open' : ''}`}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="guide-section-header">
        <div className="guide-section-meta">
          <span className="guide-section-title">{section.title}</span>
          <span className="guide-section-summary">{section.summary}</span>
        </div>
        <span className="guide-section-chevron">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
      </summary>
      <div className="guide-section-body">{section.blocks.map((block, i) => renderBlock(block, i))}</div>
    </details>
  );
}

// ── Root component ────────────────────────────────────────────────────────────

/**
 * A non-modal dialog: the page stays usable beside it, so it is not
 * `aria-modal` and does not trap Tab. What it owes a keyboard user instead:
 * focus moves into it on open, Escape closes it, focus goes back to the `?`
 * button, and the button says whether the panel is open. A click outside
 * closes it too (light dismiss), without moving focus.
 */
function openFullGuide(): void {
  window.open(GUIDE_URL, '_blank', 'noopener,noreferrer');
}

export function GuidePanel(): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useLiquidGlass('panel', triggerRef);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const closeAndReturnFocus = useCallback(() => {
    setIsOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    panelRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeAndReturnFocus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isOpen, close, closeAndReturnFocus]);

  function openSettings(): void {
    document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.TOGGLE));
    close();
  }

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className="guide-btn glass-panel"
        onClick={isOpen ? closeAndReturnFocus : open}
        aria-label="Help & Guide"
        aria-expanded={isOpen}
        aria-controls="guide-panel"
      >
        <HelpCircle size={18} />
      </button>

      {isOpen && (
        <>
          <GlassSheet
            paneRef={panelRef}
            id="guide-panel"
            className="guide-panel glass-panel"
            role="dialog"
            aria-label="WindoM Guide"
            tabIndex={-1}
          >
            <div className="guide-panel-header">
              <div>
                <div className="guide-panel-title">Help &amp; Guide</div>
                <div className="guide-panel-subtitle">
                  Settings are in the{' '}
                  <button type="button" className="guide-inline-link" onClick={openSettings}>
                    gear icon
                  </button>
                  {', bottom-left.'}
                </div>
              </div>
              <button
                type="button"
                className="guide-panel-close"
                onClick={closeAndReturnFocus}
                aria-label="Close guide"
              >
                <X size={16} />
              </button>
            </div>

            {/* Primary CTA - full guide on website */}
            <button type="button" className="guide-full-link" onClick={openFullGuide}>
              <div className="guide-full-link-text">
                <span className="guide-full-link-title">Full guide with photos</span>
                <span className="guide-full-link-sub">windom.app/guide - opens in a new tab</span>
              </div>
              <ExternalLink size={15} className="guide-full-link-icon" />
            </button>

            {/* Fallback - condensed in-app reference */}
            <div className="guide-fallback-label">Quick reference</div>

            <div className="guide-panel-body">
              {SECTIONS.map((section, i) => (
                <GuideSectionItem key={section.id} section={section} defaultOpen={i === 0} />
              ))}
            </div>
          </GlassSheet>
        </>
      )}
    </>
  );
}

/** A div that is a pane of liquid glass from the moment it mounts (the guide opens and closes). */
function GlassSheet({
  paneRef,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { paneRef: React.RefObject<HTMLDivElement | null> }) {
  useLiquidGlass('panel', paneRef);
  return <div ref={paneRef} {...props} />;
}
