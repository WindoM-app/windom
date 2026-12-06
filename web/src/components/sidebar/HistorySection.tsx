import { useState } from 'react';
import { Clock } from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { useHistory, relativeTime } from '../../hooks/useHistory';
import { getFaviconUrl } from '../../utils/url';
import { avatarOf } from '../../lib/quick-links';

/** A letter on the site's colour; the site's own icon (from Google) only when Settings > Quick links allows it. */
function HistoryIcon({ url, title, siteIcons }: { url: string; title: string; siteIcons: boolean }) {
  const icon = getFaviconUrl(url, siteIcons);
  const [failed, setFailed] = useState('');
  if (icon && failed !== icon) {
    return <img src={icon} alt="" className="history-favicon" onError={() => setFailed(icon)} />;
  }
  const { letter, hue } = avatarOf({ name: title, url });
  return (
    <span className="history-avatar" style={{ '--avatar-h': hue } as React.CSSProperties} aria-hidden="true">
      {letter}
    </span>
  );
}

export function HistorySection() {
  const { settings } = useSettings();
  const { items, granted, request } = useHistory(settings.general.showHistory);

  if (!settings.general.showHistory || granted === null) return null;

  // The setting is on but Chrome has no `history` permission for this
  // install: it was revoked, or the setting synced from another device.
  // Offer the grant here rather than silently showing nothing.
  if (granted === false) {
    return (
      <div className="sidebar-section">
        <div className="sidebar-section-header">
          <Clock size={14} strokeWidth={1.8} />
          <span>Recent</span>
        </div>
        <div className="calendar-empty">
          <p style={{ margin: '0 0 10px' }}>Recent sites need access to your browsing history.</p>
          <button type="button" className="integration-connect-btn" onClick={() => void request()}>
            Allow access
          </button>
        </div>
      </div>
    );
  }

  if (items.length === 0) return null;

  return (
    <div className="sidebar-section">
      <div className="sidebar-section-header">
        <Clock size={14} strokeWidth={1.8} />
        <span>Recent</span>
      </div>
      <div className="history-list">
        {items.map((item) => (
          <a key={item.url} href={item.url} target="_blank" rel="noopener noreferrer" className="history-item">
            <HistoryIcon
              url={item.url}
              title={item.title || item.hostname}
              siteIcons={settings.widgets.siteIcons === true}
            />
            <span className="history-title">{item.title}</span>
            <span className="history-time">{relativeTime(item.lastVisitTime)}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
