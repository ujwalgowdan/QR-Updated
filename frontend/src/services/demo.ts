/**
 * DEMO MODE (UI branch only).
 * Every scan is accepted and returns a successful result without validation against real data.
 * Counts and Recent Scans update in memory for the walkthrough. Turn off with VITE_DEMO_MODE=false.
 * Do not merge to main/production as-is.
 */
import type { ScanRequest, ScanResponse } from '../types/scan.ts';

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE !== 'false';

const productCounts: Record<string, number> = {};
const stageDefects: Record<string, number> = {};
let seq = 0;

export function demoScan(req: ScanRequest): ScanResponse {
  seq += 1;
  if (req.product_id) productCounts[req.product_id] = (productCounts[req.product_id] ?? 0) + 1;
  if (req.quality_status === 'not_ok' || req.quality_status === 'not_ok_update') {
    stageDefects[req.stage_id] = (stageDefects[req.stage_id] ?? 0) + 1;
  }
  return {
    id: `demo-${Date.now()}-${seq}`,
    work_order_id: `demo-wo-${req.barcode}`,
    serial_number: req.barcode,
    work_order_code: req.barcode,
    stage_name: 'Stage',
    operator_name: 'Operator',
    quality_status: req.quality_status,
    is_first_article: false,
    quality_inspector_name: null,
    scan_timestamp: new Date().toISOString(),
    message: '',
  };
}

export function demoProductCounts(real: { product_id: string; count: number }[]) {
  const map = new Map(real.map((c) => [c.product_id, c.count]));
  Object.entries(productCounts).forEach(([id, n]) => map.set(id, (map.get(id) ?? 0) + n));
  return [...map].map(([product_id, count]) => ({ product_id, count }));
}

export function demoDefectCounts(real: { stage_id: string; defect_count: number }[]) {
  const map = new Map(real.map((c) => [c.stage_id, c.defect_count]));
  Object.entries(stageDefects).forEach(([id, n]) => map.set(id, (map.get(id) ?? 0) + n));
  return [...map].map(([stage_id, defect_count]) => ({ stage_id, defect_count }));
}
