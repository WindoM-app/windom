import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsNav } from './SettingsNav';
import { useConfirm } from './ConfirmDialog';

afterEach(cleanup);

describe('SettingsNav', () => {
  it('has one tab stop, and arrow keys move focus between sections', () => {
    render(<SettingsNav active="layout" onChange={vi.fn()} />);
    const stops = screen.getAllByRole('button').filter((b) => b.tabIndex === 0);
    expect(stops).toHaveLength(1);
    expect(stops[0].textContent).toBe('Layout');
    stops[0].focus();
    fireEvent.keyDown(stops[0], { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('Clock');
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement?.textContent).toBe('Account');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('General');
  });
});

function Harness({ onResult }: { onResult: (ok: boolean) => void }) {
  const { ask, dialog } = useConfirm();
  return (
    <>
      <button
        type="button"
        onClick={() => void ask({ title: 'Sure?', body: 'Lose it', confirmLabel: 'Do it' }).then(onResult)}
      >
        open
      </button>
      {dialog}
    </>
  );
}

describe('useConfirm', () => {
  it('focuses Cancel, traps Tab, and Escape cancels', async () => {
    const onResult = vi.fn();
    render(<Harness onResult={onResult} />);
    fireEvent.click(screen.getByText('open'));
    const dialog = screen.getByRole('alertdialog', { name: 'Sure?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Cancel');
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement?.textContent).toBe('Do it');
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement?.textContent).toBe('Cancel');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('resolves true on confirm', async () => {
    const onResult = vi.fn();
    render(<Harness onResult={onResult} />);
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('Do it'));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
  });
});
