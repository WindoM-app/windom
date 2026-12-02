import type { CSSProperties } from 'react';
import { useSettings } from '../../contexts/SettingsContext';
import { useClock } from '../../hooks/useClock';
import { formatDate } from '../../utils/time';

/** The clock's ink for each style: a stroke for outline, the glass tint, or plain colour. */
function inkFor(style: string, color: string) {
  if (style === 'outline') return { color: 'transparent', WebkitTextStroke: `2px ${color}` };
  if (style === 'glass') return { color: 'transparent', '--glass-tint': color };
  return { color };
}

export function Clock({ id }: { id?: string }) {
  const { settings } = useSettings();
  const { time, ampm } = useClock();

  const style = settings.clock.style;
  const color = settings.clock.color;

  const inlineStyle = {
    // The stylesheet reads it, so a grid tile can cap it to the room it has.
    '--clock-size': `${settings.clock.size}px`,
    fontWeight: settings.clock.weight,
    ...inkFor(style, color),
  } as CSSProperties & Record<'--clock-size', string>;

  const className = [
    'clock',
    style === 'default' ? 'text-shadow-md' : '',
    style === 'glass' ? 'text-liquid-glass' : '',
    style === 'outline' ? 'clock-outline' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const dateStr = settings.clock.showDate ? formatDate(new Date(), settings.clock.dateFormat) : null;

  return (
    <>
      <div id={id} className={className} style={inlineStyle}>
        {time}
        {ampm && <span className="clock-ampm">{ampm}</span>}
      </div>
      {dateStr && <div className="clock-date">{dateStr}</div>}
    </>
  );
}
