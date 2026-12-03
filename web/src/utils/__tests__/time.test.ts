import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatClock, formatDate, formatTrackTime, getGreeting } from '../time';

// Local-time constructors throughout, so the tests do not depend on the
// machine's timezone: getHours() reads back exactly the hour given here.
const at = (h: number, m = 0, s = 0) => new Date(2024, 0, 17, h, m, s);

describe('getGreeting', () => {
  afterEach(() => vi.useRealTimers());

  const greetingAt = (h: number, m = 0) => {
    vi.useFakeTimers();
    vi.setSystemTime(at(h, m));
    return getGreeting();
  };

  it.each([
    [0, 'Good night'],
    [4, 'Good night'],
    [5, 'Good morning'],
    [11, 'Good morning'],
    [12, 'Good afternoon'],
    [16, 'Good afternoon'],
    [17, 'Good evening'],
    [20, 'Good evening'],
    [21, 'Good night'],
    [23, 'Good night'],
  ])('at %i:00 says %s', (h, expected) => {
    expect(greetingAt(h)).toBe(expected);
  });

  it('switches on the hour, not before', () => {
    expect(greetingAt(4, 59)).toBe('Good night');
    expect(greetingAt(11, 59)).toBe('Good morning');
    expect(greetingAt(16, 59)).toBe('Good afternoon');
    expect(greetingAt(20, 59)).toBe('Good evening');
  });
});

describe('formatClock', () => {
  it('pads hours and minutes in 24h and has no am/pm', () => {
    expect(formatClock(at(7, 5), true)).toEqual({ time: '07:05' });
    expect(formatClock(at(23, 59), true)).toEqual({ time: '23:59' });
    expect(formatClock(at(0, 0), true)).toEqual({ time: '00:00' });
  });

  it('adds padded seconds only when asked', () => {
    expect(formatClock(at(7, 5, 3), true, true)).toEqual({ time: '07:05:03' });
    expect(formatClock(at(7, 5, 42), true, false)).toEqual({ time: '07:05' });
    expect(formatClock(at(7, 5, 3), false, true)).toEqual({ time: '7:05:03', ampm: 'AM' });
  });

  it('uses 12h with AM before noon and PM from noon', () => {
    expect(formatClock(at(9, 30), false)).toEqual({ time: '9:30', ampm: 'AM' });
    expect(formatClock(at(11, 59), false)).toEqual({ time: '11:59', ampm: 'AM' });
    expect(formatClock(at(12, 0), false)).toEqual({ time: '12:00', ampm: 'PM' });
    expect(formatClock(at(13, 7), false)).toEqual({ time: '1:07', ampm: 'PM' });
    expect(formatClock(at(23, 0), false)).toEqual({ time: '11:00', ampm: 'PM' });
  });

  it('shows midnight as 12 AM, not 0', () => {
    expect(formatClock(at(0, 15), false)).toEqual({ time: '12:15', ampm: 'AM' });
  });

  it('pads the 12h hour only with a leading zero', () => {
    expect(formatClock(at(9, 30), false, false, true)).toEqual({ time: '09:30', ampm: 'AM' });
    expect(formatClock(at(9, 30), false, false, false)).toEqual({ time: '9:30', ampm: 'AM' });
    expect(formatClock(at(10, 30), false, false, true)).toEqual({ time: '10:30', ampm: 'AM' });
  });

  it('defaults to no seconds and no leading zero', () => {
    expect(formatClock(at(9, 30, 12), false)).toEqual({ time: '9:30', ampm: 'AM' });
  });
});

describe('formatDate', () => {
  const date = new Date(2024, 0, 17);
  const intl = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o).format(date);

  it('formats numeric as two-digit month and day with the full year', () => {
    const out = formatDate(date, 'numeric');
    expect(out).toBe(intl({ month: '2-digit', day: '2-digit', year: 'numeric' }));
    expect(out).toContain('2024');
    expect(out).toContain('01');
  });

  it('formats short with a short weekday and month, no year', () => {
    const out = formatDate(date, 'short');
    expect(out).toBe(intl({ weekday: 'short', month: 'short', day: 'numeric' }));
    expect(out).not.toContain('2024');
  });

  it('formats long with the full weekday and month, no year', () => {
    const out = formatDate(date, 'long');
    expect(out).toBe(intl({ weekday: 'long', month: 'long', day: 'numeric' }));
    expect(out).not.toContain('2024');
    expect(out.length).toBeGreaterThan(formatDate(date, 'short').length);
  });
});

describe('formatTrackTime', () => {
  it.each([
    [0, '0:00'],
    [999, '0:00'],
    [1000, '0:01'],
    [59_999, '0:59'],
    [60_000, '1:00'],
    [187_000, '3:07'],
    [3_600_000, '60:00'],
  ])('%i ms is %s', (ms, expected) => {
    expect(formatTrackTime(ms)).toBe(expected);
  });

  it('clamps a negative position to zero', () => {
    expect(formatTrackTime(-5000)).toBe('0:00');
  });
});
