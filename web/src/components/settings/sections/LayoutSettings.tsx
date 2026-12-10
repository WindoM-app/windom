import { useRef, useState } from 'react';
import { Cloud, Quote, Link2, Target, User, Music, LineChart, Disc3 } from 'lucide-react';
import { useSettings } from '../../../contexts/SettingsContext';
import { useWidgetVisibility } from '../../../hooks/useWidgetVisibility';
import { WIDGETS, defaultLayout, type WidgetId } from '../../../lib/dashboard-grid';
import { stampLayout } from '../../../lib/grid-engine/migrate';
import { LAYOUT_EVENT, SETTINGS_EVENT } from '../../../lib/settings-events';
import { HIDDEN_NOTE } from '../../../lib/widget-visibility';
import { SwitchRow } from '../SwitchRow';
import { useConfirm } from '../ConfirmDialog';

/** The widgets a switch can show or hide, in the order they sit on a default page. The clock always shows. */
const LISTED: { id: WidgetId; Icon: React.ElementType }[] = [
  { id: 'weather', Icon: Cloud },
  { id: 'links', Icon: Link2 },
  { id: 'spotify', Icon: Music },
  { id: 'focus', Icon: Target },
  { id: 'quote', Icon: Quote },
  { id: 'finance', Icon: LineChart },
  { id: 'player', Icon: Disc3 },
];

const ARRANGE_TIPS = [
  'Move: drag a widget, or select it and use the arrow keys. Shift and the arrow keys resize it.',
  'Size: drag a side or corner, or open the sizes popover to set how it looks at rest, on hover and when open.',
  'Position: drop a widget near the middle of the page and it snaps to the centre.',
  'Lock: a locked widget cannot be moved, resized or removed. Unlock it first.',
  'Group: select several widgets and group them so they move and lock together.',
  'Radius: round or square the corners of the selected widgets.',
];

type SectionKey = 'arrange' | 'widgets' | 'templates';

const NAV: { key: SectionKey; label: string }[] = [
  { key: 'arrange', label: 'Arrange' },
  { key: 'widgets', label: 'Widgets' },
  { key: 'templates', label: 'Templates' },
];

const smooth = () => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/**
 * Everything about what the new tab shows and where: arranging, which widgets
 * are on, and templates. The switches are the same on/off as the grid's x
 * and its Add a widget tray, so the two can never disagree.
 */
export function LayoutSettings() {
  const { settings, update } = useSettings();
  const { hidden, hide, show } = useWidgetVisibility();
  const { ask, dialog } = useConfirm();
  const arrangeRef = useRef<HTMLElement>(null);
  const widgetsRef = useRef<HTMLElement>(null);
  const templatesRef = useRef<HTMLElement>(null);
  const [jumped, setJumped] = useState<SectionKey>('arrange');

  const jump = (key: SectionKey) => {
    setJumped(key);
    const target = { arrange: arrangeRef, widgets: widgetsRef, templates: templatesRef }[key];
    target.current?.scrollIntoView({ behavior: smooth(), block: 'start' });
  };

  const resetLayout = async () => {
    const ok = await ask({
      title: 'Reset the layout?',
      confirmLabel: 'Reset layout',
      danger: true,
      body: (
        <p>
          Every widget goes back to its default place and size. Your settings, templates and which widgets are on stay
          as they are.
        </p>
      ),
    });
    if (ok)
      void update('layout', {
        ...stampLayout({ items: defaultLayout.items, small: [] }, defaultLayout),
        pinned: [],
        template: '',
      });
  };

  return (
    <div className="layout-settings">
      {dialog}
      <nav className="layout-subnav" aria-label="Jump to">
        {NAV.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            className="layout-subnav-btn"
            aria-current={jumped === key ? 'true' : undefined}
            onClick={() => jump(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      <section ref={arrangeRef} className="settings-group layout-section">
        <button
          type="button"
          className="settings-save-btn template-arrange-btn"
          onClick={() => document.dispatchEvent(new CustomEvent(LAYOUT_EVENT.EDIT))}
        >
          Arrange widgets
        </button>
        <p className="settings-hint">Move, resize and centre the widgets on your new tab.</p>
        <details className="arrange-help">
          <summary>What you can do in arrange mode</summary>
          <ul>
            {ARRANGE_TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </details>
        <button type="button" className="settings-btn settings-btn-danger-outline" onClick={() => void resetLayout()}>
          Reset layout…
        </button>
      </section>

      <section ref={widgetsRef} className="settings-group layout-section">
        <h3 className="settings-section-heading">Widgets</h3>
        <div className="visibility-table">
          {LISTED.map(({ id, Icon }) => {
            const reason = hidden.get(id);
            // "Turned off" is what the switch already says; any other reason is worth a line, and a way to fix it.
            const note = reason && reason !== 'off' ? HIDDEN_NOTE[reason] : null;
            return (
              <SwitchRow
                key={id}
                label={WIDGETS[id].label}
                Icon={Icon}
                note={note}
                onNote={reason && note ? () => show(id, reason) : undefined}
                checked={reason === undefined}
                onChange={(on) => {
                  if (!on) hide(id);
                  else if (reason) show(id, reason);
                }}
              />
            );
          })}
          <SwitchRow
            label="Greeting"
            Icon={User}
            checked={settings.general.showGreeting}
            onChange={(on) => void update('general', { showGreeting: on })}
          />
        </div>
      </section>

      <section ref={templatesRef} className="settings-group layout-section">
        <h3 className="settings-section-heading">Templates</h3>
        <button
          type="button"
          className="settings-save-btn template-arrange-btn"
          aria-haspopup="dialog"
          onClick={() => {
            // The window takes the whole page: settings steps aside first.
            document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.CLOSE));
            document.dispatchEvent(new CustomEvent(LAYOUT_EVENT.TEMPLATES));
          }}
        >
          Browse templates
        </button>
        <p className="settings-hint">
          Built-in layouts, your saved ones, the community&apos;s, and publishing your own.
        </p>
      </section>
    </div>
  );
}
