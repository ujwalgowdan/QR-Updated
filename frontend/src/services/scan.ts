import api from './api.ts';
import type {
  ScanRequest,
  ScanResponse,
  ScanRecord,
  QualityUpdateRequest,
  ProductionStage,
} from '../types/scan.ts';
import type { User } from '../types/auth.ts';

export async function processScan(request: ScanRequest): Promise<ScanResponse> {
  const response = await api.post<ScanResponse>('/scan', request);
  return response.data;
}

export async function updateQualityStatus(
  scanId: string,
  request: QualityUpdateRequest,
): Promise<ScanRecord> {
  const response = await api.put<ScanRecord>(`/scan/${scanId}/quality`, request);
  return response.data;
}

export async function getLatestScans(
  limit: number = 10,
  stageId?: string,
  productId?: string,
): Promise<{ scans: ScanRecord[]; total_count: number }> {
  const params: Record<string, unknown> = { limit };
  if (stageId) params.stage_id = stageId;
  if (productId) params.product_id = productId;
  const response = await api.get<{ scans: ScanRecord[]; total_count: number }>(
    '/session/latest',
    { params },
  );
  return response.data;
}

export async function getTodayCount(stageId?: string, productId?: string): Promise<{
  unique_work_orders: number;
  date: string;
}> {
  const params: Record<string, unknown> = {};
  if (stageId) params.stage_id = stageId;
  if (productId) params.product_id = productId;
  const response = await api.get<{ unique_work_orders: number; date: string }>(
    '/session/today-count',
    { params },
  );
  return response.data;
}

export async function getStageDefectCounts(productId?: string): Promise<{
  counts: { stage_id: string; defect_count: number }[];
  date: string;
}> {
  const params: Record<string, unknown> = {};
  if (productId) params.product_id = productId;
  const response = await api.get<{
    counts: { stage_id: string; defect_count: number }[];
    date: string;
  }>('/session/stage-defect-counts', { params });
  return response.data;
}

export async function getProductsTodayCounts(): Promise<{
  counts: { product_id: string; count: number }[];
  date: string;
}> {
  const response = await api.get<{
    counts: { product_id: string; count: number }[];
    date: string;
  }>('/session/products-today-counts');
  return response.data;
}

export async function getStages(): Promise<ProductionStage[]> {
  const response = await api.get<{ stages: ProductionStage[] }>('/config/stages');
  return response.data.stages;
}

export async function getOperatorsByRole(role: string): Promise<User[]> {
  const response = await api.get<{ operators: User[] }>('/config/operators', {
    params: { role, is_active: true },
  });
  return response.data.operators;
}

export async function checkPreviousStage(
  barcode: string,
  stageId: string,
  productId?: string,
): Promise<{ valid: boolean; missing_stages: { stage_name: string; stage_sequence: number }[]; error?: string }> {
  const response = await api.get<{
    valid: boolean;
    missing_stages: { stage_name: string; stage_sequence: number }[];
    error?: string;
  }>('/scan/check-previous-stage', { params: { barcode, stage_id: stageId, product_id: productId } });
  return response.data;
}

export async function getFirstArticleStatus(
  targetDate?: string,
): Promise<{
  date: string;
  stages: {
    stage_id: string;
    stage_name: string;
    stage_sequence: number;
    first_article_completed: boolean;
    completed_at: string | null;
  }[];
}> {
  const response = await api.get('/scan/first-article-status', {
    params: targetDate ? { target_date: targetDate } : {},
  });
  return response.data;
}

export async function getStageTodayTotal(
  stageId: string,
  productId?: string,
): Promise<{ count: number; date: string }> {
  const params: Record<string, unknown> = { stage_id: stageId };
  if (productId) params.product_id = productId;
  const response = await api.get('/session/stage-today-total', { params });
  return response.data;
}

export interface ScanHistoryDay {
  date: string;
  scans: number;
  ok: number;
  not_ok: number;
  first_scan: string;
  last_scan: string;
}

export interface ScanHistoryScan {
  id: string;
  time: string;
  work_order_code: string;
  operator_name: string;
  verdict: 'ok' | 'not_ok';
  quality_status: string;
}

export async function getScanHistory(params: {
  stage_id: string;
  product_id?: string;
  range: string;
  from?: string;
  to?: string;
}): Promise<{ from: string; to: string; days: ScanHistoryDay[]; total: number }> {
  const response = await api.get('/scan-history', { params });
  return response.data;
}

export async function getScanHistoryDay(params: {
  stage_id: string;
  day: string;
  product_id?: string;
  limit?: number;
}): Promise<{ day: string; total: number; scans: ScanHistoryScan[] }> {
  const response = await api.get('/scan-history/day', { params });
  return response.data;
}
