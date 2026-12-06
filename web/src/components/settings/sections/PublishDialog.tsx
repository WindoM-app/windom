import { useId, useMemo, useRef, useState } from 'react';
import type { Settings } from '../../../types/settings';
import { captureTemplate, shownInTemplate } from '../../../lib/templates';
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  TAGS_MAX,
  describeError,
  parseTags,
  publishTemplate,
} from '../../../lib/community-templates';
import { useModalFocus } from '../../../hooks/useModalFocus';
import { LayoutPreview } from './LayoutPreview';

interface Props {
  settings: Settings;
  /** The account's email is verified; the server refuses a publish without it. */
  verified: boolean;
  onClose: () => void;
  onPublished: (name: string) => void;
}

/** Name, describe and tag the current layout, see exactly what will be posted, and post it. */
export function PublishDialog({ settings, verified, onClose, onPublished }: Props) {
  const root = useRef<HTMLDivElement>(null);
  useModalFocus(root, onClose);
  const titleId = useId();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [pubId] = useState(() => `pub-${crypto.randomUUID().slice(0, 8)}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // What is posted is this one object: the preview draws it, the request sends it.
  const template = useMemo(() => captureTemplate(settings, name || 'Untitled', pubId), [settings, name, pubId]);
  const shown = useMemo(() => shownInTemplate(template.settings, template.pinned), [template]);
  const parsedTags = parseTags(tags);
  const ready = verified && name.trim().length > 0 && !busy;

  async function submit(event: React.SubmitEvent) {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await publishTemplate({
        name: name.trim(),
        description: description.trim(),
        tags: parsedTags,
        template,
      });
      onPublished(name.trim());
    } catch (err) {
      setError(describeError(err, 'publish'));
      setBusy(false);
    }
  }

  return (
    <div className="settings-confirm-scrim">
      <div
        ref={root}
        className="settings-confirm publish-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <h3 id={titleId} className="settings-confirm-title">
          Publish your layout
        </h3>
        <form onSubmit={(e) => void submit(e)} className="publish-form">
          {!verified && (
            <p className="publish-warn" role="alert">
              Verify your email address to publish. Open the account settings to resend the link.
            </p>
          )}
          <LayoutPreview layout={template.items} shown={shown} />
          <label className="publish-field">
            <span className="settings-label">Name</span>
            <input
              className="settings-input"
              value={name}
              maxLength={NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              dir="auto"
              required
            />
          </label>
          <label className="publish-field">
            <span className="settings-label">
              Description{' '}
              <span className="template-count">
                {description.length} / {DESCRIPTION_MAX}
              </span>
            </span>
            <textarea
              className="settings-input publish-text"
              value={description}
              maxLength={DESCRIPTION_MAX}
              rows={2}
              onChange={(e) => setDescription(e.target.value)}
              dir="auto"
            />
          </label>
          <label className="publish-field">
            <span className="settings-label">Tags</span>
            <input
              className="settings-input"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="minimal, focus"
              dir="ltr"
            />
            <span className="settings-hint">
              Up to {TAGS_MAX}, lowercase words.
              {parsedTags.length > 0 && ` Will be posted as: ${parsedTags.join(', ')}.`}
            </span>
          </label>
          <p className="settings-hint publish-consent">
            This posts publicly, with your display name. It contains only where your widgets sit, how they look and
            which show. It does not contain API keys, accounts, links, todos or any other personal data.
          </p>
          {error && (
            <p className="publish-warn" role="alert">
              {error}
            </p>
          )}
          <div className="settings-confirm-actions">
            <button type="button" className="settings-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="settings-btn settings-btn-primary" disabled={!ready}>
              {busy ? 'Publishing…' : 'Publish'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
