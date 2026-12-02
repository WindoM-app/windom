import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Tabs } from './Tabs';

const TABS = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Beta' },
  { id: 'c', label: 'Gamma' },
] as const;
type Id = (typeof TABS)[number]['id'];

function Harness({ iconOnly = false }: { iconOnly?: boolean }) {
  const [selected, setSelected] = useState<Id>('a');
  return (
    <Tabs tabs={TABS} selected={selected} onSelect={setSelected} label="Letters" iconOnly={iconOnly}>
      {(id) => <p>panel {id}</p>}
    </Tabs>
  );
}

const tab = (name: string) => screen.getByRole('tab', { name });

describe('Tabs', () => {
  it('wires the APG roles and ARIA', () => {
    render(<Harness />);
    expect(screen.getByRole('tablist', { name: 'Letters' })).toBeTruthy();
    const alpha = tab('Alpha');
    expect(alpha.getAttribute('aria-selected')).toBe('true');
    expect(tab('Beta').getAttribute('aria-selected')).toBe('false');
    // Roving tabindex: one tab stop, on the selected tab.
    expect(alpha.tabIndex).toBe(0);
    expect(tab('Beta').tabIndex).toBe(-1);
    expect(tab('Gamma').tabIndex).toBe(-1);

    const panel = screen.getByRole('tabpanel', { name: 'Alpha' });
    expect(panel.textContent).toBe('panel a');
    expect(panel.tabIndex).toBe(0);
    expect(alpha.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(alpha.id);
    // Only the selected panel is mounted, so no other tab points at one.
    expect(tab('Beta').hasAttribute('aria-controls')).toBe(false);
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
  });

  it('moves and selects with the arrows, wrapping at both ends', () => {
    render(<Harness />);
    tab('Alpha').focus();
    fireEvent.keyDown(tab('Alpha'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('Beta'));
    expect(tab('Beta').getAttribute('aria-selected')).toBe('true');
    expect(tab('Beta').tabIndex).toBe(0);
    expect(tab('Alpha').tabIndex).toBe(-1);
    expect(screen.getByRole('tabpanel').textContent).toBe('panel b');

    fireEvent.keyDown(tab('Beta'), { key: 'ArrowRight' });
    fireEvent.keyDown(tab('Gamma'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('Alpha'));

    fireEvent.keyDown(tab('Alpha'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(tab('Gamma'));
    expect(screen.getByRole('tabpanel').textContent).toBe('panel c');
  });

  it('jumps with Home and End, and ignores other keys', () => {
    render(<Harness />);
    fireEvent.keyDown(tab('Alpha'), { key: 'End' });
    expect(document.activeElement).toBe(tab('Gamma'));
    expect(tab('Gamma').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab('Gamma'), { key: 'Home' });
    expect(document.activeElement).toBe(tab('Alpha'));
    fireEvent.keyDown(tab('Alpha'), { key: 'ArrowDown' });
    expect(tab('Alpha').getAttribute('aria-selected')).toBe('true');
  });

  it('selects on click', () => {
    render(<Harness />);
    fireEvent.click(tab('Gamma'));
    expect(screen.getByRole('tabpanel', { name: 'Gamma' }).textContent).toBe('panel c');
  });

  it('keeps the label as the accessible name when only icons show', () => {
    render(<Harness iconOnly />);
    expect(tab('Beta').getAttribute('title')).toBe('Beta');
    expect(screen.getByRole('tabpanel', { name: 'Alpha' })).toBeTruthy();
  });
});
