import { render } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

const attach = vi.fn();
const detach = vi.fn();
vi.mock('../../../hooks/useLiquidGlass', () => ({
  attachGlass: (el: HTMLElement, key: string) => {
    attach(el, key);
    return detach;
  },
}));

import { GlassTile } from '../GlassTile';

describe('GlassTile', () => {
  beforeEach(() => {
    attach.mockClear();
    detach.mockClear();
  });

  it.each(['g', 't'])('lays a registered pane of glass behind a %s tile', (surface) => {
    const { container } = render(
      <GlassTile data-surface={surface}>
        <p>hello</p>
      </GlassTile>,
    );
    const pane = container.querySelector('.tile-glass');
    expect(pane).not.toBeNull();
    expect(pane?.parentElement).toBe(container.firstElementChild);
    expect(attach).toHaveBeenCalledTimes(1);
    expect(attach.mock.calls[0][0]).toBe(pane);
  });

  it.each([undefined, 'o', 'c', 's'])('has no glass on the %s surface', (surface) => {
    const { container } = render(<GlassTile data-surface={surface} />);
    expect(container.querySelector('.tile-glass')).toBeNull();
    expect(attach).not.toHaveBeenCalled();
  });

  it('releases the pane when the surface stops being glass', () => {
    const { container, rerender } = render(<GlassTile data-surface="g" />);
    expect(container.querySelector('.tile-glass')).not.toBeNull();
    rerender(<GlassTile data-surface="s" />);
    expect(container.querySelector('.tile-glass')).toBeNull();
    expect(detach).toHaveBeenCalledTimes(1);
  });

  it('puts the pane in the box a tile with size modes grows', () => {
    const { container } = render(
      <GlassTile data-surface="t">
        <div className="size-box" />
      </GlassTile>,
    );
    expect(container.querySelector('.size-box > .tile-glass')).not.toBeNull();
    expect(container.querySelectorAll('.tile-glass')).toHaveLength(1);
  });

  it('registers again when the corner changes', () => {
    const { rerender } = render(<GlassTile data-surface="g" style={{ '--ap-rr': '25' } as React.CSSProperties} />);
    rerender(<GlassTile data-surface="g" style={{ '--ap-rr': '60' } as React.CSSProperties} />);
    expect(attach).toHaveBeenCalledTimes(2);
    expect(detach).toHaveBeenCalledTimes(1);
  });
});
