import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import BarcodeInput from './BarcodeInput.tsx';

// BarcodeInput is a controlled component: value, onChange, onScan, disabled, error

describe('BarcodeInput', () => {
  it('renders with placeholder text', () => {
    render(
      <BarcodeInput value="" onChange={vi.fn()} onScan={vi.fn()} />,
    );
    expect(screen.getByPlaceholderText(/barcode/i)).toBeInTheDocument();
  });

  it('calls onScan when Enter is pressed with valid barcode (20+ chars)', async () => {
    const onScan = vi.fn();
    const validCode = 'WO-20260206-CABLE001-00001'; // 27 chars
    render(
      <BarcodeInput value={validCode} onChange={vi.fn()} onScan={onScan} />,
    );

    const input = screen.getByPlaceholderText(/barcode/i);
    await userEvent.type(input, '{Enter}');

    expect(onScan).toHaveBeenCalledWith(validCode);
  });

  it('does not call onScan for barcode shorter than 20 chars', async () => {
    const onScan = vi.fn();
    render(
      <BarcodeInput value="SHORT" onChange={vi.fn()} onScan={onScan} />,
    );

    const input = screen.getByPlaceholderText(/barcode/i);
    await userEvent.type(input, '{Enter}');

    expect(onScan).not.toHaveBeenCalled();
  });

  it('shows character count when value is present', () => {
    render(
      <BarcodeInput value="ABCDEFGHIJ" onChange={vi.fn()} onScan={vi.fn()} />,
    );

    expect(screen.getByText(/10.*chars/)).toBeInTheDocument();
  });

  it('shows min characters hint for short values', () => {
    render(
      <BarcodeInput value="SHORT" onChange={vi.fn()} onScan={vi.fn()} />,
    );

    expect(screen.getByText(/5\/20.*min/)).toBeInTheDocument();
  });

  it('disables input when disabled prop is true', () => {
    render(
      <BarcodeInput value="" onChange={vi.fn()} onScan={vi.fn()} disabled />,
    );

    expect(screen.getByPlaceholderText(/barcode/i)).toBeDisabled();
  });

  it('calls onChange when user types', async () => {
    const onChange = vi.fn();
    render(
      <BarcodeInput value="" onChange={onChange} onScan={vi.fn()} />,
    );

    const input = screen.getByPlaceholderText(/barcode/i);
    await userEvent.type(input, 'A');

    expect(onChange).toHaveBeenCalled();
  });

  it('shows error message when error prop is provided', () => {
    render(
      <BarcodeInput
        value=""
        onChange={vi.fn()}
        onScan={vi.fn()}
        error="Barcode not found"
      />,
    );

    expect(screen.getByText('Barcode not found')).toBeInTheDocument();
  });
});

// Clipped-scan regression: scanner dropped the first char ("INNOT" -> "INOT").
describe('BarcodeInput format validation', () => {
  const PATTERN = String.raw`INNOT IND \d{7} TLC:\d{3}-\d{4}-REV[A-Z]`;
  const GOOD = 'INNOT IND 0038219 TLC:305-4726-REVD';
  const CLIPPED = 'INOT IND 0038219 TLC:305-4726-REVD';

  function Harness({ onScan, pattern }: { onScan: (b: string) => void; pattern?: string | null }) {
    const [value, setValue] = useState('');
    return <BarcodeInput value={value} onChange={setValue} onScan={onScan} pattern={pattern} />;
  }

  async function scan(code: string, pattern?: string | null) {
    const onScan = vi.fn();
    render(<Harness onScan={onScan} pattern={pattern} />);
    await userEvent.type(screen.getByRole('textbox'), `${code}{Enter}`);
    return onScan;
  }

  it('rejects a clipped code with a clear error and does not call onScan', async () => {
    const onScan = await scan(CLIPPED, PATTERN);
    expect(onScan).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(`Invalid work order code "${CLIPPED}"`);
  });

  it('accepts a correctly formatted code', async () => {
    const onScan = await scan(GOOD, PATTERN);
    expect(onScan).toHaveBeenCalledWith(GOOD);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps length-only behavior when the product has no pattern', async () => {
    const onScan = await scan(CLIPPED, null);
    expect(onScan).toHaveBeenCalledWith(CLIPPED);
  });
});

// Max length matches work_orders.work_order_code varchar(50).
describe('BarcodeInput max length', () => {
  const CODE_50 = `WO-${'1'.repeat(47)}`;
  const CODE_51 = `${CODE_50}1`;

  function Harness({ onScan }: { onScan: (b: string) => void }) {
    const [value, setValue] = useState('');
    return <BarcodeInput value={value} onChange={setValue} onScan={onScan} />;
  }

  async function scan(code: string) {
    const onScan = vi.fn();
    render(<Harness onScan={onScan} />);
    await userEvent.type(screen.getByRole('textbox'), `${code}{Enter}`);
    return onScan;
  }

  it('rejects a 51-character code with an inline error', async () => {
    expect(CODE_51).toHaveLength(51);
    const onScan = await scan(CODE_51);
    expect(onScan).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('51/50 max characters');
  });

  it('accepts a 50-character code', async () => {
    expect(CODE_50).toHaveLength(50);
    const onScan = await scan(CODE_50);
    expect(onScan).toHaveBeenCalledWith(CODE_50);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('tablet scanner robustness', () => {
  function Controlled({ onScan }: { onScan: (code: string) => void }) {
    const [v, setV] = useState('');
    return <BarcodeInput value={v} onChange={setV} onScan={onScan} />;
  }

  it('shows an incomplete-scan message instead of silently dropping short codes', async () => {
    const onScan = vi.fn();
    render(<Controlled onScan={onScan} />);

    const input = screen.getByPlaceholderText(/scan here/i);
    await userEvent.type(input, 'INNOT IND 0038'); // 14 chars, a split scan fragment
    await new Promise((r) => setTimeout(r, 400)); // past the 300ms inactivity window

    expect(onScan).not.toHaveBeenCalled();
    expect(await screen.findByText(/incomplete scan/i)).toBeInTheDocument();
  });

  it('keeps fast scans working: full code flushed after the inactivity window', async () => {
    const onScan = vi.fn();
    render(<Controlled onScan={onScan} />);

    const input = screen.getByPlaceholderText(/scan here/i);
    await userEvent.type(input, 'INNOT IND 0038696 TLC:306-4726-REVD');
    await new Promise((r) => setTimeout(r, 400));

    expect(onScan).toHaveBeenCalledWith('INNOT IND 0038696 TLC:306-4726-REVD');
  });

  it('marks the input inputMode=none so tablets suppress the on-screen keyboard', () => {
    render(<BarcodeInput value="" onChange={vi.fn()} onScan={vi.fn()} />);
    expect(screen.getByPlaceholderText(/scan here/i)).toHaveAttribute('inputmode', 'none');
  });
});

describe('document-level scan capture (focus-independent)', () => {
  function Controlled({ onScan }: { onScan: (code: string) => void }) {
    const [v, setV] = useState('');
    return <BarcodeInput value={v} onChange={setV} onScan={onScan} />;
  }

  function typeOnDocument(text: string) {
    for (const ch of text) {
      fireEvent.keyDown(document, { key: ch });
    }
  }

  it('captures a full scan even when the field does not have focus', async () => {
    const onScan = vi.fn();
    render(<Controlled onScan={onScan} />);
    (screen.getByPlaceholderText(/scan here/i) as HTMLElement).blur();

    typeOnDocument('INNOT IND 0038696 TLC:306-4726-REVD');
    fireEvent.keyDown(document, { key: 'Enter' });

    expect(onScan).toHaveBeenCalledWith('INNOT IND 0038696 TLC:306-4726-REVD');
  });

  it('captures a scan via the inactivity window without Enter', async () => {
    const onScan = vi.fn();
    render(<Controlled onScan={onScan} />);
    (screen.getByPlaceholderText(/scan here/i) as HTMLElement).blur();

    typeOnDocument('INNOT IND 0038696 TLC:306-4726-REVD');
    await new Promise((r) => setTimeout(r, 400));

    expect(onScan).toHaveBeenCalledWith('INNOT IND 0038696 TLC:306-4726-REVD');
  });

  it('does not capture keystrokes while another form control has focus', async () => {
    const onScan = vi.fn();
    render(
      <div>
        <Controlled onScan={onScan} />
        <input data-testid="other" />
      </div>,
    );
    (screen.getByPlaceholderText(/scan here/i) as HTMLElement).blur();
    screen.getByTestId('other').focus();

    typeOnDocument('INNOT IND 0038696 TLC:306-4726-REVD');
    fireEvent.keyDown(document, { key: 'Enter' });
    await new Promise((r) => setTimeout(r, 400));

    expect(onScan).not.toHaveBeenCalled();
  });
});
