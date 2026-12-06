import { useEffect, useRef, useState } from 'react';

const MESSAGE_DISMISS_MS = 3_000;

interface Message {
  text: string;
  type: 'success' | 'error';
}

let _show: (msg: Message) => void = () => {};

/** Imperative API so hooks/callbacks can show messages without prop drilling */
export function showSettingsMessage(text: string, type: 'success' | 'error' = 'success') {
  _show({ text, type });
}

export function SettingsMessage() {
  const [msg, setMsg] = useState<Message | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    _show = (m) => {
      setMsg(m);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setMsg(null), MESSAGE_DISMISS_MS);
    };
    return () => {
      clearTimeout(timer.current);
      _show = () => {};
    };
  }, []);

  // Always mounted so the live region exists before its text arrives; sticky so it is seen wherever the body is scrolled.
  return (
    <div className="settings-status-region" role="status" aria-live="polite">
      {msg && <div className={`settings-message ${msg.type}`}>{msg.text}</div>}
    </div>
  );
}
