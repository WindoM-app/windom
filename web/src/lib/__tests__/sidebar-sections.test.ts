import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../types/settings';
import { SIDEBAR_SECTION_IDS, sectionShown } from '../sidebar-sections';

const settingsWith = (patch: { general?: object; gmail?: object; github?: object; spotify?: object }) => ({
  general: { ...defaultSettings.general, ...patch.general },
  integrations: {
    ...defaultSettings.integrations,
    gmail: { ...defaultSettings.integrations.gmail, ...patch.gmail },
    github: { ...defaultSettings.integrations.github, ...patch.github },
    spotify: { ...defaultSettings.integrations.spotify, ...patch.spotify },
  },
});

describe('sectionShown', () => {
  it('follows the show flags for history and tasks', () => {
    expect(sectionShown('history', settingsWith({ general: { showHistory: true } }))).toBe(true);
    expect(sectionShown('history', settingsWith({ general: { showHistory: false } }))).toBe(false);
    expect(sectionShown('todo', settingsWith({ general: { showTodo: true } }))).toBe(true);
    expect(sectionShown('todo', settingsWith({ general: { showTodo: false } }))).toBe(false);
  });

  it('always shows the calendar, which works without an account', () => {
    expect(sectionShown('calendar', settingsWith({}))).toBe(true);
  });

  it('needs a Spotify source and the top-tracks flag', () => {
    const on = settingsWith({ spotify: { showTopTracks: true } });
    expect(sectionShown('toptracks', on, 'device')).toBe(true);
    expect(sectionShown('toptracks', on, 'server')).toBe(true);
    expect(sectionShown('toptracks', on, null)).toBe(false);
    expect(sectionShown('toptracks', settingsWith({ spotify: { showTopTracks: false } }), 'device')).toBe(false);
  });

  it('needs Gmail and GitHub connected and shown', () => {
    for (const id of ['gmail', 'github'] as const) {
      expect(sectionShown(id, settingsWith({ [id]: { connected: true, show: true } }))).toBe(true);
      expect(sectionShown(id, settingsWith({ [id]: { connected: false, show: true } }))).toBe(false);
      expect(sectionShown(id, settingsWith({ [id]: { connected: true, show: false } }))).toBe(false);
    }
  });

  it('lists the sections in sidebar order', () => {
    expect(SIDEBAR_SECTION_IDS).toEqual(['history', 'todo', 'calendar', 'toptracks', 'gmail', 'github']);
  });
});
