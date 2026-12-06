import { useId } from 'react';
import { useSettings } from '../../../contexts/SettingsContext';
import { GlassSelect } from '../../ui/GlassSelect';
import { ColourField } from '../../ui/ColourField';
import { SwitchRow } from '../SwitchRow';

const WEIGHT_NAMES = { 100: 'Thin', 200: 'Light', 400: 'Regular', 600: 'Bold' } as const;

export function ClockSettings() {
  const selectLabelId = useId();
  const sizeId = useId();
  const { settings, update } = useSettings();

  const clockStyle = settings.clock.style;
  const clockWeight = settings.clock.weight;

  return (
    <div>
      {/* FORMAT */}
      <div className="settings-group">
        <span className="settings-section-heading settings-label">Time</span>

        <span className="settings-label">Hour format</span>
        <div role="group" aria-label="Hour format" className="segmented-control" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={`segmented-btn${settings.clock.timeFormat === '12h' ? ' active' : ''}`}
            aria-pressed={settings.clock.timeFormat === '12h'}
            onClick={() => update('clock', { timeFormat: '12h' })}
          >
            12-hour
          </button>
          <button
            type="button"
            className={`segmented-btn${settings.clock.timeFormat === '24h' ? ' active' : ''}`}
            aria-pressed={settings.clock.timeFormat === '24h'}
            onClick={() => update('clock', { timeFormat: '24h' })}
          >
            24-hour
          </button>
        </div>

        <div className="visibility-table">
          <SwitchRow
            label="Show seconds"
            checked={settings.clock.showSeconds ?? false}
            onChange={(on) => update('clock', { showSeconds: on })}
          />
          {settings.clock.timeFormat === '12h' && (
            <SwitchRow
              label="Leading zero (09:05)"
              checked={settings.clock.leadingZero ?? false}
              onChange={(on) => update('clock', { leadingZero: on })}
            />
          )}
        </div>
      </div>

      {/* APPEARANCE */}
      <div className="settings-group">
        <span className="settings-section-heading settings-label">Appearance</span>

        <span className="settings-label">Style</span>
        <div role="group" aria-label="Style" className="segmented-control" style={{ marginBottom: 16 }}>
          {(['default', 'glass', 'outline'] as const).map((style) => (
            <button
              type="button"
              key={style}
              className={`segmented-btn${clockStyle === style ? ' active' : ''}`}
              aria-pressed={clockStyle === style}
              onClick={() => update('clock', { style })}
            >
              {style.charAt(0).toUpperCase() + style.slice(1)}
            </button>
          ))}
        </div>

        <span className="settings-label">Color</span>
        <div style={{ marginBottom: 16 }}>
          <ColourField
            label="Clock color"
            value={settings.clock.color ?? '#ffffff'}
            onChange={(hex) => update('clock', { color: hex })}
          />
        </div>

        <label htmlFor={sizeId} className="settings-label">
          Size: {settings.clock.size ?? 120}px
        </label>
        <input
          id={sizeId}
          type="range"
          aria-label="Clock size"
          aria-valuetext={`${settings.clock.size ?? 120} pixels`}
          min={60}
          max={180}
          step={4}
          value={settings.clock.size ?? 120}
          onChange={(e) => update('clock', { size: Number(e.target.value) })}
          className="clock-size-slider"
          style={{ marginBottom: 16 }}
        />

        <span className="settings-label">Font weight</span>
        <div role="group" aria-label="Font weight" className="segmented-control">
          {([100, 200, 400, 600] as const).map((weight) => (
            <button
              type="button"
              key={weight}
              className={`segmented-btn${clockWeight === weight ? ' active' : ''}`}
              aria-pressed={clockWeight === weight}
              onClick={() => update('clock', { weight })}
            >
              {WEIGHT_NAMES[weight]}
            </button>
          ))}
        </div>
      </div>

      {/* DATE */}
      <div className="settings-group">
        <span className="settings-section-heading settings-label">Date</span>

        <div className="visibility-table">
          <SwitchRow
            label="Show date"
            checked={settings.clock.showDate ?? false}
            onChange={(on) => update('clock', { showDate: on })}
          />
        </div>

        {(settings.clock.showDate ?? false) && (
          <div style={{ marginTop: 12 }}>
            <span id={selectLabelId} className="settings-label">
              Date format
            </span>
            <GlassSelect
              labelledBy={selectLabelId}
              value={settings.clock.dateFormat ?? 'long'}
              onChange={(value) => update('clock', { dateFormat: value as 'long' | 'short' | 'numeric' })}
              options={[
                { value: 'long', label: 'Monday, March 17' },
                { value: 'short', label: 'Mon, Mar 17' },
                { value: 'numeric', label: '03/17/2026' },
              ]}
            />
          </div>
        )}
      </div>
    </div>
  );
}
