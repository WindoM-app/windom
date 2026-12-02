import { Cloud, Quote, Link2, Target, User, Music, LineChart, Disc3 } from 'lucide-react';
import { useSettings } from '../../../contexts/SettingsContext';
import { useWidgetVisibility } from '../../../hooks/useWidgetVisibility';
import { WIDGETS, type WidgetId } from '../../../lib/dashboard-grid';
import { LAYOUT_EVENT } from '../../../lib/settings-events';
import { HIDDEN_NOTE } from '../../../lib/widget-visibility';
import { TemplatesGallery } from './TemplatesGallery';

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

/**
 * Everything about what the new tab shows and where: arranging, which widgets
 * are on, and templates. The switches are the same on/off as the grid's ×
 * and its Add a widget tray, so the two can never disagree.
 */
export function LayoutSettings() {
  const { settings, update } = useSettings();
  const { hidden, hide, show } = useWidgetVisibility();

  return (
    <div className="layout-settings">
      <button
        type="button"
        className="settings-save-btn template-arrange-btn"
        onClick={() => document.dispatchEvent(new CustomEvent(LAYOUT_EVENT.EDIT))}
      >
        Arrange widgets
      </button>
      <p className="settings-hint">Move, resize and centre the widgets on your new tab.</p>

      <h3 className="settings-section-heading">Widgets</h3>
      <div className="visibility-table">
        {LISTED.map(({ id, Icon }) => {
          const reason = hidden.get(id);
          // "Turned off" is what the switch already says; any other reason is worth a line.
          const note = reason && reason !== 'off' ? HIDDEN_NOTE[reason] : null;
          return (
            <Row
              key={id}
              label={WIDGETS[id].label}
              Icon={Icon}
              note={note}
              checked={reason === undefined}
              onChange={(on) => {
                if (!on) hide(id);
                else if (reason) show(id, reason);
              }}
            />
          );
        })}
        <Row
          label="Greeting"
          Icon={User}
          note={null}
          checked={settings.general.showGreeting}
          onChange={(on) => void update('general', { showGreeting: on })}
        />
      </div>

      <TemplatesGallery />
    </div>
  );
}

interface RowProps {
  label: string;
  Icon: React.ElementType;
  note: string | null;
  checked: boolean;
  onChange: (on: boolean) => void;
}

function Row({ label, Icon, note, checked, onChange }: RowProps) {
  return (
    <label className="visibility-row">
      <span className="visibility-row-icon">
        <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
      </span>
      <span className="visibility-row-label">
        {label}
        {note && <span className="visibility-row-note">{note}</span>}
      </span>
      <span className="toggle-switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="toggle-track">
          <span className="toggle-knob" />
        </span>
      </span>
    </label>
  );
}
