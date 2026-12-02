import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DockLinkForm, type DockFormMode } from './DockLinkForm';

function setup(mode: DockFormMode = 'add', initial?: { name: string; url: string; icon: string }) {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  const view = render(<DockLinkForm mode={mode} initial={initial} onSubmit={onSubmit} onClose={onClose} />);
  const name = screen.getByLabelText('Link name') as HTMLInputElement;
  const url = screen.getByLabelText('Link URL') as HTMLInputElement;
  const submit = () => fireEvent.submit(url.closest('form')!);
  return { ...view, onSubmit, onClose, name, url, submit };
}

describe('DockLinkForm', () => {
  it('adds https:// to a bare address and names the link after its host', () => {
    const { url, submit, onSubmit } = setup();
    fireEvent.change(url, { target: { value: '  www.example.com/path ' } });
    submit();
    expect(onSubmit).toHaveBeenCalledWith({ name: 'example.com', url: 'https://www.example.com/path', icon: '' });
  });

  it('keeps a typed name and an explicit scheme', () => {
    const { name, url, submit, onSubmit } = setup();
    fireEvent.change(name, { target: { value: ' Docs ' } });
    fireEvent.change(url, { target: { value: 'http://docs.test' } });
    submit();
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Docs', url: 'http://docs.test', icon: '' });
  });

  it('refuses a non-web scheme with an error tied to the field, cleared on typing', () => {
    const { url, submit, onSubmit } = setup();
    fireEvent.change(url, { target: { value: 'javascript:alert(1)' } });
    submit();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Enter a valid HTTP or HTTPS URL.');
    expect(url.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(url, { target: { value: 'example.com' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores an empty address', () => {
    const { submit, onSubmit } = setup();
    submit();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('prefills when editing and starts empty again on the next opening', () => {
    const link = { name: 'Mail', url: 'https://mail.test', icon: '' };
    const { name, url, rerender, onSubmit, onClose } = setup(2, link);
    expect(name.value).toBe('Mail');
    expect(url.value).toBe('https://mail.test');
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    rerender(<DockLinkForm mode="add" onSubmit={onSubmit} onClose={onClose} />);
    expect(name.value).toBe('');
    expect(url.value).toBe('');
  });

  it('closes on Escape (from the keyboard) and on the close button', () => {
    const { url, onClose } = setup();
    fireEvent.keyDown(url, { key: 'Escape' });
    expect(onClose).toHaveBeenLastCalledWith('escape');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel adding a link' }));
    expect(onClose).toHaveBeenLastCalledWith('other');
  });

  it('is inert while closed', () => {
    const { container } = setup(null);
    expect(container.querySelector('form')!.hasAttribute('inert')).toBe(true);
  });
});
