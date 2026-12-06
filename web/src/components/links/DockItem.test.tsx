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

describe('DockItem icons and privacy', () => {
  it('makes no image request by default and gives each site its own avatar colour', () => {
    const { container } = render(
      <>
        <DockItem link={{ name: 'GitHub', url: 'https://github.com', icon: '' }} />
        <DockItem link={{ name: 'Gmail', url: 'https://gmail.com', icon: '' }} />
      </>,
    );
    expect(container.querySelector('img')).toBeNull();
    const avatars = [...container.querySelectorAll<HTMLElement>('.link-avatar')];
    expect(avatars.map((a) => a.textContent)).toEqual(['G', 'G']);
    expect(avatars[0]!.style.getPropertyValue('--avatar-h')).not.toBe(avatars[1]!.style.getPropertyValue('--avatar-h'));
  });

  it('loads a site icon only when switched on, with empty alt', () => {
    const { container } = render(<DockItem link={{ name: 'GitHub', url: 'https://github.com', icon: '' }} siteIcons />);
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
  });
});

it('keeps the link and its image from starting a native drag', () => {
  const { container } = render(<DockItem link={{ name: 'Mail', url: 'https://mail.example.com', icon: '' }} />);
  expect(container.querySelector('a')?.getAttribute('draggable')).toBe('false');
});
