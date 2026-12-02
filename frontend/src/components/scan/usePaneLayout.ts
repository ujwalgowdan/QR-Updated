import { useCallback, useEffect, useState } from 'react';

export type PaneId = 'workflow' | 'process' | 'output';

const ORDER_KEY = 'qr-pane-order-v1';
const WIDTH_KEY = 'qr-pane-widths-v1';
const DEFAULT_ORDER: PaneId[] = ['workflow', 'process', 'output'];
const DEFAULT_WIDTHS: Record<PaneId, number> = { workflow: 28, process: 44, output: 28 };
export const MIN_PANE_PCT = 16;

function read<T>(key: string, fallback: T, valid: (v: unknown) => boolean): T {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (raw && valid(raw)) return raw as T;
  } catch {
    /* ignore */
  }
  return fallback;
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

/** True at the lg breakpoint, where the three panes sit side by side. */
export function useIsLg(): boolean {
  const query = '(min-width: 1024px)';
  const [lg, setLg] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setLg(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return lg;
}

/** Pane order (swap by dragging a header) and widths (drag the dividers), saved in this browser. */
export function usePaneLayout() {
  const [order, setOrder] = useState<PaneId[]>(() =>
    read(ORDER_KEY, DEFAULT_ORDER, (v) => Array.isArray(v) && DEFAULT_ORDER.every((p) => (v as string[]).includes(p)) && (v as string[]).length === 3),
  );
  const [widths, setWidths] = useState<Record<PaneId, number>>(() =>
    read(WIDTH_KEY, DEFAULT_WIDTHS, (v) => DEFAULT_ORDER.every((p) => typeof (v as Record<string, number>)[p] === 'number')),
  );

  const swap = useCallback((a: PaneId, b: PaneId) => {
    if (a === b) return;
    setOrder((prev) => {
      const next = [...prev];
      const i = next.indexOf(a);
      const j = next.indexOf(b);
      next[i] = b;
      next[j] = a;
      write(ORDER_KEY, next);
      return next;
    });
  }, []);

  /** Move the divider between two neighbouring panes by `deltaPct` (percent of the row). */
  const resize = useCallback((left: PaneId, right: PaneId, deltaPct: number, base: Record<PaneId, number>) => {
    const total = base[left] + base[right];
    const l = Math.min(total - MIN_PANE_PCT, Math.max(MIN_PANE_PCT, base[left] + deltaPct));
    const next = { ...base, [left]: l, [right]: total - l };
    setWidths(next);
    return next;
  }, []);

  /** Place pane `p` at visual index `to` (BAM-style live reorder while dragging). */
  const place = useCallback((p: PaneId, to: number) => {
    setOrder((prev) => {
      const from = prev.indexOf(p);
      if (from < 0 || from === to) return prev;
      const next = prev.filter((x) => x !== p);
      next.splice(to, 0, p);
      write(ORDER_KEY, next);
      return next;
    });
  }, []);

  /** One click on the swap grip: move the pane one position left; the leftmost wraps to the far right (BAM). */
  const moveLeft = useCallback((p: PaneId) => {
    setOrder((prev) => {
      const i = prev.indexOf(p);
      if (i < 0) return prev;
      const next = i === 0 ? [...prev.slice(1), p] : prev.map((x, j) => (j === i - 1 ? p : j === i ? prev[i - 1] : x));
      write(ORDER_KEY, next);
      return next;
    });
  }, []);

  const commit = useCallback((w: Record<PaneId, number>) => write(WIDTH_KEY, w), []);
  const reset = useCallback(() => {
    setOrder(DEFAULT_ORDER);
    setWidths(DEFAULT_WIDTHS);
    write(ORDER_KEY, DEFAULT_ORDER);
    write(WIDTH_KEY, DEFAULT_WIDTHS);
  }, []);

  return { order, widths, swap, place, moveLeft, resize, commit, reset };
}
