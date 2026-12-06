import { useEffect, useRef, useState } from 'react';
import { useSettings, useSettingsSection } from '../../../contexts/SettingsContext';
import type { Settings } from '../../../types/settings';
import { applyTemplate, type SettingsTemplate } from '../../../lib/templates';

const STATUS_MS = 6000;

export interface Status {
  text: string;
  error?: boolean;
  undo?: () => void;
}

/** One status line with an optional Undo, gone after a few seconds. */
export function useStatus() {
  const [status, setStatus] = useState<Status | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const say = (next: Status) => {
    setStatus(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(null), STATUS_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return { status, say };
}

export function StatusRegion({ status, say }: { status: Status | null; say: (s: Status) => void }) {
  return (
    <div className="template-status-region" role="status" aria-live="polite">
      {status && (
        <div className={`template-status${status.error ? ' error' : ''}`}>
          <span>{status.text}</span>
          {status.undo && (
            <button
              type="button"
              className="template-status-undo"
              onClick={() => {
                status.undo?.();
                say({ text: 'Undone' });
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type Applicable = Pick<SettingsTemplate, 'id' | 'name' | 'settings' | 'layout' | 'pinned' | 'off'>;

/** Applies a template at once and offers Undo: it changes the page but takes nothing away. */
export function useApplyTemplate(say: (s: Status) => void) {
  const { settings, updateMultiple } = useSettings();
  const layout = useSettingsSection('layout');
  return (template: Applicable, note = '') => {
    const patch = applyTemplate(template, layout);
    const before = Object.fromEntries(
      (Object.keys(patch) as (keyof Settings)[]).map((key) => [key, settings[key]]),
    ) as Partial<Settings>;
    void updateMultiple(patch);
    say({ text: `Applied ${template.name}${note}`, undo: () => void updateMultiple(before) });
  };
}
