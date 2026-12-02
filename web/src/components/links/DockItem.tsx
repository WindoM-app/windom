import { Ellipsis, Link as LinkIcon } from 'lucide-react';
import { getFaviconUrl, isValidUrl } from '../../utils/url';
import type { QuickLink } from '../../types/settings';

/** The icon alone: favicon, or a link glyph when there is none. Also drawn under the pointer while dragging. */
export function DockIcon({ link }: { link: QuickLink }) {
  const faviconUrl = getFaviconUrl(link.url);
  return (
    <span className="dock-item-icon">
      {faviconUrl ? (
        <img
          src={faviconUrl}
          alt={link.name}
          className="dock-item-favicon"
          draggable={false}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
            e.currentTarget.nextElementSibling?.classList.remove('dock-fallback-hidden');
          }}
        />
      ) : null}
      <span className={`dock-fallback ${faviconUrl ? 'dock-fallback-hidden' : ''}`}>
        <LinkIcon size={22} />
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
}

export function DockItem({ link, onMenu, menuOpen, position }: Props) {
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
        <DockIcon link={link} />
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
