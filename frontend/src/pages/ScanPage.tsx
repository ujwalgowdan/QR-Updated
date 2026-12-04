import { useState, useEffect, useCallback, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { ReactNode, PointerEvent as ReactPointerEvent } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { useWebSocketSubscribe } from '../context/WebSocketContext.tsx';
import BarcodeInput from '../components/scan/BarcodeInput.tsx';
import StageRail from '../components/scan/StageRail.tsx';
import ProductWorkflowPane from '../components/scan/ProductWorkflowPane.tsx';
import FirstArticleDialog from '../components/scan/FirstArticleDialog.tsx';
import NearDuplicateDialog from '../components/scan/NearDuplicateDialog.tsx';
import ScanFeedback from '../components/scan/ScanFeedback.tsx';
import SessionDisplay from '../components/scan/SessionDisplay.tsx';
import AssistantPanel from '../components/scan/AssistantPanel.tsx';
import { usePaneLayout, useIsLg } from '../components/scan/usePaneLayout.ts';
import type { PaneId } from '../components/scan/usePaneLayout.ts';
import SopViewerModal from '../components/scan/SopViewerModal.tsx';
import * as scanService from '../services/scan.ts';
import { listProducts, getProductStages, setProductStages } from '../services/config.ts';
import { formatIST } from '../utils/timezone.ts';
import type {
  ProductionStage,
  QualityStatus,
  ScanRecord,
  ScanResponse,
  ApiErrorResponse,
  NearDuplicateDetail,
} from '../types/scan.ts';
import type { User } from '../types/auth.ts';
import type { Product } from '../types/config.ts';
import { isAxiosError } from 'axios';
import { useAutoScanTour, useAutoStageTour, useAutoCrewTour, useAutoOutputTour, isTourBusy, TOUR_STARTED } from '../walkthrough/tour.ts';

/** OPN number from a stage name like "OPN 120 (Side A&B) ..."; stages without one sort last. */
function opnNumber(name: string): number {
  const m = /^\s*OPN\s*(\d+)/i.exec(name ?? '');
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
}

type ScanFlowState =
  | 'idle'
  | 'first_article'
  | 'confirm_create'
  | 'submitting';

const HIGHLIGHT_DURATION_MS = 2500;

const QC_REFRESH = 'M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99';
const QC_ICONS: Record<QualityStatus, string> = {
  ok: 'M4.5 12.75l6 6 9-13.5',
  not_ok: 'M6 18L18 6M6 6l12 12',
  ok_update: QC_REFRESH,
  not_ok_update: QC_REFRESH,
};

export default function ScanPage() {
  const { user } = useAuth();
  const subscribe = useWebSocketSubscribe();

  // Product state
  const [products, setProducts] = useState<Product[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [selectedProductId, setSelectedProductId] = useState('');
  // Per-product today's scan count: { productId -> count }
  const [productTodayCounts, setProductTodayCounts] = useState<Record<string, number>>({});

  // Setup state
  const [stages, setStages] = useState<ProductionStage[]>([]);
  const [stagesLoading, setStagesLoading] = useState(true);
  const [selectedStageId, setSelectedStageId] = useState('');
  const [stageTodayTotal, setStageTodayTotal] = useState(0);

  // Pin-to-pin walkthrough: auto-starts once per login when the page settles; the header ? replays it.
  useAutoScanTour(!productsLoading);
  // Chained follow-ups (2 Dec 2026, per user): stage-list part when a product's stages open, then the crew part.
  useAutoStageTour(!productsLoading);
  useAutoCrewTour(!productsLoading);
  useAutoOutputTour(!productsLoading);
  // Per-stage defect (not_ok) count for today: { stageId -> count }
  const [stageDefectCounts, setStageDefectCounts] = useState<Record<string, number>>({});

  // Operator state
  const [operators, setOperators] = useState<User[]>([]);
  const [operatorsLoading, setOperatorsLoading] = useState(true);
  const [selectedOperatorId, setSelectedOperatorId] = useState('');

  // Supervisor state
  const [supervisors, setSupervisors] = useState<User[]>([]);
  const [selectedSupervisorId, setSelectedSupervisorId] = useState('');

  // Quality Inspector state (persistent dropdown)
  const [qiList, setQiList] = useState<User[]>([]);
  const [qiLoading, setQiLoading] = useState(true);
  const [selectedQiId, setSelectedQiId] = useState('');

  // Quality Status (selected before scanning)
  const [selectedQualityStatus, setSelectedQualityStatus] = useState<QualityStatus>('ok');

  // First article status per stage (for today)
  const [firstArticleStages, setFirstArticleStages] = useState<
    Map<string, { completed: boolean; completedAt: string | null }>
  >(new Map());
  const [firstArticleNotice, setFirstArticleNotice] = useState('');

  // Barcode state
  const [barcodeValue, setBarcodeValue] = useState('');
  const [barcodeError, setBarcodeError] = useState('');

  // Flow state
  const [flowState, setFlowState] = useState<ScanFlowState>('idle');
  const [scannedBarcode, setScannedBarcode] = useState('');
  // Near-miss work order: pending retry args, and whether the operator confirmed creation.
  const [nearDuplicate, setNearDuplicate] = useState<{
    scannedCode: string;
    similarCode: string;
    qualityStatus: QualityStatus;
    inspectorId?: string;
  } | null>(null);
  const [confirmCreate, setConfirmCreate] = useState(false);

  // First article state
  const [inspectors, setInspectors] = useState<User[]>([]);
  const [inspectorsLoading, setInspectorsLoading] = useState(false);

  // Feedback state
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning' | null;
    message: string;
  }>({ type: null, message: '' });

  // SOP viewer state
  const [sopViewState, setSopViewState] = useState<{ stageId: string; fileId?: string } | null>(null);

  // Session state
  const [recentScans, setRecentScans] = useState<ScanRecord[]>([]);
  const { order, widths, place: placePane, moveLeft: movePaneLeft, resize, commit: commitWidths, reset: resetLayout } = usePaneLayout();
  const isLg = useIsLg();
  const rowRef = useRef<HTMLDivElement>(null);
  const [dragPane, setDragPane] = useState<PaneId | null>(null);
  // BAM-style pane drag (matches BAM_UI PaneLayout): pointer drag with a lifted ghost,
  // dashed drop slot, live reorder with a 220 ms glide, Esc cancels back home.
  const paneGestureRef = useRef<{
    source: PaneId; x: number; y: number; lastX: number; lastY: number;
    moving: boolean; home: PaneId[]; ghost?: HTMLDivElement; homeRect?: DOMRect;
  } | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const widthsRef = useRef(widths);
  widthsRef.current = widths;
  const [paneHint, setPaneHint] = useState<{ x: number; y: number } | null>(null);
  const [stageTotalCount, setStageTotalCount] = useState(0);
  const [todayCount, setTodayCount] = useState(0);
  const [highlightIds, setHighlightIds] = useState<Set<string>>(new Set());
  const highlightTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const selectedStageIdRef = useRef(selectedStageId);

  // Load products and today's per-product counts on mount
  useEffect(() => {
    let cancelled = false;
    listProducts()
      .then((data) => {
        if (!cancelled) setProducts(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setProductsLoading(false);
      });
    scanService.getProductsTodayCounts()
      .then((data) => {
        if (!cancelled) {
          const map: Record<string, number> = {};
          data.counts.forEach((c) => { map[c.product_id] = c.count; });
          setProductTodayCounts(map);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Load stages and defect counts when product changes
  useEffect(() => {
    if (!selectedProductId) {
      setStages([]);
      setSelectedStageId('');
      setStagesLoading(false);
      setStageDefectCounts({});
      return;
    }
    let cancelled = false;
    setStagesLoading(true);
    setSelectedStageId('');
    getProductStages(selectedProductId)
      .then((data) => {
        if (!cancelled) setStages(data);
      })
      .catch(() => {
        if (!cancelled) setStages([]);
      })
      .finally(() => {
        if (!cancelled) setStagesLoading(false);
      });
    scanService.getStageDefectCounts(selectedProductId)
      .then((data) => {
        if (!cancelled) {
          const map: Record<string, number> = {};
          data.counts.forEach((c) => { map[c.stage_id] = c.defect_count; });
          setStageDefectCounts(map);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [selectedProductId]);

  // Load operators, supervisors, QIs on mount
  useEffect(() => {
    let cancelled = false;

    scanService
      .getOperatorsByRole('operator')
      .then((data) => {
        if (!cancelled) setOperators(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setOperatorsLoading(false);
      });

    scanService
      .getOperatorsByRole('supervisor')
      .then((data) => {
        if (!cancelled) setSupervisors(data);
      })
      .catch(() => {});

    scanService
      .getOperatorsByRole('quality_inspector')
      .then((data) => {
        if (!cancelled) setQiList(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setQiLoading(false);
      });

    // Load first article status for today
    scanService
      .getFirstArticleStatus()
      .then((data) => {
        if (!cancelled) {
          const map = new Map<string, { completed: boolean; completedAt: string | null }>();
          data.stages.forEach((s) =>
            map.set(s.stage_id, { completed: s.first_article_completed, completedAt: s.completed_at }),
          );
          setFirstArticleStages(map);
        }
      })
      .catch(() => {});

    return () => { cancelled = true; };
  }, []);

  // Load session data when selected stage or product changes
  useEffect(() => {
    if (!selectedStageId) {
      setRecentScans([]);
      setStageTotalCount(0);
      setTodayCount(0);
      setStageTodayTotal(0);
      return;
    }
    scanService
      .getLatestScans(30, selectedStageId)
      .then((data) => {
        setRecentScans(data.scans);
        setStageTotalCount(data.total_count);
      })
      .catch(() => {});
    scanService
      .getTodayCount(selectedStageId, selectedProductId || undefined)
      .then((data) => setTodayCount(data.unique_work_orders))
      .catch(() => {});
    scanService
      .getStageTodayTotal(selectedStageId, selectedProductId || undefined)
      .then((data) => setStageTodayTotal(data.count))
      .catch(() => {});
  }, [selectedStageId, selectedProductId]);

  // Remember the left-pane stage/product so Admin > Scan History can default to it
  useEffect(() => {
    if (selectedStageId) {
      sessionStorage.setItem('scanHistoryDefault', JSON.stringify({ stageId: selectedStageId, productId: selectedProductId }));
    }
  }, [selectedStageId, selectedProductId]);

  // Keep stage ref in sync for WebSocket callbacks
  useEffect(() => {
    selectedStageIdRef.current = selectedStageId;
  }, [selectedStageId]);

  // Show first-article notice when QI is selected and stage hasn't had first scan today
  useEffect(() => {
    if (!selectedQiId || !selectedStageId) {
      setFirstArticleNotice('');
      return;
    }
    const completed = firstArticleStages.get(selectedStageId)?.completed;
    if (completed === false) {
      const stage = stages.find((s) => s.id === selectedStageId);
      const stageName = stage ? stage.stage_name : 'this stage';
      setFirstArticleNotice(
        `This will be the first scan for this stage (${stageName}).`,
      );
    } else {
      setFirstArticleNotice('');
    }
  }, [selectedQiId, selectedStageId, firstArticleStages, stages]);

  // Cleanup highlight timers on unmount
  useEffect(() => {
    const timers = highlightTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, []);

  function addHighlight(scanId: string) {
    setHighlightIds((prev) => new Set(prev).add(scanId));
    const timer = setTimeout(() => {
      setHighlightIds((prev) => {
        const next = new Set(prev);
        next.delete(scanId);
        return next;
      });
      highlightTimersRef.current.delete(scanId);
    }, HIGHLIGHT_DURATION_MS);
    highlightTimersRef.current.set(scanId, timer);
  }

  // Listen for WebSocket scan events to update session (filtered by selected stage)
  useEffect(() => {
    return subscribe('scan_created', (payload) => {
      const scan = payload as ScanRecord;
      if (scan.stage_id !== selectedStageIdRef.current) return;
      setRecentScans((prev) => [scan, ...prev].slice(0, 30));
      setStageTotalCount((prev) => prev + 1);
      setTodayCount((prev) => prev + 1);
      setStageTodayTotal((prev) => prev + 1);
      if (scan.is_first_article) {
        setFirstArticleStages((prev) => {
          const next = new Map(prev);
          next.set(scan.stage_id, { completed: true, completedAt: scan.scan_timestamp });
          return next;
        });
      }
      addHighlight(scan.id);
    });
  }, [subscribe]);

  useEffect(() => {
    return subscribe('scan_updated', (payload) => {
      const scan = payload as ScanRecord;
      if (scan.stage_id !== selectedStageIdRef.current) return;
      setRecentScans((prev) =>
        prev.map((s) => (s.id === scan.id ? scan : s)),
      );
      addHighlight(scan.id);
    });
  }, [subscribe]);

  async function handleMandatoryChange(stageId: string, isMandatory: boolean) {
    const updated = stages.map((s) =>
      s.id === stageId ? { ...s, is_mandatory: isMandatory } : s,
    );
    setStages(updated);
    try {
      await setProductStages(
        selectedProductId,
        updated.map((s) => ({
          stage_id: s.id,
          sequence: s.stage_sequence,
          is_mandatory: s.is_mandatory,
        })),
      );
    } catch {
      // revert on failure
      setStages(stages);
    }
  }

  function resetScanFlow() {
    setFlowState('idle');
    setScannedBarcode('');
    setBarcodeValue('');
    setBarcodeError('');
    setNearDuplicate(null);
    setConfirmCreate(false);
  }

  async function handleBarcodeScanned(barcode: string) {
    const missing: string[] = [];
    if (!selectedProductId) missing.push('Product');
    if (!selectedStageId) missing.push('Production Stage');
    if (!selectedOperatorId) missing.push('Operator');
    if (!selectedSupervisorId) missing.push('Supervisor');
    if (!selectedQiId) missing.push('Quality Inspector');
    if (missing.length > 0) {
      setBarcodeError(`Please select: ${missing.join(', ')}`);
      return;
    }
    setBarcodeError('');

    // Stage validation — check previous stages are completed in order
    try {
      const validation = await scanService.checkPreviousStage(barcode, selectedStageId, selectedProductId);
      if (!validation.valid) {
        if (validation.missing_stages.length > 0) {
          const missing = validation.missing_stages.map((s) => `${s.stage_name} (Stage ${s.stage_sequence})`).join(', ');
          setFeedback({
            type: 'error',
            message: `Rejected: Complete previous stages first — ${missing}.`,
          });
        } else if (validation.error) {
          setFeedback({
            type: 'error',
            message: `Rejected: ${validation.error}`,
          });
        }
        resetScanFlow();
        return;
      }
    } catch {
      // If validation endpoint fails, backend will still enforce it
    }

    setScannedBarcode(barcode);
    setFeedback({ type: null, message: '' });

    // Auto-submit with the pre-selected quality status
    submitScanDirect(barcode, selectedQualityStatus);
  }

  async function submitScanDirect(
    barcode: string,
    qualityStatus: QualityStatus,
    inspectorId?: string,
    confirm = confirmCreate,
  ) {
    if (!user || !selectedStageId || !barcode) return;

    const operatorId = selectedOperatorId;
    const qiId = inspectorId || selectedQiId;

    setFlowState('submitting');
    try {
      const response: ScanResponse = await scanService.processScan({
        barcode,
        stage_id: selectedStageId,
        operator_id: operatorId,
        quality_status: qualityStatus,
        quality_inspector_id: qiId,
        supervisor_id: selectedSupervisorId,
        product_id: selectedProductId,
        ...(confirm && { confirm_create: true }),
      });

      setFeedback({
        type: 'success',
        message: `${response.stage_name} — ${response.quality_status.replace(/_/g, ' ').toUpperCase()} ${response.message ? `(${response.message})` : ''}`,
      });
      resetScanFlow();

      // Refresh first article status and per-product counts after successful scan
      scanService
        .getFirstArticleStatus()
        .then((data) => {
          const map = new Map<string, { completed: boolean; completedAt: string | null }>();
          data.stages.forEach((s) =>
            map.set(s.stage_id, { completed: s.first_article_completed, completedAt: s.completed_at }),
          );
          setFirstArticleStages(map);
        })
        .catch(() => {});
      scanService
        .getProductsTodayCounts()
        .then((data) => {
          const map: Record<string, number> = {};
          data.counts.forEach((c) => { map[c.product_id] = c.count; });
          setProductTodayCounts(map);
        })
        .catch(() => {});
      scanService.getStageDefectCounts(selectedProductId)
        .then((data) => {
          const map: Record<string, number> = {};
          data.counts.forEach((c) => { map[c.stage_id] = c.defect_count; });
          setStageDefectCounts(map);
        })
        .catch(() => {});
    } catch (err) {
      if (isAxiosError(err) && err.response) {
        const data = err.response.data as ApiErrorResponse;

        const nearDup = (err.response.data as { detail?: unknown }).detail as NearDuplicateDetail | undefined;
        if (err.response.status === 409 && nearDup?.code === 'NEAR_DUPLICATE_WORK_ORDER') {
          setNearDuplicate({
            scannedCode: nearDup.scanned_code,
            similarCode: nearDup.similar_code,
            qualityStatus,
            inspectorId,
          });
          setFlowState('confirm_create');
          return;
        }

        if (
          err.response.status === 400 &&
          (data.code === 'FIRST_ARTICLE_REQUIRED' ||
            data.detail?.toLowerCase().includes('first article'))
        ) {
          setFlowState('first_article');
          loadInspectors();
          return;
        }

        setFeedback({ type: 'error', message: data.detail || data.error });
      } else {
        setFeedback({
          type: 'error',
          message: err instanceof Error ? err.message : 'Scan failed',
        });
      }
      resetScanFlow();
    }
  }

  async function loadInspectors() {
    setInspectorsLoading(true);
    try {
      const qis = await scanService.getOperatorsByRole('quality_inspector');
      setInspectors(qis);
    } catch {
      setInspectors([]);
    } finally {
      setInspectorsLoading(false);
    }
  }

  function handleNearDuplicateConfirm() {
    if (!nearDuplicate) return;
    setConfirmCreate(true); // persists through a follow-up first-article prompt
    submitScanDirect(scannedBarcode, nearDuplicate.qualityStatus, nearDuplicate.inspectorId, true);
  }

  function handleFirstArticleConfirm(inspectorId: string, qualityStatus: QualityStatus) {
    submitScanDirect(scannedBarcode, qualityStatus, inspectorId);
  }

  const dismissFeedback = useCallback(() => {
    setFeedback({ type: null, message: '' });
  }, []);

  const isSetupReady = !!selectedProductId && !!selectedStageId && !!selectedOperatorId && !!selectedSupervisorId && !!selectedQiId;
  const showFirstArticle = flowState === 'first_article';
  const isSubmitting = flowState === 'submitting';
  const selectedProduct = products.find((p) => p.id === selectedProductId);
  const activeScanned = selectedProductId ? (productTodayCounts[selectedProductId] ?? 0) : 0;
  const activeTarget = selectedProduct?.production_target ?? null;
  const activePct = activeTarget && activeTarget > 0 ? Math.min(100, Math.round((activeScanned / activeTarget) * 100)) : 0;

  // BuLLM 3-pane layout: LEFT = workflow (product -> stages), MIDDLE = process + assistant,
  // RIGHT = output (active product target + recent scans).
  const paneClass =
    'bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 lg:overflow-y-auto lg:min-h-0';
  const paneLabel = 'text-xs font-semibold tracking-wider uppercase text-primary mb-3';

  const paneBodies: Record<PaneId, { label: string; extra: string; body: ReactNode }> = {
    workflow: {
      label: 'Workflow',
      extra: '',
      body: (
        <>
        <ProductWorkflowPane
          products={products}
          loading={productsLoading}
          selectedProductId={selectedProductId}
          onSelectProduct={(id) => {
            setSelectedProductId(id);
            if (flowState !== 'idle') resetScanFlow();
          }}
          productTodayCounts={productTodayCounts}
          disabled={isSubmitting}
          stages={
            <StageRail
              // Mandatory=Yes first, then No; inside each group ascending OPN number (then sequence).
              // Recomputed on every render, so toggling Yes/No moves a stage to its OPN position at once.
              stages={[...stages].sort(
                (a, b) =>
                  Number(b.is_mandatory) - Number(a.is_mandatory) ||
                  opnNumber(a.stage_name) - opnNumber(b.stage_name) ||
                  a.stage_sequence - b.stage_sequence,
              )}
              selectedStageId={selectedStageId}
              onChange={(id) => {
                setSelectedStageId(id);
                if (flowState !== 'idle') resetScanFlow();
              }}
              onMandatoryChange={handleMandatoryChange}
              onViewSop={(stageId, fileId) => setSopViewState({ stageId, fileId })}
              stageDefectCounts={stageDefectCounts}
              loading={stagesLoading}
              disabled={isSubmitting}
            />
          }
        />
</>
      ),
    },
    process: {
      label: 'Scan & Quality',
      extra: ' space-y-4',
      body: (
        <>

        {/* Operator, Supervisor, Quality Inspector */}
        {selectedStageId && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" data-tour="crew">
          {/* Operator selector */}
          <div>
            <label htmlFor="operator-select" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Operator
            </label>
            <select
              id="operator-select"
              value={selectedOperatorId}
              onChange={(e) => setSelectedOperatorId(e.target.value)}
              disabled={isSubmitting || operatorsLoading}
              className="w-full border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary disabled:bg-gray-100 dark:disabled:bg-gray-600"
            >
              <option value="">{operatorsLoading ? 'Loading...' : 'Select an operator'}</option>
              {operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.full_name}
                </option>
              ))}
            </select>
          </div>

          {/* Supervisor selector */}
          <div>
            <label htmlFor="supervisor-select" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Supervisor
            </label>
            <select
              id="supervisor-select"
              value={selectedSupervisorId}
              onChange={(e) => setSelectedSupervisorId(e.target.value)}
              disabled={isSubmitting}
              className="w-full border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary disabled:bg-gray-100 dark:disabled:bg-gray-600"
            >
              <option value="">Select a supervisor</option>
              {supervisors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </select>
          </div>

          {/* Quality Inspector selector */}
          <div>
            <label htmlFor="qi-select" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Quality Inspector
            </label>
            <select
              id="qi-select"
              value={selectedQiId}
              onChange={(e) => setSelectedQiId(e.target.value)}
              disabled={isSubmitting || qiLoading}
              className="w-full border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary disabled:bg-gray-100 dark:disabled:bg-gray-600"
            >
              <option value="">{qiLoading ? 'Loading...' : 'Select an inspector'}</option>
              {qiList.map((qi) => (
                <option key={qi.id} value={qi.id}>
                  {qi.full_name}
                </option>
              ))}
            </select>
          </div>
        </div>
        )}
        {/* First article notice */}
        {firstArticleNotice && (
          <div className="flex items-center gap-2 text-sm bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 px-4 py-2.5 rounded-md">
            <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
            </svg>
            {firstArticleNotice}
          </div>
        )}
        {/* Scan input */}
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 space-y-3" data-tour="scan-box">
          <div className="flex flex-col items-center gap-2 mb-2">
            <svg className="w-12 h-12 text-primary opacity-70" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zm0 9.75c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zm9.75-9.75c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 6.75h.75v.75h-.75v-.75zm0 9.75h.75v.75h-.75v-.75zm9.75-9.75h.75v.75h-.75v-.75zm-9 3.75h3v3h-3v-3zm9 0h3v3h-3v-3zm-9 6h3v3h-3v-3zm6-6h.75v.75H15v-.75zm0 3h.75v.75H15v-.75zm0 3h.75v.75H15v-.75zm3-6h.75v.75h-.75v-.75zm0 3h.75v.75h-.75v-.75zm0 3h.75v.75h-.75v-.75z" />
            </svg>
            <span className="text-sm font-semibold tracking-widest uppercase text-primary">Scan Here</span>
          </div>

          <BarcodeInput
            value={barcodeValue}
            onChange={setBarcodeValue}
            onScan={handleBarcodeScanned}
            disabled={!isSetupReady || isSubmitting || flowState !== 'idle'}
            error={barcodeError}
            pattern={products.find((p) => p.id === selectedProductId)?.validation_regex}
          />

          <ScanFeedback
            type={feedback.type}
            message={feedback.message}
            onDismiss={dismissFeedback}
          />

          {scannedBarcode && flowState !== 'idle' && (
            <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700 px-3 py-2 rounded-md">
              <span className="font-mono font-medium text-gray-700 dark:text-gray-200">{scannedBarcode}</span>
              <button
                type="button"
                onClick={resetScanFlow}
                disabled={isSubmitting}
                className="ml-auto text-xs text-gray-400 hover:text-danger transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {isSubmitting && (
            <p className="text-center text-sm text-gray-500 py-2">Processing scan...</p>
          )}
        </div>

        {!isSetupReady && (
          <p className="text-xs text-gray-400 dark:text-gray-500">
            Select a product and stage, then operator, supervisor and quality inspector to start scanning.
          </p>
        )}

        {/* Quality Control: slim single-row bar */}
        <div
          className="bg-gray-900 dark:bg-gray-950 rounded-lg border border-gray-700 px-2 py-2 flex flex-wrap items-center justify-between gap-2"
          role="group"
          aria-label="Quality Control"
          data-tour="quality"
        >
          <div className="flex flex-wrap items-center gap-1">
            {([
              ['ok', 'OKAY', 'bg-green-700 border-green-400', 'text-green-400', 2.5],
              ['not_ok', 'NOT OKAY', 'bg-red-700 border-red-400', 'text-red-400', 2.5],
              ['ok_update', 'OKAY UPD', 'bg-blue-700 border-blue-400', 'text-blue-400', 2],
              ['not_ok_update', 'NOT OK UPD', 'bg-orange-700 border-orange-400', 'text-orange-400', 2],
            ] as const).map(([value, label, activeCls, iconCls, sw]) => (
              <button
                key={value}
                type="button"
                onClick={() => setSelectedQualityStatus(value)}
                disabled={isSubmitting}
                aria-pressed={selectedQualityStatus === value}
                className={`flex items-center gap-1 px-2 py-1.5 rounded-md border text-[11px] font-semibold tracking-wide text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  selectedQualityStatus === value ? activeCls : 'bg-gray-800 border-gray-600 hover:bg-gray-700'
                }`}
              >
                <svg className={`w-3.5 h-3.5 ${iconCls}`} fill="none" stroke="currentColor" strokeWidth={sw} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d={QC_ICONS[value]} />
                </svg>
                {label}
              </button>
            ))}
          </div>
          <div className="text-[11px] leading-tight text-right text-gray-400">
            <div>
              Approved by{' '}
              <span className="text-white font-mono">
                {supervisors.find((s) => s.id === selectedSupervisorId)?.full_name ?? '—'}
              </span>
            </div>
            <div>
              Timestamp{' '}
              <span className="text-white font-mono">
                {(() => {
                  const at = firstArticleStages.get(selectedStageId)?.completedAt;
                  return at ? formatIST(at) : '—';
                })()}
              </span>
            </div>
          </div>
        </div>
        {/* BuLLM Assistant, same look as the AOI app (UI only, no chat backend here yet) */}
        <AssistantPanel />
</>
      ),
    },
    output: {
      label: 'Output',
      extra: ' space-y-4',
      body: (
        <>
        <div className="rounded-lg border-2 border-primary/40 bg-primary/5 dark:bg-primary/10 px-4 py-3" data-tour="active-product">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-gray-500 dark:text-gray-400">Active product</span>
            <span className="bg-primary-light text-primary-dark px-2.5 py-0.5 rounded-full text-xs font-medium">
              Today: {todayCount} WOs
            </span>
          </div>
          <p className="text-sm font-bold text-primary mt-1">{selectedProduct ? selectedProduct.product_name : 'No product selected'}</p>
          {selectedProduct && (
            <>
              <p className="text-2xl font-bold tabular-nums text-gray-800 dark:text-gray-100 mt-1">
                {activeScanned}
                {activeTarget != null ? `/${activeTarget}` : ''}
              </p>
              {activeTarget != null && (
                <div className="w-full h-1.5 mt-1 bg-gray-200 dark:bg-gray-600 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${activePct >= 100 ? 'bg-green-500' : 'bg-primary'}`}
                    style={{ width: `${activePct}%` }}
                  />
                </div>
              )}
            </>
          )}
        </div>
        <div className="rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 px-4 py-3" data-testid="todays-scans-card">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Today&apos;s scans{selectedStageId ? ` - ${stages.find((st) => st.id === selectedStageId)?.stage_name ?? ''}` : ''}
          </p>
          <p className="text-2xl font-bold tabular-nums text-gray-800 dark:text-gray-100 mt-1">{selectedStageId ? stageTodayTotal : '-'}</p>
          <p className="text-[11px] text-gray-400 mt-0.5">{selectedProduct ? selectedProduct.product_name : 'No product selected'} - resets at midnight IST</p>
        </div>
        <div data-tour="sessions" data-has-scans={recentScans.length > 0 ? '1' : undefined}>
        <SessionDisplay scans={recentScans.slice(0, 5)} highlightIds={highlightIds} totalCount={stageTotalCount} compact bare />
        </div>
</>
      ),
    },
  };
  const paneAria: Record<PaneId, string> = { workflow: 'Workflow', process: 'Process', output: 'Output' };

  // --- Pane drag & swap, same mechanics as BAM_UI's PaneLayout ---
  const PANE_HINT_KEY = 'qr-pane-hint-v1';
  const hintDone = () => {
    try { localStorage.setItem(PANE_HINT_KEY, 'done'); } catch { /* storage blocked */ }
    setPaneHint(null);
  };

  /** Neighbours glide aside in real time: FLIP-animate the slots around an order change. */
  const glidePanes = (mutate: () => void) => {
    const el = rowRef.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { mutate(); return; }
    const slots = Array.from(el.querySelectorAll<HTMLElement>('[data-pane]'));
    const before = new Map(slots.map((s) => [s, s.getBoundingClientRect()]));
    flushSync(mutate);
    for (const s of slots) {
      const b = before.get(s)!;
      const a = s.getBoundingClientRect();
      const dx = b.left - a.left;
      const dy = b.top - a.top;
      if (dx || dy) s.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.6,.2,1)' });
    }
  };

  /** Which visual column a client x lands in, computed from the committed layout (never the
   *  mid-glide positions), so a live reorder cannot oscillate while panes are still gliding. */
  const paneColumnAt = (clientX: number): number => {
    const el = rowRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const dividerW = 12; // w-3 separators
    const contentW = r.width - 2 * dividerW;
    const cur = orderRef.current;
    let x = r.left;
    for (let i = 0; i < cur.length; i++) {
      const w = (contentW * widthsRef.current[cur[i]]) / 100;
      if (clientX < x + w + dividerW / 2) return i;
      x += w + dividerW;
    }
    return cur.length - 1;
  };

  const startPaneGhost = (g: NonNullable<typeof paneGestureRef.current>) => {
    const slot = rowRef.current?.querySelector<HTMLElement>(`[data-pane="${g.source}"]`);
    if (!slot) return;
    const rect = slot.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'pane-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.appendChild(slot.cloneNode(true));
    Object.assign(ghost.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    document.body.appendChild(ghost);
    slot.dataset.dropSlot = '';
    g.ghost = ghost;
    g.homeRect = rect;
  };

  const cleanupPaneGhost = (g: NonNullable<typeof paneGestureRef.current>) => {
    g.ghost?.remove();
    rowRef.current?.querySelector(`[data-pane="${g.source}"]`)?.removeAttribute('data-drop-slot');
    g.ghost = undefined;
  };

  /** Drop, Esc or pointer cancel: the ghost slides into its slot and settles in ~220 ms;
   *  cancelling glides the order back home first. */
  const settlePaneDrag = (g: NonNullable<typeof paneGestureRef.current>, cancel: boolean) => {
    const ghost = g.ghost;
    const slot = rowRef.current?.querySelector<HTMLElement>(`[data-pane="${g.source}"]`);
    if (!ghost) { slot?.removeAttribute('data-drop-slot'); return; }
    const changed = orderRef.current.join() !== g.home.join();
    if (cancel && changed) glidePanes(() => {
      g.home.forEach((p, i) => placePane(p, i));
    });
    if (!cancel && changed) hintDone();
    const rect = slot?.getBoundingClientRect();
    const home = g.homeRect!;
    const fromX = g.lastX - g.x;
    const fromY = g.lastY - g.y;
    const toX = (rect?.left ?? home.left) - home.left;
    const toY = (rect?.top ?? home.top) - home.top;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { cleanupPaneGhost(g); return; }
    ghost.style.transform = `translate(${fromX}px, ${fromY}px)`;
    const anim = ghost.animate(
      [{ transform: `translate(${fromX}px, ${fromY}px)` }, { transform: `translate(${toX}px, ${toY}px)` }],
      { duration: 220, easing: 'cubic-bezier(.2,.6,.2,1)' },
    );
    anim.finished.then(() => cleanupPaneGhost(g), () => cleanupPaneGhost(g));
  };

  // Esc cancels an in-flight drag, listened at the window because focus is rarely in the row mid-drag.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const g = paneGestureRef.current;
      if (!g) return;
      paneGestureRef.current = null;
      setDragPane(null);
      if (g.moving) settlePaneDrag(g, true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* First-use hint: one-time bubble pointing at a swap grip. It retires forever after "Got it" or the
     first successful swap; "Show me again later" only closes it for this visit. */
  useEffect(() => {
    let shown = false;
    const attempt = () => {
      if (shown) return;
      try { if (localStorage.getItem(PANE_HINT_KEY) === 'done') { shown = true; return; } } catch { /* show */ }
      // Never overlap a walkthrough popover: wait until every due tour part has finished.
      if (isTourBusy()) return;
      const grip = rowRef.current?.querySelector('.pane-grip');
      const r = grip?.getBoundingClientRect();
      if (!r || r.width === 0) return;
      shown = true;
      // Keep the 250px bubble inside the viewport even when the first grip sits near an edge.
      const x = Math.min(Math.max(r.left + r.width / 2, 135), window.innerWidth - 135);
      setPaneHint({ x, y: r.bottom + 10 });
    };
    const t = window.setInterval(attempt, 1200);
    attempt();
    // A walkthrough part starting hides the hint outright; it can return on a later visit.
    const hideForTour = () => setPaneHint(null);
    window.addEventListener(TOUR_STARTED, hideForTour);
    return () => { window.clearInterval(t); window.removeEventListener(TOUR_STARTED, hideForTour); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startResize = (e: ReactPointerEvent, left: PaneId, right: PaneId) => {
    const row = rowRef.current;
    if (!row) return;
    e.preventDefault();
    const rowW = row.getBoundingClientRect().width;
    const startX = e.clientX;
    const base = { ...widths };
    let last = base;
    const move = (ev: PointerEvent) => {
      last = resize(left, right, ((ev.clientX - startX) / rowW) * 100, base);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      commitWidths(last);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="lg:h-full">
      {/* Panes render in a fixed DOM order and reorder visually via the flex `order` style, so a swap
          never remounts a pane (chat drafts, scan state and scroll positions survive) - same as BAM_UI. */}
      <div
        ref={rowRef}
        className="flex flex-col gap-4 lg:h-full lg:flex-row lg:gap-0"
        data-pane-drag={dragPane ?? undefined}
        onPointerDownCapture={(e) => {
          const el = e.target as HTMLElement;
          if (!isLg || e.button !== 0 || el.closest('button, a, input, textarea, select, [contenteditable="true"], [role="separator"]') || !el.closest('[data-pane-handle]')) return;
          const source = el.closest<HTMLElement>('[data-pane]')?.dataset.pane as PaneId | undefined;
          if (!source) return;
          paneGestureRef.current = { source, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moving: false, home: orderRef.current };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const g = paneGestureRef.current;
          if (!g) return;
          if (!g.moving && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return;
          if (!g.moving) { g.moving = true; startPaneGhost(g); setDragPane(g.source); }
          g.lastX = e.clientX;
          g.lastY = e.clientY;
          e.preventDefault();
          if (g.ghost) g.ghost.style.transform = `translate(${e.clientX - g.x}px, ${e.clientY - g.y}px)`;
          // Live reorder: the dragged pane takes the column the pointer is in; neighbours glide aside.
          const from = orderRef.current.indexOf(g.source);
          const to = paneColumnAt(e.clientX);
          if (to !== from) glidePanes(() => placePane(g.source, to));
        }}
        onPointerUp={(e) => {
          const g = paneGestureRef.current;
          paneGestureRef.current = null;
          setDragPane(null);
          if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          if (g?.moving) { g.lastX = e.clientX; g.lastY = e.clientY; settlePaneDrag(g, false); }
        }}
        onPointerCancel={() => {
          const g = paneGestureRef.current;
          paneGestureRef.current = null;
          setDragPane(null);
          if (g?.moving) settlePaneDrag(g, true);
        }}
        onLostPointerCapture={() => {
          const g = paneGestureRef.current;
          paneGestureRef.current = null;
          setDragPane(null);
          if (g?.moving) settlePaneDrag(g, true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            const g = paneGestureRef.current;
            paneGestureRef.current = null;
            setDragPane(null);
            if (g?.moving) settlePaneDrag(g, true);
            return;
          }
          if (!isLg || !e.altKey || !['ArrowLeft', 'ArrowRight'].includes(e.key) || !(e.target as HTMLElement).matches('[data-pane-handle]')) return;
          const source = (e.target as HTMLElement).closest<HTMLElement>('[data-pane]')?.dataset.pane as PaneId | undefined;
          if (!source) return;
          const target = order[order.indexOf(source) + (e.key === 'ArrowLeft' ? -1 : 1)];
          if (target) {
            e.preventDefault();
            const to = order.indexOf(target);
            glidePanes(() => placePane(source, to));
            hintDone();
          }
        }}
      >
        {(['workflow', 'process', 'output'] as PaneId[]).map((id) => (
          <section
            key={id}
            data-pane={id}
            className={`${paneClass}${paneBodies[id].extra} lg:min-w-0`}
            style={isLg ? { flex: `0 0 calc(${widths[id]}% - 0px)`, width: `${widths[id]}%`, order: order.indexOf(id) * 2 } : undefined}
            aria-label={paneAria[id]}
          >
            <h2
              className={`${paneLabel} flex items-center gap-2 cursor-grab select-none`}
              data-pane-handle=""
              tabIndex={0}
              title="Drag this header to swap panes. Or press Alt + Left/Right."
            >
              {/* Swap grip (BAM): the Tabler "replace" icon; one click moves the pane one position
                  left, the leftmost wraps to the far right. Header drag and Alt+Arrow also work. */}
              <button
                type="button"
                className="pane-grip"
                onClick={() => { glidePanes(() => movePaneLeft(id)); hintDone(); }}
                aria-label="Move pane one position left"
                title="Move pane left"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path stroke="none" d="M0 0h24v24H0z" fill="none" />
                  <path d="M3 4a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" />
                  <path d="M15 16a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" />
                  <path d="M21 11v-3a2 2 0 0 0 -2 -2h-6l3 3m0 -6l-3 3" />
                  <path d="M3 13v3a2 2 0 0 0 2 2h6l-3 -3m0 6l3 -3" />
                </svg>
              </button>
              {paneBodies[id].label}
            </h2>
            {paneBodies[id].body}
          </section>
        ))}
        {[0, 1].map((b) => (
          <div
            key={`divider-${b}`}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize panes"
            tabIndex={0}
            style={{ order: b * 2 + 1 }}
            onPointerDown={(e) => startResize(e, order[b], order[b + 1])}
            onDoubleClick={resetLayout}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                commitWidths(resize(order[b], order[b + 1], e.key === 'ArrowLeft' ? -2 : 2, widths));
              }
            }}
            className="hidden lg:block w-3 shrink-0 cursor-col-resize rounded hover:bg-primary/20 focus:bg-primary/30 focus:outline-none"
          />
        ))}
      </div>
      {paneHint && (
        <div className="pane-hint" style={{ left: paneHint.x, top: paneHint.y }} role="dialog" aria-label="Panes can be rearranged">
          <p>Drag a pane by its header, or click its swap icon, to rearrange your workspace.</p>
          <div className="pane-hint-actions">
            <button type="button" className="pane-hint-ok" onClick={hintDone}>Got it</button>
            <button type="button" className="pane-hint-later" onClick={() => setPaneHint(null)}>Show me again later</button>
          </div>
        </div>
      )}


      {flowState === 'confirm_create' && nearDuplicate && (
        <NearDuplicateDialog
          scannedCode={nearDuplicate.scannedCode}
          similarCode={nearDuplicate.similarCode}
          onConfirm={handleNearDuplicateConfirm}
          onCancel={resetScanFlow}
        />
      )}

      {showFirstArticle && (
        <FirstArticleDialog
          inspectors={inspectors}
          loadingInspectors={inspectorsLoading}
          onConfirm={handleFirstArticleConfirm}
          onCancel={resetScanFlow}
          disabled={isSubmitting}
        />
      )}
      {/* SOP Viewer Modal */}
      {sopViewState && (
        <SopViewerModal
          stageId={sopViewState.stageId}
          stageName={stages.find((s) => s.id === sopViewState.stageId)?.stage_name ?? ''}
          initialFileId={sopViewState.fileId}
          onClose={() => setSopViewState(null)}
        />
      )}
    </div>
  );
}
