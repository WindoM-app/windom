/** Who wins when this device and the account meet: every pairing of default and changed. */
import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '../../types/settings';
import { reconcile, type ReconcileInput } from '../reconcile';
import { lookOf, type Look } from '../look';
import { captureTemplate } from '../templates';
import { chromeClone } from '../__fixtures__/chrome-like';

const page = (color = '#ffffff'): Settings => {
  const s = structuredClone(defaultSettings);
  s.clock.color = color;
  return s;
};
const run = (over: Partial<ReconcileInput>) =>
  reconcile({
    local: page(),
    remote: chromeClone(page()),
    signIn: true,
    base: {},
    pending: false,
    keepLocal: [],
    ...over,
  });

describe('signing in', () => {
  it.each([
    ['default', 'default', '#ffffff', '#ffffff', '#ffffff', false],
    ['changed', 'default', '#111111', '#ffffff', '#111111', false],
    ['default', 'changed', '#ffffff', '#222222', '#222222', false],
    ['changed', 'the same', '#111111', '#111111', '#111111', false],
    ['changed', 'different', '#111111', '#222222', '#111111', true],
  ])('device %s, account %s', (_a, _b, mine, theirs, shown, conflict) => {
    const out = run({ local: page(mine), remote: chromeClone(page(theirs)) });
    expect(out.merged.clock.color).toBe(shown);
    expect(!!out.conflict).toBe(conflict);
    const sent = out.push.clock?.color;
    if (conflict) {
      expect(out.conflict!.clock!.color).toBe(theirs);
      expect(sent).toBeUndefined();
    }
    // The device's look goes up only when the account had nothing of its own.
    if (mine !== '#ffffff' && theirs === '#ffffff') expect(sent).toBe(mine);
  });

  it('merges saved templates whatever the layouts do', () => {
    const local = page('#111111');
    local.templates = { saved: [captureTemplate(local, 'Here', 'a')] };
    const remote = page('#222222');
    remote.templates = { saved: [captureTemplate(remote, 'There', 'b')] };
    const out = run({ local, remote });
    expect(out.merged.templates.saved.map((t) => t.name)).toEqual(['There', 'Here']);
    expect(out.push.templates!.saved).toHaveLength(2);
  });

  it('other settings still come from the account while the look waits', () => {
    const remote = page('#222222');
    remote.widgets.quickLinks = [];
    const out = run({ local: page('#111111'), remote });
    expect(out.merged.widgets.quickLinks).toEqual([]);
  });

  it('an account with no templates or look keeps and uploads the device', () => {
    const local = page('#111111');
    local.templates = { saved: [captureTemplate(local, 'Here', 'a')] };
    const out = run({ local, remote: { general: { userName: 'Hen' } as Settings['general'] } });
    expect(out.conflict).toBeNull();
    expect(out.push.clock!.color).toBe('#111111');
    expect(out.push.templates!.saved).toHaveLength(1);
  });
});

describe('a newer revision on the server', () => {
  const base = (color: string): { look: Look } => ({ look: lookOf(page(color)) });
  const moved = (mine: string, theirs: string, agreed: string, keepLocal: string[] = ['clock']) =>
    run({ signIn: false, local: page(mine), remote: page(theirs), base: base(agreed), keepLocal });

  it('asks only when both sides changed the look since they agreed', () => {
    expect(moved('#111111', '#222222', '#333333').conflict).toBeTruthy();
    expect(moved('#111111', '#333333', '#333333').push.clock!.color).toBe('#111111');
    expect(moved('#333333', '#222222', '#333333', []).merged.clock.color).toBe('#222222');
  });

  it('does not ask because another setting moved the revision', () => {
    const out = moved('#111111', '#333333', '#333333', ['clock', 'widgets']);
    expect(out.conflict).toBeNull();
    expect(out.merged.clock.color).toBe('#111111');
  });

  it('with nothing remembered, unsent edits that differ are asked about', () => {
    const input = { signIn: false, local: page('#111111'), remote: page('#222222') };
    expect(run({ ...input, keepLocal: ['clock'] }).conflict).toBeTruthy();
    expect(run({ ...input, keepLocal: [] }).merged.clock.color).toBe('#222222');
  });

  it('a pending question stays, with the newest account copy, until the two agree', () => {
    const again = run({ signIn: false, pending: true, local: page('#111111'), remote: page('#444444') });
    expect(again.conflict!.clock!.color).toBe('#444444');
    expect(again.merged.clock.color).toBe('#111111');
    expect(again.push.clock?.color).toBeUndefined();
    expect(run({ signIn: false, pending: true, local: page('#111111'), remote: page('#111111') }).conflict).toBeNull();
  });
});
