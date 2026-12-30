import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useSettings } from '../../contexts/SettingsContext';
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  TAGS_MAX,
  describeError,
  parseTags,
  publishTemplate,
  turnsOff,
} from '../../lib/community-templates';
import { captureTemplate } from '../../lib/templates';
import { MyPublished } from './MyPublished';
import { WidgetLists } from './parts';
import { templatePreview } from './preview-model';
import type { Status } from './status';
import { TemplatePreview } from './TemplatePreview';

interface Posted {
  name: string;
  url: string;
}

function Success({ posted, onAgain, onBrowse }: { posted: Posted; onAgain: () => void; onBrowse: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="tpl-success">
      <h3 ref={heading} tabIndex={-1} dir="auto">
        Published {posted.name}
      </h3>
      <p>It is in the community gallery now. Anyone with this link can open it:</p>
      <a href={posted.url} target="_blank" rel="noopener noreferrer" dir="ltr">
        {posted.url}
      </a>
      <div className="tpl-form-actions">
        <button
          type="button"
          className="tpl-btn tpl-btn-primary"
          onClick={() => void navigator.clipboard?.writeText(posted.url).then(() => setCopied(true))}
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <button type="button" className="tpl-btn" onClick={onBrowse}>
          See the community
        </button>
        <button type="button" className="tpl-btn" onClick={onAgain}>
          Publish another
        </button>
      </div>
    </div>
  );
}

interface Props {
  say: (s: Status) => void;
  onSignIn: () => void;
  onBrowse: () => void;
}

/** Name, describe and tag the current layout, see exactly what will be posted, and post it. */
export function PublishView({ say, onSignIn, onBrowse }: Props) {
  const { user } = useAuth();
  const { settings } = useSettings();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [pubId] = useState(() => `pub-${crypto.randomUUID().slice(0, 8)}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState<Posted | null>(null);
  const [mineKey, setMineKey] = useState(0);

  // What is posted is this one object: the preview draws it, the request sends it.
  const template = useMemo(() => captureTemplate(settings, name || 'Untitled', pubId), [settings, name, pubId]);
  const model = useMemo(() => templatePreview(template, settings), [template, settings]);
  const parsedTags = parseTags(tags);
  const verified = user?.emailVerified ?? false;
  const ready = verified && name.trim().length > 0 && !busy;

  async function submit(event: React.SubmitEvent) {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const { id } = await publishTemplate({
        name: name.trim(),
        description: description.trim(),
        tags: parsedTags,
        template,
      });
      setPosted({ name: name.trim(), url: `https://windom.app/templates/${encodeURIComponent(id)}` });
      setMineKey((k) => k + 1);
      setName('');
      setDescription('');
      setTags('');
    } catch (err) {
      setError(describeError(err, 'publish'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="library-window-results">
      <div className="tpl-publish">
        <section className="tpl-publish-preview" aria-label="What will be published">
          <TemplatePreview model={model} label="Preview of your layout" />
          <WidgetLists model={model} off={turnsOff(template)} />
          <p className="tpl-note">
            Only where your widgets sit, how they look and which show. It does not contain API keys, accounts, links,
            todos or any other personal data.
          </p>
        </section>

        {posted ? (
          <Success posted={posted} onAgain={() => setPosted(null)} onBrowse={onBrowse} />
        ) : !user ? (
          <div className="tpl-signin">
            <p>Sign in to publish your layout for anyone to use. Browsing needs no account.</p>
            <button type="button" className="tpl-btn tpl-btn-primary" onClick={onSignIn}>
              Sign in
            </button>
          </div>
        ) : (
          <form className="tpl-form" onSubmit={(e) => void submit(e)}>
            {!verified && (
              <p className="tpl-alert" role="alert">
                Verify your email address to publish. Open the account settings to resend the link.
              </p>
            )}
            <label className="tpl-field">
              <span>Name</span>
              <input
                className="settings-input"
                value={name}
                maxLength={NAME_MAX}
                onChange={(e) => setName(e.target.value)}
                dir="auto"
                required
              />
            </label>
            <label className="tpl-field">
              <span>
                Description{' '}
                <span className="tpl-count" aria-hidden="true">
                  {description.length} / {DESCRIPTION_MAX}
                </span>
              </span>
              <textarea
                className="settings-input"
                value={description}
                maxLength={DESCRIPTION_MAX}
                rows={3}
                onChange={(e) => setDescription(e.target.value)}
                dir="auto"
              />
            </label>
            <label className="tpl-field">
              <span>Tags</span>
              <input
                className="settings-input"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="minimal, focus"
                dir="ltr"
              />
              <span className="tpl-note">
                Up to {TAGS_MAX}, lowercase words.
                {parsedTags.length > 0 && ` Will be posted as: ${parsedTags.join(', ')}.`}
              </span>
            </label>
            <p className="tpl-note">This posts publicly, with your display name.</p>
            {error && (
              <p className="tpl-alert" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="tpl-btn tpl-btn-primary tpl-submit" disabled={!ready}>
              {busy ? 'Publishing…' : 'Publish layout'}
            </button>
          </form>
        )}
      </div>
      {user && <MyPublished key={mineKey} onStatus={say} />}
    </div>
  );
}
