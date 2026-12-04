import { Fragment, useEffect, useState } from 'react';
import { listProducts, getProductStages } from '../services/config.ts';
import { getScanHistory, getScanHistoryDay } from '../services/scan.ts';
import type { ScanHistoryDay, ScanHistoryScan } from '../services/scan.ts';
import type { Product } from '../types/config.ts';
import type { ProductionStage } from '../types/scan.ts';

const RANGES = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: '6months', label: 'Last 6 months' },
  { key: 'custom', label: 'Custom' },
];

function readDefault(): { stageId: string; productId: string } {
  try {
    const raw = sessionStorage.getItem('scanHistoryDefault');
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return { stageId: '', productId: '' };
}

function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

export default function ScanHistoryPage() {
  const initial = readDefault();
  const [products, setProducts] = useState<Product[]>([]);
  const [stages, setStages] = useState<ProductionStage[]>([]);
  const [productId, setProductId] = useState(initial.productId);
  const [stageId, setStageId] = useState(initial.stageId);
  const [range, setRange] = useState('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [days, setDays] = useState<ScanHistoryDay[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [dayScans, setDayScans] = useState<Record<string, { total: number; scans: ScanHistoryScan[]; all: boolean }>>({});
  const [applied, setApplied] = useState<{ stageId: string; productId: string } | null>(null);

  useEffect(() => {
    listProducts().then(setProducts).catch(() => {});
  }, []);

  useEffect(() => {
    if (!productId) {
      setStages([]);
      return;
    }
    getProductStages(productId)
      .then((s) => setStages([...s].sort((a, b) => a.stage_sequence - b.stage_sequence)))
      .catch(() => setStages([]));
  }, [productId]);

  async function apply() {
    if (!stageId) {
      setError('Choose a stage first.');
      return;
    }
    if (range === 'custom' && (!from || !to)) {
      setError('Pick both From and To dates.');
      return;
    }
    setError('');
    setLoading(true);
    setOpen(null);
    setDayScans({});
    try {
      const data = await getScanHistory({
        stage_id: stageId,
        product_id: productId || undefined,
        range,
        from: range === 'custom' ? from : undefined,
        to: range === 'custom' ? to : undefined,
      });
      setDays(data.days);
      setTotal(data.total);
      setApplied({ stageId, productId });
    } catch {
      setError('Could not load scan history.');
    } finally {
      setLoading(false);
    }
  }

  // Load once when a default stage is already known from the Scan page
  useEffect(() => {
    if (initial.stageId) void apply();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggleDay(date: string, all = false) {
    if (!applied) return;
    if (!all && open === date) {
      setOpen(null);
      return;
    }
    setOpen(date);
    if (!all && dayScans[date]) return;
    const data = await getScanHistoryDay({
      stage_id: applied.stageId,
      product_id: applied.productId || undefined,
      day: date,
      limit: all ? 2000 : 20,
    });
    setDayScans((prev) => ({ ...prev, [date]: { total: data.total, scans: data.scans, all } }));
  }

  const stageName = stages.find((s) => s.id === stageId)?.stage_name;

  return (
    <div className="space-y-4" data-testid="scan-history-page">
      <div>
        <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100">Scan History</h1>
        <p className="text-sm text-gray-500">Read-only. Days are IST calendar days, newest first.</p>
      </div>

      <div className="rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs text-gray-500">
            Product
            <select
              className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-2 py-1.5 text-sm"
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                setStageId('');
              }}
            >
              <option value="">All products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.product_name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-gray-500">
            Stage (required)
            <select
              className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-2 py-1.5 text-sm"
              value={stageId}
              onChange={(e) => setStageId(e.target.value)}
            >
              <option value="">Select a stage</option>
              {stageId && !stages.some((s) => s.id === stageId) && <option value={stageId}>Current stage</option>}
              {stages.map((s) => (
                <option key={s.id} value={s.id}>{s.stage_name}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`px-3 py-1 rounded-full text-xs font-medium border ${
                range === r.key ? 'bg-primary text-white border-primary' : 'border-gray-300 text-gray-600 dark:text-gray-300'
              }`}
            >
              {r.label}
            </button>
          ))}
          <button type="button" onClick={apply} className="ml-auto px-4 py-1.5 rounded bg-primary text-white text-sm font-medium">
            Apply
          </button>
        </div>
        {range === 'custom' && (
          <div className="flex gap-3">
            <label className="text-xs text-gray-500">
              From
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="block mt-1 rounded border border-gray-300 dark:bg-gray-700 px-2 py-1 text-sm" />
            </label>
            <label className="text-xs text-gray-500">
              To
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="block mt-1 rounded border border-gray-300 dark:bg-gray-700 px-2 py-1 text-sm" />
            </label>
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>

      {loading && <p className="text-sm text-gray-500">Loading...</p>}
      {days && !loading && (
        <div className="rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 overflow-hidden">
          <div className="px-4 py-2 text-sm text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-600">
            {stageName ?? 'Stage'}: {total} scans over {days.length} {days.length === 1 ? 'day' : 'days'}
          </div>
          {days.length === 0 && <p className="px-4 py-6 text-sm text-gray-500">No scans in this period.</p>}
          {days.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-xs text-gray-500 text-left">
                <tr>
                  <th className="px-4 py-2">Day</th>
                  <th className="px-2 py-2">Scans</th>
                  <th className="px-2 py-2">OK</th>
                  <th className="px-2 py-2">NOT OK</th>
                  <th className="px-2 py-2">First</th>
                  <th className="px-2 py-2">Last</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <Fragment key={d.date}>
                    <tr className="border-t border-gray-100 dark:border-gray-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700" onClick={() => toggleDay(d.date)}>
                      <td className="px-4 py-2 font-medium">{open === d.date ? '▾' : '▸'} {dayLabel(d.date)}</td>
                      <td className="px-2 py-2 tabular-nums">{d.scans}</td>
                      <td className="px-2 py-2 tabular-nums text-green-600">{d.ok}</td>
                      <td className="px-2 py-2 tabular-nums text-red-600">{d.not_ok}</td>
                      <td className="px-2 py-2 tabular-nums">{d.first_scan}</td>
                      <td className="px-2 py-2 tabular-nums">{d.last_scan}</td>
                    </tr>
                    {open === d.date && dayScans[d.date] && (
                      <tr className="bg-gray-50 dark:bg-gray-900">
                        <td colSpan={6} className="px-6 py-2">
                          <table className="w-full text-xs">
                            <thead className="text-gray-500 text-left">
                              <tr><th className="py-1">Time</th><th>Code</th><th>Operator</th><th>Verdict</th></tr>
                            </thead>
                            <tbody>
                              {dayScans[d.date].scans.map((s) => (
                                <tr key={s.id} className="border-t border-gray-200 dark:border-gray-700">
                                  <td className="py-1 tabular-nums">{s.time}</td>
                                  <td className="font-mono">{s.work_order_code}</td>
                                  <td>{s.operator_name}</td>
                                  <td className={s.verdict === 'ok' ? 'text-green-600' : 'text-red-600'}>{s.verdict === 'ok' ? 'OK' : 'NOT OK'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {!dayScans[d.date].all && dayScans[d.date].total > dayScans[d.date].scans.length && (
                            <button type="button" className="mt-2 text-xs text-primary underline" onClick={() => toggleDay(d.date, true)}>
                              Show all {dayScans[d.date].total} scans
                            </button>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
