import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { GridItem } from '../../lib/dashboard-grid';
import { SizeModesEditor, modesSummary } from '../layout/SizeModesEditor';
import { Disclosure } from './Disclosure';
import { Segmented } from './Segmented';
import { SwitchChip } from './SwitchChip';
import { Tabs } from './Tabs';

const OPTIONS = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Beta' },
  { id: 'c', label: 'Gamma' },
] as const;

describe('Segmented', () => {
  it('is one track of native radios with one decorative thumb that follows the chosen one', () => {
    const onChange = vi.fn();
    const { container } = render(<Segmented label="Pick" value="b" options={OPTIONS} onChange={onChange} />);
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveProperty('checked', true);
    expect(container.querySelectorAll('.seg-track')).toHaveLength(1);
    const thumbs = container.querySelectorAll('.seg-thumb');
    expect(thumbs).toHaveLength(1);
    expect(thumbs[0].getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[data-on="true"]')?.textContent).toBe('Beta');
    fireEvent.click(screen.getByRole('radio', { name: 'Gamma' }));
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('hides the thumb when nothing is chosen', () => {
    const { container } = render(<Segmented label="Pick" value={'' as 'a'} options={OPTIONS} onChange={vi.fn()} />);
    expect(container.querySelector('.seg-track')?.getAttribute('data-thumb')).toBe('none');
  });

  it('keeps the label as the name of an icon-only option', () => {
    render(<Segmented label="Pick" iconOnly value="a" options={OPTIONS} onChange={vi.fn()} />);
    expect(screen.getByRole('radio', { name: 'Gamma' })).toBeTruthy();
    expect(screen.queryByText('Gamma')).toBeNull();
  });
});

describe('SwitchChip', () => {
  it('is a switch, and shows a check once on', () => {
    const onChange = vi.fn();
    const { rerender, container } = render(<SwitchChip label="Blur" checked={false} onChange={onChange} />);
    const chip = screen.getByRole('switch', { name: 'Blur' });
    expect(chip.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(chip);
    expect(onChange).toHaveBeenCalledWith(true);
    rerender(<SwitchChip label="Blur" checked onChange={onChange} />);
    expect(container.querySelector('.lucide-check')).toBeTruthy();
  });
});

describe('Disclosure', () => {
  function Demo() {
    const [open, setOpen] = useState(false);
    return (
      <Disclosure title="Extras" open={open} onToggle={setOpen} summary="two things" count={2}>
        <button>inside</button>
      </Disclosure>
    );
  }

  it('keeps its body inert and hidden while closed, shows the summary and the count', () => {
    render(<Demo />);
    const head = screen.getByRole('button', { name: /^Extras/ });
    expect(head.textContent).toContain('two things');
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'inside' })).toBeNull();
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'inside' })).toBeTruthy();
    expect(head.textContent).not.toContain('two things');
  });
});

describe('Tabs as a track', () => {
  it('has one sliding thumb, tablist semantics and a roving tab stop', () => {
    function Demo() {
      const [id, setId] = useState<'a' | 'b'>('a');
      return (
        <Tabs
          track
          label="Mode"
          tabs={[
            { id: 'a', label: 'A' },
            { id: 'b', label: 'B' },
          ]}
          selected={id}
          onSelect={setId}
        >
          {(t) => <p>panel {t}</p>}
        </Tabs>
      );
    }
    const { container } = render(<Demo />);
    expect(container.querySelectorAll('.seg-thumb')).toHaveLength(1);
    const a = screen.getByRole('tab', { name: 'A' });
    const b = screen.getByRole('tab', { name: 'B' });
    expect(a.getAttribute('tabindex')).toBe('0');
    expect(b.getAttribute('tabindex')).toBe('-1');
    expect(a.getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id);
    fireEvent.keyDown(a, { key: 'ArrowRight' });
    expect(b.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(b);
  });
});

describe('SizeModesEditor', () => {
  const item: GridItem = { i: 'weather', x: 0, y: 0, w: 11, h: 21 };

  it('summarises the modes in a line', () => {
    expect(modesSummary(item, {})).toBe('11×21');
    expect(modesSummary(item, { h: [2, 0] })).toBe('11×21, +2 wider on hover');
    expect(modesSummary(item, { h: [2, 1], o: [0, 3] })).toBe(
      '11×21, +2 wider, +1 taller on hover, +3 taller when open',
    );
  });

  it('outlines a mode only while its section is open, and grows from a 32px-target anchor', () => {
    const onPreview = vi.fn();
    render(<SizeModesEditor item={item} onChange={vi.fn()} onPreview={onPreview} />);
    expect(onPreview).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByRole('button', { name: /^Size modes/ }));
    expect(onPreview).toHaveBeenLastCalledWith('rest');
    fireEvent.click(screen.getByRole('tab', { name: 'Hover' }));
    expect(onPreview).toHaveBeenLastCalledWith('hover');
    expect(
      screen.getAllByRole('button', { pressed: false }).filter((b) => b.classList.contains('size-modes-anchor')),
    ).toHaveLength(8);
  });
});
