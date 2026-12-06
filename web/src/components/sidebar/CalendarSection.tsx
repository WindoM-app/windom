import { useState, useEffect } from 'react';
import { useCalendar } from '../../hooks/useCalendar';
import { EventItem } from './EventItem';

export function CalendarSection() {
  const { upcomingEvents } = useCalendar();
  const [date, setDate] = useState({ weekday: '', monthDay: '', year: '' });

  useEffect(() => {
    const update = () => {
      const now = new Date();
      const part = (o: Intl.DateTimeFormatOptions) => now.toLocaleDateString('en-US', o);
      setDate({
        weekday: part({ weekday: 'long' }),
        monthDay: part({ month: 'long', day: 'numeric' }),
        year: part({ year: 'numeric' }),
      });
    };
    update();
    const id = setInterval(update, 60_000);
    return () => clearInterval(id);
  }, []);

  return (
    <div>
      <h2 className="calendar-title">Calendar</h2>
      <div className="calendar-date">
        {/* In parts, so a narrow tile drops the weekday and the year before the date wraps (24-fit.css). */}
        <span className="calendar-date-weekday">{date.weekday}, </span>
        <span className="calendar-date-day">{date.monthDay}</span>
        <span className="calendar-date-year">, {date.year}</span>
      </div>
      <div>
        <h3 className="calendar-upcoming-title">Upcoming</h3>
        <div className="calendar-upcoming">
          {upcomingEvents.length > 0 ? (
            upcomingEvents.map((event) => <EventItem key={event.id} event={event} />)
          ) : (
            <div className="calendar-empty">No upcoming events</div>
          )}
        </div>
      </div>
    </div>
  );
}
