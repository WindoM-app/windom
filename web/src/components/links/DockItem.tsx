import { useState } from 'react';
import { Ellipsis } from 'lucide-react';
import { getFaviconUrl, isValidUrl } from '../../utils/url';
import { avatarOf } from '../../lib/quick-links';
import type { QuickLink } from '../../types/settings';

/**
 * The icon alone. By default a letter on a colour taken from the site (nothing
 * leaves the device); with `siteIcons` the site's own icon, fetched from Google,
 * and the letter again if that fails. Also drawn under the pointer while dragging.
 */
export function DockIcon({ link, siteIcons = false }: { link: QuickLink; siteIcons?: boolean }) {
  const faviconUrl = getFaviconUrl(link.url, siteIcons);
  const [failed, setFailed] = useState('');
  if (faviconUrl && failed !== faviconUrl) {
    return (
      <span className="dock-item-icon">
        <img
          src={faviconUrl}
          alt=""
          className="dock-item-favicon"
          draggable={false}
          onError={() => setFailed(faviconUrl)}
        />
      </span>
    );
  }
  const { letter, hue } = avatarOf(link);
  return (
    <span className="dock-item-icon">
      <span className="link-avatar" style={{ '--avatar-h': hue } as React.CSSProperties} aria-hidden="true">
        {letter}
      </span>
    </span>
  );
}

interface Props {
  link: QuickLink;
  /** Opens the options menu; omitted where the dock is read-only. */
  onMenu?: (trigger: HTMLButtonElement, fromKeyboard: boolean) => void;
  menuOpen?: boolean;
  /** Position text for screen readers in edit mode, e.g. "position 2 of 8". */
  position?: string;
  /** Fetch the site's own icon (Settings, Quick links); off by default. */
  siteIcons?: boolean;
}

export function DockItem({ link, onMenu, menuOpen, position, siteIcons }: Props) {
  const safe = isValidUrl(link.url);

  return (
    <>
      <a
        href={safe ? link.url : undefined}
        aria-disabled={!safe || undefined}
        target="_self"
        className="dock-item"
        aria-label={position ? `${link.name}, ${position}` : link.name}
        title={safe ? link.name : `${link.name}: enter an HTTP or HTTPS URL in Settings`}
        draggable={false}
      >
        <DockIcon link={link} siteIcons={siteIcons} />
      </a>
      {onMenu && (
        <button
          type="button"
          className="dock-item-menu"
          aria-label={`Options for ${link.name}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen ?? false}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            // detail 0: activated with Enter or Space, so the menu takes focus.
            onMenu(e.currentTarget, e.detail === 0);
          }}
        >
          <Ellipsis size={12} aria-hidden="true" />
        </button>
      )}
    </>
  );
}
