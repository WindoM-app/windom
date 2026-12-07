import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Heart, Search } from 'lucide-react';
import { ApiError } from '../../../lib/api';
import { useAuth } from '../../../contexts/AuthContext';
import { useSettings, useSettingsSection } from '../../../contexts/SettingsContext';
import { isNewerVersion, migrateTemplate } from '../../../lib/grid-engine/migrate';
import { MAX_SAVED_TEMPLATES, TEMPLATES, templatesFit, uniqueName } from '../../../lib/templates';
import {
  COMMUNITY_URL,
  REPORT_REASONS,
  creatorUrl,
  describeError,
  getCommunity,
  getCommunityData,
  hasLinkCredentials,
  likeCommunity,
  listMyLikes,
  parseTemplateRef,
  reportCommunity,
  turnsOff,
  unlikeCommunity,
  type CommunitySummary,
  type ReportReason,
  type Sort,
} from '../../../lib/community-templates';
import { useCommunityList } from '../../../hooks/useCommunityList';
import { Segmented } from '../../ui/Segmented';
import { LayoutPreview } from './LayoutPreview';
import { MyPublished } from './MyPublished';
import { PublishDialog } from './PublishDialog';
import { StatusRegion, useApplyTemplate, useStatus } from './template-status';

const SORTS = [
  { id: 'new', label: 'Newest' },
  { id: 'top', label: 'Top' },
] as const;

interface CardProps {
  t: CommunitySummary;
  liked: boolean;
  busy: boolean;
  liking: boolean;
  onApply: () => void;
  onSave: () => void;
  onLike: () => void;
  onReport: (reason: ReportReason) => void;
}

function CommunityCard({ t, liked, busy, liking, onApply, onSave, onLike, onReport }: CardProps) {
  const [reporting, setReporting] = useState(false);
  const newer = isNewerVersion(t.v);
  const creator = creatorUrl(t.author.handle);
  const author = <bdi>{t.author.name}</bdi>;
  return (
    <div className="template-card community-card">
      <LayoutPreview layout={t.preview} />
      <div className="template-info">
        <span className="template-name" dir="auto">
          {t.name}
        </span>
        <span className="community-meta">
          by{' '}
          {creator ? (
            <a href={creator} target="_blank" rel="noopener noreferrer">
              {author}
            </a>
          ) : (
            author
          )}
        </span>
        {t.description && (
          <span className="template-desc" dir="auto">
            {t.description}
          </span>
        )}
        {t.tags.length > 0 && (
          <ul className="community-tags" aria-label="Tags">
            {t.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        )}
        {newer && <span className="community-newer">Made by a newer WindoM. Update WindoM to use it.</span>}
      </div>
      <div className="template-actions community-actions">
        <button
          type="button"
          className="template-apply-btn"
          onClick={onApply}
          disabled={newer || busy}
          aria-label={`Apply ${t.name}`}
        >
          {newer ? 'Update WindoM' : 'Apply'}
        </button>
        <button
          type="button"
          className="template-delete-btn"
          onClick={onSave}
          disabled={newer || busy}
          aria-label={`Save ${t.name} to my templates`}
        >
          Save
        </button>
        <button
          type="button"
          className="template-delete-btn community-like"
          aria-pressed={liked}
          aria-label={`${liked ? 'Unlike' : 'Like'} ${t.name}, ${t.likes} likes`}
          disabled={liking}
          onClick={onLike}
        >
          <Heart size={14} aria-hidden="true" fill={liked ? 'currentColor' : 'none'} />
          <span className="community-likes">{t.likes}</span>
        </button>
        <button
          type="button"
          className="community-report-btn"
          aria-expanded={reporting}
          onClick={() => setReporting((r) => !r)}
          aria-label={`Report ${t.name}`}
        >
          Report
        </button>
      </div>
      {reporting && (
        <div className="community-report" role="group" aria-label={`Why report ${t.name}`}>
          {REPORT_REASONS.map((r) => (
            <button
              key={r.id}
              type="button"
              className="template-delete-btn"
              onClick={() => {
                setReporting(false);
                onReport(r.id);
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The community gallery: browse without an account; like, report and publish with one. */
export function CommunityTemplates() {
  const { user } = useAuth();
  const { settings, update } = useSettings();
  const saved = useSettingsSection('templates').saved ?? [];
  // The list as of now, not as of the click: a save waits on the network, and another may land first.
  const savedNow = useRef(saved);
  useEffect(() => {
    savedNow.current = saved;
  });
  const { status, say } = useStatus();
  const apply = useApplyTemplate(say);

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const list = useCommunityList(query, sort);
  const [likedIds, setLikedIds] = useState<ReadonlySet<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [likingId, setLikingId] = useState<string | null>(null);
  const likingRef = useRef<string | null>(null);
  const [link, setLink] = useState('');
  const [linked, setLinked] = useState<CommunitySummary | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [mineKey, setMineKey] = useState(0);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) {
      setLikedIds(new Set());
      return;
    }
    let live = true;
    listMyLikes()
      .then((page) => live && setLikedIds(new Set(page.items.map((t) => t.id))))
      .catch(() => undefined); // a heart that starts empty is a small fault; liking still works
    return () => {
      live = false;
    };
  }, [userId]);

  const signInHint = (what: string) => say({ text: `Sign in to ${what}. Open Settings, then Account.`, error: true });

  async function withData<T>(t: CommunitySummary, run: (data: ReturnType<typeof migrateTemplate>) => T) {
    setBusyId(t.id);
    try {
      const data = await getCommunityData(t.id);
      if (isNewerVersion(data.v)) {
        say({ text: 'This template was made by a newer WindoM. Update WindoM to use it.', error: true });
        return;
      }
      return run(migrateTemplate(data));
    } catch (err) {
      say({ text: `Could not load ${t.name}: ${err instanceof Error ? err.message : 'try again'}`, error: true });
    } finally {
      setBusyId(null);
    }
  }

  const applyCommunity = (t: CommunitySummary) =>
    withData(t, (m) => {
      const off = turnsOff(m);
      apply(
        { id: m.id, name: t.name, settings: m.settings, layout: m.items, pinned: m.pinned, off: m.off },
        off.length ? `. Turns off: ${off.join(', ')}` : '',
      );
    });

  const saveCommunity = (t: CommunitySummary) =>
    withData(t, (m) => {
      const saved = savedNow.current;
      if (saved.length >= MAX_SAVED_TEMPLATES) {
        say({
          text: `You have ${MAX_SAVED_TEMPLATES} saved templates, the most there is room for. Delete one first.`,
          error: true,
        });
        return;
      }
      const unique = uniqueName(t.name, [...saved.map((s) => s.name), ...TEMPLATES.map((b) => b.name)]);
      const next = [...saved, { ...m, id: `mine-${crypto.randomUUID().slice(0, 8)}`, name: unique }];
      if (!templatesFit(next)) {
        say({ text: 'This layout is too large to save with your other templates. Delete one first.', error: true });
        return;
      }
      const before = saved;
      void update('templates', { saved: next });
      say({
        text: `Saved ${unique} to your templates (${next.length} of ${MAX_SAVED_TEMPLATES})`,
        undo: () => void update('templates', { saved: before }),
      });
    });

  async function toggleLike(t: CommunitySummary) {
    if (!user) return signInHint('like templates');
    if (likingRef.current === t.id) return; // a second click while the first is in flight would repeat it, not reverse it
    likingRef.current = t.id;
    setLikingId(t.id);
    const was = likedIds.has(t.id);
    try {
      const res = await (was ? unlikeCommunity(t.id) : likeCommunity(t.id));
      setLikedIds((s) => {
        const next = new Set(s);
        if (res.liked) next.add(t.id);
        else next.delete(t.id);
        return next;
      });
      list.setLikes(t.id, res.likes);
      setLinked((l) => (l?.id === t.id ? { ...l, likes: res.likes } : l));
    } catch (err) {
      say({ text: describeError(err, 'like'), error: true });
    } finally {
      likingRef.current = null;
      setLikingId(null);
    }
  }

  async function report(t: CommunitySummary, reason: ReportReason) {
    if (!user) return signInHint('report templates');
    try {
      const res = await reportCommunity(t.id, reason);
      say({ text: res.alreadyReported ? 'You already reported this template.' : 'Thanks, it has been reported.' });
    } catch (err) {
      say({ text: describeError(err, 'report'), error: true });
    }
  }

  async function openLink(event: React.SubmitEvent) {
    event.preventDefault();
    const id = parseTemplateRef(link);
    if (!id && hasLinkCredentials(link)) {
      say({
        text: 'Links with a username or password are not allowed. Paste the plain windom.app/templates link.',
        error: true,
      });
      return;
    }
    if (!id) {
      say({ text: 'Paste a windom.app/templates link or a template id.', error: true });
      return;
    }
    try {
      setLinked(await getCommunity(id));
      setLink('');
    } catch (err) {
      setLinked(null);
      const gone = err instanceof ApiError && err.status === 404;
      say({
        text:
          gone || !(err instanceof Error) ? 'No template found for that link. It may have been removed.' : err.message,
        error: true,
      });
    }
  }

  const card = (t: CommunitySummary) => (
    <CommunityCard
      key={t.id}
      t={t}
      liked={likedIds.has(t.id)}
      busy={busyId !== null}
      liking={likingId === t.id}
      onApply={() => void applyCommunity(t)}
      onSave={() => void saveCommunity(t)}
      onLike={() => void toggleLike(t)}
      onReport={(reason) => void report(t, reason)}
    />
  );

  return (
    <div className="templates-gallery community">
      <StatusRegion status={status} say={say} />
      <section className="settings-group">
        <h3 className="settings-section-heading">Community</h3>
        <p className="settings-hint">
          Layouts shared by other people. Browsing needs no account.
          {!user && ' Sign in to like, report or share your own.'}
        </p>
        <a className="community-site-link" href={COMMUNITY_URL} target="_blank" rel="noopener noreferrer">
          Open the community on windom.app
          <ExternalLink size={14} aria-hidden="true" />
        </a>

        <div className="community-toolbar">
          <label className="community-search">
            <Search size={14} aria-hidden="true" />
            <input
              className="settings-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search templates"
              aria-label="Search community templates"
            />
          </label>
          <Segmented label="Sort by" hideLabel value={sort} options={SORTS} onChange={setSort} />
        </div>

        <form className="settings-row-with-btn template-save" onSubmit={(e) => void openLink(e)}>
          <input
            className="settings-input"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="Paste link or id"
            aria-label="Paste link or id"
            dir="ltr"
          />
          <button type="submit" className="settings-save-btn template-save-btn" disabled={!link.trim()}>
            Open
          </button>
        </form>

        {linked && <div className="templates-grid community-linked">{card(linked)}</div>}

        {list.loading ? (
          <p className="settings-hint community-state" role="status">
            Loading templates…
          </p>
        ) : list.error && list.items.length === 0 ? (
          <div className="community-state" role="alert">
            <p className="settings-hint">Could not load templates: {list.error}</p>
            <button type="button" className="settings-btn" onClick={list.retry}>
              Try again
            </button>
          </div>
        ) : list.items.length === 0 ? (
          <p className="settings-hint community-state">
            {list.searching ? 'No templates match that search.' : 'Nothing shared yet. Be the first to publish one.'}
          </p>
        ) : (
          <>
            <div className="templates-grid">{list.items.map(card)}</div>
            {list.error && <p className="settings-hint community-error">{list.error}</p>}
            {list.next && (
              <button
                type="button"
                className="settings-btn community-more"
                disabled={list.loadingMore}
                onClick={list.more}
              >
                {list.loadingMore ? 'Loading…' : 'Load more'}
              </button>
            )}
          </>
        )}
      </section>

      <section className="settings-group">
        <h3 className="settings-section-heading">Share your layout</h3>
        <p className="settings-hint">
          Publishes where your widgets sit, how they look and which show, for anyone to apply.
        </p>
        <button
          type="button"
          className="settings-save-btn template-arrange-btn"
          onClick={() => (user ? setPublishing(true) : signInHint('publish a template'))}
        >
          Publish current layout…
        </button>
        {user && <MyPublished key={mineKey} onStatus={say} />}
      </section>

      {publishing && (
        <PublishDialog
          settings={settings}
          verified={user?.emailVerified ?? false}
          onClose={() => setPublishing(false)}
          onPublished={(name) => {
            setPublishing(false);
            setMineKey((k) => k + 1);
            list.retry();
            say({ text: `Published ${name}` });
          }}
        />
      )}
    </div>
  );
}
