import { describe, expect, it } from 'vitest';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSun,
  Cloudy,
  Moon,
  Snowflake,
  Sun,
  Thermometer,
  Tornado,
  Wind,
} from 'lucide-react';
import { hashCode } from '../hash';
import { convertTemperature } from '../temperature';
import { getWeatherIcon } from '../weather-icons';

describe('convertTemperature', () => {
  it('returns the value untouched when the units match', () => {
    expect(convertTemperature(72.4, 'F', 'F')).toBe(72.4);
    expect(convertTemperature(-3.6, 'C', 'C')).toBe(-3.6);
  });

  it('converts Fahrenheit to rounded Celsius', () => {
    expect(convertTemperature(32, 'F', 'C')).toBe(0);
    expect(convertTemperature(212, 'F', 'C')).toBe(100);
    expect(convertTemperature(-40, 'F', 'C')).toBe(-40);
    expect(convertTemperature(70, 'F', 'C')).toBe(21); // 21.11
    expect(convertTemperature(75, 'F', 'C')).toBe(24); // 23.89
  });

  it('converts Celsius to rounded Fahrenheit', () => {
    expect(convertTemperature(0, 'C', 'F')).toBe(32);
    expect(convertTemperature(100, 'C', 'F')).toBe(212);
    expect(convertTemperature(-40, 'C', 'F')).toBe(-40);
    expect(convertTemperature(21, 'C', 'F')).toBe(70); // 69.8
    expect(convertTemperature(22, 'C', 'F')).toBe(72); // 71.6
  });

  it('leaves an unknown unit pair as it is', () => {
    expect(convertTemperature(10, 'K' as 'C', 'F')).toBe(10);
    expect(convertTemperature(10, 'F', 'K' as 'C')).toBe(10);
    expect(convertTemperature(10, 'K' as 'C', 'C')).toBe(10);
    expect(convertTemperature(10, 'C', 'K' as 'C')).toBe(10);
  });
});

describe('hashCode', () => {
  it('is zero for an empty string', () => {
    expect(hashCode('')).toBe(0);
  });

  it("matches Java's String.hashCode", () => {
    expect(hashCode('a')).toBe(97);
    expect(hashCode('ab')).toBe(97 * 31 + 98);
    expect(hashCode('hello')).toBe(99162322);
  });

  it('wraps to a signed 32-bit integer', () => {
    const h = hashCode('the quick brown fox jumps over the lazy dog');
    expect(Number.isInteger(h)).toBe(true);
    expect(h).toBeLessThanOrEqual(2 ** 31 - 1);
    expect(h).toBeGreaterThanOrEqual(-(2 ** 31));
    expect(hashCode('polygenelubricants')).toBe(-2147483648);
  });

  it('is stable and order-sensitive', () => {
    expect(hashCode('2024-01-17')).toBe(hashCode('2024-01-17'));
    expect(hashCode('ab')).not.toBe(hashCode('ba'));
  });
});

describe('getWeatherIcon', () => {
  it.each([
    ['01d', Sun],
    ['01n', Moon],
    ['02d', CloudSun],
    ['02n', CloudMoon],
    ['03d', Cloud],
    ['03n', Cloud],
    ['04d', Cloudy],
    ['04n', Cloudy],
    ['09d', CloudDrizzle],
    ['09n', CloudDrizzle],
    ['10d', CloudRain],
    ['10n', CloudRain],
    ['11d', CloudLightning],
    ['11n', CloudLightning],
    ['13d', Snowflake],
    ['13n', Snowflake],
    ['50d', CloudFog],
    ['50n', CloudFog],
  ])('maps icon code %s', (code, icon) => {
    expect(getWeatherIcon(code)).toBe(icon);
  });

  it('prefers the icon code over the condition', () => {
    expect(getWeatherIcon('13d', 'Clear', true)).toBe(Snowflake);
  });

  it('shows Clear as sun by day or when unknown, and moon only at night', () => {
    expect(getWeatherIcon(undefined, 'Clear', true)).toBe(Sun);
    expect(getWeatherIcon(undefined, 'Clear')).toBe(Sun);
    expect(getWeatherIcon(undefined, 'Clear', false)).toBe(Moon);
    expect(getWeatherIcon('99x', 'Clear', false)).toBe(Moon);
  });

  it.each([
    ['Clouds', Cloud],
    ['Rain', CloudRain],
    ['Drizzle', CloudDrizzle],
    ['Thunderstorm', CloudLightning],
    ['Snow', Snowflake],
    ['Mist', CloudFog],
    ['Fog', CloudFog],
    ['Haze', CloudFog],
    ['Smoke', CloudFog],
    ['Dust', CloudFog],
    ['Sand', CloudFog],
    ['Ash', CloudFog],
    ['Squall', Wind],
    ['Tornado', Tornado],
  ])('falls back to condition %s', (condition, icon) => {
    expect(getWeatherIcon('', condition)).toBe(icon);
    expect(getWeatherIcon('unknown', condition, false)).toBe(icon);
  });

  it('falls back to a thermometer when nothing matches', () => {
    expect(getWeatherIcon()).toBe(Thermometer);
    expect(getWeatherIcon('xx', 'Volcano')).toBe(Thermometer);
    expect(getWeatherIcon(undefined, '')).toBe(Thermometer);
  });
});
