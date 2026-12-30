import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Heart, Search } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import { useSettings, useSettingsSection } from '../../contexts/SettingsContext';
import { isNewerVersion, migrateTemplate } from '../../lib/grid-engine/migrate';
import { MAX_SAVED_TEMPLATES, TEMPLATES, templatesFit, uniqueName } from '../../lib/templates';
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
} from '../../lib/community-templates';
import { useCommunityList } from '../../hooks/useCommunityList';
import { Segmented } from '../ui/Segmented';
import { DetailPane, TemplateCard, WidgetLists, useDetail } from './parts';
import { rectsPreview, templatePreview } from './preview-model';
import { useApplyTemplate, type Status } from './status';
import { useTemplateData, useWhenVisible } from './useTemplateData';

const SORTS = [
  { id: 'new', label: 'Newest' },
  { id: 'top', label: 'Top' },
] as const;

const MAX_CHIPS = 10;
const NEWER = 'Made by a newer WindoM. Update WindoM to use it.';

function Author({ t }: { t: CommunitySummary }) {
  const creator = creatorUrl(t.author.handle);
  const author = <bdi>{t.author.name}</bdi>;
  return (
    <>
      by{' '}
      {creator ? (
        <a href={creator} target="_blank" rel="noopener noreferrer">
          {author}
        </a>
      ) : (
        author
      )}
    </>
  );
}

function Report({ name, onReport }: { name: string; onReport: (reason: ReportReason) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tpl-report">
      <button
        type="button"
        className="tpl-link-btn"
        aria-expanded={open}
        aria-label={`Report ${name}`}
        onClick={() => setOpen((o) => !o)}
      >
        Report
      </button>
      {open && (
        <div className="tpl-report-reasons" role="group" aria-label={`Why report ${name}`}>
          {REPORT_REASONS.map((r) => (
            <button
              key={r.id}
              type="button"
              className="tpl-btn"
              onClick={() => {
                setOpen(false);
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

/** A card that fetches its template once it scrolls into view, to draw it as it really looks. */
function CommunityCard({
  onSeen,
  ...card
}: { onSeen: () => void } & Omit<React.ComponentProps<typeof TemplateCard>, 'ref'>) {
  const ref = useWhenVisible<HTMLLIElement>(onSeen);
  return <TemplateCard {...card} ref={ref} />;
}

/** The community gallery: browse without an account; like and report with one. */
export function CommunityView({ say }: { say: (s: Status) => void }) {
  const { user } = useAuth();
  const { settings, update } = useSettings();
  const saved = useSettingsSection('templates').saved ?? [];
  // The list as of now, not as of the click: a save waits on the network, and another may land first.
  const savedNow = useRef(saved);
  useEffect(() => {
    savedNow.current = saved;
  });
  const apply = useApplyTemplate(say);
  const detail = useDetail();
  const { data, load } = useTemplateData();

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const list = useCommunityList(query, sort);
  const [likedIds, setLikedIds] = useState<ReadonlySet<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [likingId, setLikingId] = useState<string | null>(null);
  const likingRef = useRef<string | null>(null);
  const [link, setLink] = useState('');
  const [linked, setLinked] = useState<CommunitySummary | null>(null);

  // Every tag seen so far, so the chips do not vanish while one of them filters the list.
  const [tags, setTags] = useState<string[]>([]);
  useEffect(() => {
    setTags((have) => {
      const next = [...new Set([...have, ...list.items.flatMap((t) => t.tags)])].slice(0, MAX_CHIPS);
      return next.length === have.length ? have : next;
    });
  }, [list.items]);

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

  const open = linked?.id === detail.openId ? linked : list.items.find((t) => t.id === detail.openId);
  const openId = open?.id;
  const openNewer = !!open && isNewerVersion(open.v);
  useEffect(() => {
    if (openId && !openNewer) load(openId);
  }, [openId, openNewer, load]);

  const model = useCallback(
    (t: CommunitySummary) => {
      const full = data[t.id];
      return full ? templatePreview(full, settings) : rectsPreview(t.preview, settings);
    },
    [data, settings],
  );

  const signInHint = (what: string) => say({ text: `Sign in to ${what}. Open Settings, then Account.`, error: true });

  async function withData<T>(t: CommunitySummary, run: (data: ReturnType<typeof migrateTemplate>) => T) {
    setBusyId(t.id);
    try {
      const full = await getCommunityData(t.id);
      if (isNewerVersion(full.v)) {
        say({ text: 'This template was made by a newer WindoM. Update WindoM to use it.', error: true });
        return;
      }
      return run(migrateTemplate(full));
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
    const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      const found = await getCommunity(id);
      setLinked(found);
      detail.open(found.id, from);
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

  const applyButton = (t: CommunitySummary) => (
    <button
      type="button"
      className="tpl-btn tpl-btn-primary"
      onClick={() => void applyCommunity(t)}
      disabled={isNewerVersion(t.v) || busyId !== null}
      aria-label={`Apply ${t.name}`}
    >
      {isNewerVersion(t.v) ? 'Update WindoM' : 'Apply'}
    </button>
  );

  const likeButton = (t: CommunitySummary) => {
    const liked = likedIds.has(t.id);
    return (
      <button
        type="button"
        className="tpl-btn tpl-like"
        aria-pressed={liked}
        aria-label={`${liked ? 'Unlike' : 'Like'} ${t.name}, ${t.likes} likes`}
        disabled={likingId === t.id}
        onClick={() => void toggleLike(t)}
      >
        <Heart size={14} aria-hidden="true" fill={liked ? 'currentColor' : 'none'} />
        <span>{t.likes}</span>
      </button>
    );
  };

  const openFull = open ? data[open.id] : undefined;

  return (
    <>
      <div className="library-window-results" hidden={!!open}>
        <div className="tpl-toolbar">
          <label className="tpl-search">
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
          <form className="tpl-paste" onSubmit={(e) => void openLink(e)}>
            <input
              className="settings-input"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Paste link or id"
              aria-label="Paste link or id"
              dir="ltr"
            />
            <button type="submit" className="tpl-btn" disabled={!link.trim()}>
              Open
            </button>
          </form>
        </div>
        {/* One row, always there, so the cards never jump when the tags arrive. */}
        <div className="tpl-chips" role="group" aria-label="Tags">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              className="tpl-chip"
              aria-pressed={query === tag}
              onClick={() => setQuery((q) => (q === tag ? '' : tag))}
            >
              {tag}
            </button>
          ))}
        </div>

        {list.loading ? (
          <p className="library-window-empty" role="status">
            Loading templates…
          </p>
        ) : list.error && list.items.length === 0 ? (
          <div className="library-window-empty" role="alert">
            <p>Could not load templates: {list.error}</p>
            <button type="button" className="tpl-btn" onClick={list.retry}>
              Try again
            </button>
          </div>
        ) : list.items.length === 0 ? (
          <p className="library-window-empty">
            {list.searching ? 'No templates match that search.' : 'Nothing shared yet. Be the first to publish one.'}
          </p>
        ) : (
          <>
            <ul className="tpl-grid" aria-label="Community templates">
              {list.items.map((t) => (
                <CommunityCard
                  key={t.id}
                  name={t.name}
                  model={model(t)}
                  sub={isNewerVersion(t.v) ? <span className="tpl-warn-text">{NEWER}</span> : <Author t={t} />}
                  onOpen={(from) => detail.open(t.id, from)}
                  onSeen={() => !isNewerVersion(t.v) && load(t.id)}
                >
                  {applyButton(t)}
                  {likeButton(t)}
                </CommunityCard>
              ))}
            </ul>
            {list.error && <p className="tpl-note">{list.error}</p>}
            {list.next && (
              <button type="button" className="library-window-more" disabled={list.loadingMore} onClick={list.more}>
                {list.loadingMore ? 'Loading…' : 'Load more'}
              </button>
            )}
          </>
        )}
        <a className="tpl-site-link" href={COMMUNITY_URL} target="_blank" rel="noopener noreferrer">
          Open the community on windom.app
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      </div>

      {open && (
        <DetailPane
          key={open.id}
          name={open.name}
          model={model(open)}
          onBack={detail.close}
          actions={
            <>
              {likeButton(open)}
              <button
                type="button"
                className="tpl-btn"
                onClick={() => void saveCommunity(open)}
                disabled={openNewer || busyId !== null}
                aria-label={`Save ${open.name} to my templates`}
              >
                Save to my templates
              </button>
              {applyButton(open)}
            </>
          }
        >
          <p className="tpl-meta">
            <Author t={open} />
          </p>
          {openNewer && <p className="tpl-warn-text">{NEWER}</p>}
          {open.description && (
            <p className="tpl-desc" dir="auto">
              {open.description}
            </p>
          )}
          {open.tags.length > 0 && (
            <ul className="tpl-tags">
              {open.tags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
          )}
          <WidgetLists model={model(open)} off={openFull ? turnsOff(openFull) : undefined} />
          <Report name={open.name} onReport={(reason) => void report(open, reason)} />
        </DetailPane>
      )}
    </>
  );
}
