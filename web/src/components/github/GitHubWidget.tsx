import { useGitHub } from '../../hooks/useGitHub';
import { useSettings } from '../../contexts/SettingsContext';
import { GitHubIcon } from '../ui/app-icons';

function BellIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function PRIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="18" cy="18" r="3" />
      <circle cx="6" cy="6" r="3" />
      <path d="M13 6h3a2 2 0 0 1 2 2v7" />
      <line x1="6" y1="9" x2="6" y2="21" />
    </svg>
  );
}

function IssueIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

export function GitHubWidget() {
  const { settings } = useSettings();
  const { summary, loading, error } = useGitHub();

  if (!settings.integrations.github.connected || !settings.integrations.github.show) return null;

  const rows = summary
    ? [
        {
          icon: <BellIcon />,
          label: 'Notifications',
          count: summary.notificationCount,
          href: 'https://github.com/notifications',
        },
        {
          icon: <PRIcon />,
          label: 'Review Requests',
          count: summary.reviewRequested,
          href: 'https://github.com/pulls/review-requested',
        },
        {
          icon: <IssueIcon />,
          label: 'Assigned Issues',
          count: summary.assignedIssues,
          href: 'https://github.com/issues/assigned',
        },
      ]
    : [];

  return (
    <div className="github-widget">
      <div className="github-widget-header">
        <GitHubIcon size={16} />
        <span className="github-widget-title">GitHub</span>
        {summary && summary.notificationCount > 0 && (
          <span className="github-badge">{summary.notificationCount > 99 ? '99+' : summary.notificationCount}</span>
        )}
      </div>

      {loading && !summary && <div className="github-widget-empty">Loading…</div>}

      {error && <div className="github-widget-error">{error}</div>}

      {summary && (
        <div className="github-stat-list">
          {rows.map((row) => (
            <a key={row.label} href={row.href} target="_blank" rel="noreferrer" className="github-stat-row">
              <span className="github-stat-icon">{row.icon}</span>
              <span className="github-stat-label">{row.label}</span>
              <span className="github-stat-count">{row.count}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
