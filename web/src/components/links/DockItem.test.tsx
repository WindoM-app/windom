import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DockItem } from './DockItem';

describe('DockItem saved URL safety', () => {
  it.each(['javascript:alert(1)', 'data:text/html,test', 'chrome://settings', 'https://', ''])(
    'disables unsafe saved URL %s but keeps its options menu',
    (url) => {
      const onMenu = vi.fn();
      const { container } = render(<DockItem link={{ name: 'Saved', url, icon: '' }} onMenu={onMenu} />);
      expect(container.querySelector('a')?.hasAttribute('href')).toBe(false);
      expect(container.querySelector('a')?.getAttribute('aria-disabled')).toBe('true');
      expect(container.querySelector('img')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Options for Saved' }));
      expect(onMenu).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps valid HTTP(S) links navigable', () => {
    render(<DockItem link={{ name: 'Saved', url: 'https://example.com', icon: '' }} />);
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://example.com');
    expect(screen.getByRole('link').hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('DockItem accessible names', () => {
  it('names the icon-only options button and the link after the saved link', () => {
    render(<DockItem link={{ name: 'Mail', url: 'https://mail.example.com', icon: '' }} onMenu={vi.fn()} />);
    const options = screen.getByRole('button', { name: 'Options for Mail' });
    expect(options.getAttribute('aria-haspopup')).toBe('menu');
    expect(screen.getByRole('link', { name: 'Mail' })).toBeTruthy();
  });
});

it('keeps the link and its image from starting a native drag', () => {
  const { container } = render(<DockItem link={{ name: 'Mail', url: 'https://mail.example.com', icon: '' }} />);
  expect(container.querySelector('a')?.getAttribute('draggable')).toBe('false');
});
