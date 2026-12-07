import {
  Calendar,
  Cloud,
  CloudSun,
  Disc3,
  GitPullRequest,
  History,
  ListChecks,
  Mail,
  Music,
  Pause,
  Search,
  SkipBack,
  SkipForward,
  Sun,
  TrendingUp,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { WidgetId } from '../../lib/dashboard-grid';
import type { PreviewModel } from './preview-model';

/** A list widget: its title and a few rows. */
function ListCard({ icon, title, rows, checks }: { icon: ReactNode; title: string; rows: string[]; checks?: boolean }) {
  return (
    <span className="tpl-card-widget">
      <span className="tpl-widget-title">
        {icon}
        {title}
      </span>
      {rows.map((row) => (
        <span key={row} className="tpl-widget-row">
          <span className={checks ? 'tpl-check' : 'tpl-dot'} />
          {row}
        </span>
      ))}
    </span>
  );
}

const LINKS = ['#ea4335', '#1db954', '#8ab4f8', '#f59e0b', '#a78bfa', '#e5e7eb'];

/** Each widget drawn as itself, with sample content: sized from its tile, so one drawing serves card and detail. */
function widget(id: WidgetId, model: PreviewModel): ReactNode {
  switch (id) {
    case 'clock': {
      const { style, weight, showDate, color, room, time = '10:24', ampm, date = 'Monday, December 7' } = model.clock;
      const ink = color || '#fff';
      return (
        <span className="tpl-clock" data-lines={1 + Number(showDate) + Number(model.greeting)}>
          <span
            className="tpl-clock-time"
            data-style={style}
            style={{
              fontWeight: weight,
              ['--clock-ink' as string]: ink,
              ['--clock-room' as string]: room ? `${room}cqw` : undefined,
            }}
          >
            {time}
            {ampm && <span className="tpl-clock-ampm">{ampm}</span>}
          </span>
          {showDate && <span className="tpl-clock-sub">{date}</span>}
          {model.greeting && <span className="tpl-clock-greeting">Good morning</span>}
        </span>
      );
    }
    case 'weather':
      return (
        <span className="tpl-row">
          <CloudSun />
          <b>21°</b>
          <span className="tpl-soft">Sunny</span>
        </span>
      );
    case 'links':
      return (
        <span className="tpl-row tpl-links">
          {LINKS.map((c) => (
            <span key={c} className="tpl-link" style={{ background: c }} />
          ))}
        </span>
      );
    case 'spotify':
      return (
        <span className="tpl-row tpl-controls">
          <Music className="tpl-spotify" />
          <SkipBack />
          <Pause />
          <SkipForward />
        </span>
      );
    case 'player':
      return <Disc3 className="tpl-disc" />;
    case 'search':
      return (
        <span className="tpl-row">
          <Search />
          <span className="tpl-soft">Search the web</span>
        </span>
      );
    case 'focus':
      return (
        <span className="tpl-stack">
          <span className="tpl-focus-q">What is your main focus today?</span>
          <span className="tpl-focus-line" />
        </span>
      );
    case 'quote':
      return (
        <span className="tpl-stack">
          <span className="tpl-quote">“Simplicity is the soul of efficiency.”</span>
          <span className="tpl-soft">Austin Freeman</span>
        </span>
      );
    case 'finance':
      return (
        <span className="tpl-card-widget">
          <span className="tpl-widget-title">
            <TrendingUp />
            Finance
          </span>
          <svg className="tpl-spark" viewBox="0 0 100 40" preserveAspectRatio="none">
            <path d="M0 32 L14 26 L26 29 L40 17 L54 21 L68 11 L82 15 L100 4" />
          </svg>
          <span className="tpl-widget-row">
            <b>AAPL</b>
            <span className="tpl-up">+1.4%</span>
          </span>
        </span>
      );
    case 'todo':
      return (
        <ListCard icon={<ListChecks />} title="Tasks" rows={['Review the draft', 'Call Noa', 'Water plants']} checks />
      );
    case 'calendar':
      return <ListCard icon={<Calendar />} title="Calendar" rows={['09:30 Stand-up', '13:00 Lunch', '16:00 Review']} />;
    case 'history':
      return <ListCard icon={<History />} title="Recent" rows={['windom.app', 'github.com', 'wikipedia.org']} />;
    case 'toptracks':
      return <ListCard icon={<Sun />} title="Top tracks" rows={['Midnight City', 'Intro', 'Nightcall']} />;
    case 'gmail':
      return <ListCard icon={<Mail />} title="Gmail" rows={['Your receipt', 'Weekly digest', 'Lunch on Tue?']} />;
    case 'github':
      return <ListCard icon={<GitPullRequest />} title="GitHub" rows={['Fix the grid', 'Add previews', 'Bump deps']} />;
    default:
      return <Cloud />;
  }
}

/**
 * A picture of a template: its widgets where they would sit, with their own
 * surfaces, over the wallpaper (set by the window). One image to a screen
 * reader; nothing in it can be reached or pressed.
 */
export function TemplatePreview({ model, label }: { model: PreviewModel; label: string }) {
  return (
    <span className="tpl-preview" role="img" aria-label={label} data-narrow={model.narrow || undefined}>
      <span className="tpl-stage" aria-hidden="true">
        {model.tiles.map((t) => (
          <span
            key={t.id}
            className={`tpl-tile tpl-w-${t.id}`}
            data-surface={t.surface}
            data-fx={t.fx}
            style={{ ...t.style, ...t.box }}
          >
            {widget(t.id, model)}
          </span>
        ))}
      </span>
    </span>
  );
}
