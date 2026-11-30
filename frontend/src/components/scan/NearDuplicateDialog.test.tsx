import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import NearDuplicateDialog from './NearDuplicateDialog.tsx';

const SCANNED = 'INOT IND 0038219 TLC:305-4726-REVD';
const EXISTING = 'INNOT IND 0038219 TLC:305-4726-REVD';

function setup() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <NearDuplicateDialog scannedCode={SCANNED} similarCode={EXISTING} onConfirm={onConfirm} onCancel={onCancel} />,
  );
  return { onConfirm, onCancel };
}

describe('NearDuplicateDialog', () => {
  it('shows both the scanned and the existing code', () => {
    setup();
    expect(screen.getByTestId('near-dup-scanned')).toHaveTextContent(SCANNED);
    expect(screen.getByTestId('near-dup-existing')).toHaveTextContent(EXISTING);
  });

  it('creates only on explicit confirm click', async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole('button', { name: /create new work order/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancel does not create', async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole('button', { name: /cancel and rescan/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('a scanner typing a code + Enter does not confirm', async () => {
    const { onConfirm } = setup();
    await userEvent.keyboard(`${EXISTING}{Enter}`);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
