import { useRef, useEffect, useState, type KeyboardEvent, type ChangeEvent } from 'react';

interface BarcodeInputProps {
  value: string;
  onChange: (value: string) => void;
  onScan: (barcode: string) => void;
  disabled?: boolean;
  error?: string;
  /** Product's validation_regex (full match on the normalized code). Empty = length-only. */
  pattern?: string | null;
}

const MIN_LENGTH = 20;
const MAX_LENGTH = 50; // matches work_orders.work_order_code varchar(50)
const REFOCUS_INTERVAL_MS = 2000;
// Time without keystrokes after which the buffer is treated as a complete
// scan. 300ms (was 80ms): tablets route scanner keystrokes through the IME,
// which delivers them in laggy batches with gaps well over 80ms, so scans
// were being flushed mid-code and silently discarded.
const SCAN_INACTIVITY_MS = 300;

/** True when no pattern is set, or the code fully matches it. Bad pattern = treat as unset. */
function matchesCodeFormat(code: string, pattern?: string | null): boolean {
  if (!pattern) return true;
  try {
    return new RegExp(`^(?:${pattern})$`).test(code);
  } catch {
    return true; // ponytail: backend rejects uncompilable patterns on save and still enforces
  }
}

function normalize(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .replace(/;/g, ':');
}

export default function BarcodeInput({
  value,
  onChange,
  onScan,
  disabled = false,
  error,
  pattern,
}: BarcodeInputProps) {
  const [formatError, setFormatError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const bufferRef = useRef('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const emitScan = (raw: string) => {
    const cleaned = normalize(raw);
    if (cleaned.length >= MIN_LENGTH && cleaned.length <= MAX_LENGTH) {
      if (matchesCodeFormat(cleaned, pattern)) {
        setFormatError('');
        onScan(cleaned);
      } else {
        setFormatError(`Invalid work order code "${cleaned}" — does not match the expected format. Please rescan.`);
      }
    } else if (cleaned.length > MAX_LENGTH) {
      setFormatError(`Code too long (${cleaned.length}/${MAX_LENGTH} max characters). Please rescan.`);
    } else if (cleaned.length > 0) {
      // Never drop a partial scan silently: on tablets a split scan used to
      // vanish with no feedback at all.
      setFormatError(`Incomplete scan - only ${cleaned.length} of ${MIN_LENGTH}+ characters captured. Please rescan.`);
    }
    onChange('');
  };

  const flushScan = () => {
    clearTimer();
    const raw = bufferRef.current;
    bufferRef.current = '';
    emitScan(raw);
  };

  // Always point at the latest emitScan so the document-level listener below
  // can stay registered without losing its buffer to re-renders.
  const emitScanRef = useRef(emitScan);
  emitScanRef.current = emitScan;

  // Document-level scan capture: a scanner types into whatever has focus,
  // and on tablets the first keystrokes of a burst are lost when this field
  // is between focuses (after a scan, a dialog, a tap elsewhere). Buffer
  // printable keys at the document level so focus loss cannot eat the start
  // of a scan. Skipped while the operator uses another form control or a
  // dialog is open, and while this field itself has focus (its own handlers
  // cover that case).
  useEffect(() => {
    if (disabled) return;

    let docBuffer = '';
    let docTimer: ReturnType<typeof setTimeout> | null = null;
    const clearDocTimer = () => {
      if (docTimer !== null) {
        clearTimeout(docTimer);
        docTimer = null;
      }
    };
    const flushDoc = () => {
      clearDocTimer();
      const raw = docBuffer;
      docBuffer = '';
      if (raw) emitScanRef.current(raw);
    };

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const active = document.activeElement;
      if (active === inputRef.current) return;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;

      if (e.key === 'Enter') {
        if (docBuffer) {
          e.preventDefault();
          flushDoc();
        }
        return;
      }
      if (e.key.length === 1) {
        e.preventDefault();
        docBuffer += e.key;
        clearDocTimer();
        docTimer = setTimeout(flushDoc, SCAN_INACTIVITY_MS);
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearDocTimer();
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [disabled]);

  // Auto-focus on mount and when re-enabled
  useEffect(() => {
    if (!disabled) {
      inputRef.current?.focus();
    }
  }, [disabled]);

  // Clear pending buffer/timer when the input is disabled, and on unmount.
  useEffect(() => {
    if (disabled) {
      clearTimer();
      bufferRef.current = '';
    }
    return clearTimer;
  }, [disabled]);

  // Interval-based refocus to keep barcode input active, but skip when the
  // user is interacting with another form control (e.g. <select> dropdowns).
  useEffect(() => {
    if (disabled) return;
    const interval = setInterval(() => {
      const active = document.activeElement;
      if (active && (active.tagName === 'SELECT' || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        return;
      }
      inputRef.current?.focus();
    }, REFOCUS_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [disabled]);

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const next = e.target.value;
    bufferRef.current = next;
    setFormatError('');
    onChange(next);
    clearTimer();
    timerRef.current = setTimeout(flushScan, SCAN_INACTIVITY_MS);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      flushScan();
    }
  }

  const trimmed = value.trim();
  const lengthHint =
    trimmed.length > 0 && trimmed.length < MIN_LENGTH
      ? `${trimmed.length}/${MIN_LENGTH} min characters`
      : trimmed.length > MAX_LENGTH
        ? `${trimmed.length}/${MAX_LENGTH} max characters`
        : null;

  const isInvalid =
    trimmed.length > 0 &&
    (trimmed.length < MIN_LENGTH || trimmed.length > MAX_LENGTH);

  return (
    <div>
      <label htmlFor="barcode-input" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
        Scan
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id="barcode-input"
          type="text"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          placeholder="Scan here"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          // No on-screen keyboard on tablets: it intercepts hardware scanner
          // keystrokes and delivers them in slow batches. Hardware keys still
          // reach the field; manual entry uses a physical keyboard.
          inputMode="none"
          className={`w-full px-4 py-3 text-lg font-mono border rounded-md focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent disabled:bg-gray-100 dark:disabled:bg-gray-600 disabled:cursor-not-allowed dark:bg-gray-700 dark:text-gray-200 ${
            error || formatError || isInvalid ? 'border-danger' : 'border-gray-300 dark:border-gray-600'
          }`}
        />
        {trimmed.length > 0 && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 font-mono">
            {trimmed.length} chars
          </span>
        )}
      </div>
      {error && <p className="mt-1 text-sm text-danger">{error}</p>}
      {!error && formatError && (
        <p role="alert" className="mt-1 text-sm text-danger">{formatError}</p>
      )}
      {!error && !formatError && lengthHint && (
        <p className="mt-1 text-sm text-warning">{lengthHint}</p>
      )}
    </div>
  );
}
