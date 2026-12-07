import { useSettings } from '../../contexts/SettingsContext';
import './feedback.css';

/** Said while a change is on screen that storage refused: without it a reload quietly undoes the change. */
export function SaveFailedNotice() {
  const { saveFailed } = useSettings();
  return (
    <div className="save-failed" role="alert">
      {saveFailed ? 'Your last change is not saved yet. A reload may undo it.' : ''}
    </div>
  );
}
