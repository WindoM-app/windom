import { Quote } from 'lucide-react';
import { useSettings } from '../../../contexts/SettingsContext';
import { SwitchRow } from '../SwitchRow';

/**
 * The same on/off as the Quote switch under Layout (both write `showQuotes`);
 * Layout is where widgets are turned on and off, this tab keeps it beside what
 * the quotes are.
 */
export function QuotesSettings() {
  const { settings, update } = useSettings();

  return (
    <div>
      <div className="settings-group">
        <div className="visibility-table">
          <SwitchRow
            label="Show daily quotes"
            Icon={Quote}
            checked={settings.widgets.showQuotes}
            onChange={(on) => update('widgets', { showQuotes: on })}
          />
        </div>
        <p className="settings-hint">
          Quotes come from a list bundled with WindoM. Nothing about them leaves your device. The same switch is under
          Layout, with the other widgets.
        </p>
      </div>
    </div>
  );
}
