import { useState, useEffect, useRef } from 'react';
import type { ProductionStage } from '../../types/scan.ts';
import type { SopFile } from '../../types/config.ts';
import { listSopFiles } from '../../services/config.ts';

interface StageRailProps {
  stages: ProductionStage[];
  selectedStageId: string;
  onChange: (stageId: string) => void;
  onMandatoryChange?: (stageId: string, isMandatory: boolean) => void;
  onViewSop?: (stageId: string, fileId: string) => void;
  stageDefectCounts?: Record<string, number>;
  disabled?: boolean;
  loading?: boolean;
}

function category(mime: string): 'image' | 'video' | 'document' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'document';
}

const CATEGORY_LABEL: Record<string, string> = { image: 'Images', video: 'Videos', document: 'Documents' };

/**
 * Vertical flow rail of a product's production stages (left pane of the 3-pane scan screen).
 * Same data and behaviour as StageSelector (select stage, Mandatory Yes/No, Defects count,
 * SOP files) in a compact layout.
 */
export default function StageRail({
  stages,
  selectedStageId,
  onChange,
  onMandatoryChange,
  onViewSop,
  stageDefectCounts = {},
  disabled = false,
  loading = false,
}: StageRailProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [filesCache, setFilesCache] = useState<Record<string, SopFile[]>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [showOther, setShowOther] = useState(false);
  const ref = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!openId) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpenId(null);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openId]);

  async function toggleSop(e: React.MouseEvent, stageId: string) {
    e.stopPropagation();
    if (openId === stageId) {
      setOpenId(null);
      return;
    }
    setOpenId(stageId);
    if (!filesCache[stageId]) {
      setLoadingId(stageId);
      try {
        const files = await listSopFiles(stageId);
        setFilesCache((p) => ({ ...p, [stageId]: files }));
      } catch {
        setFilesCache((p) => ({ ...p, [stageId]: [] }));
      } finally {
        setLoadingId(null);
      }
    }
  }

  if (loading) {
    return <p className="text-sm text-gray-400 dark:text-gray-500 px-3 py-2">Loading stages...</p>;
  }
  if (stages.length === 0) {
    return <p className="text-sm text-gray-400 dark:text-gray-500 px-3 py-2">No stages for this product.</p>;
  }

  const otherCount = stages.filter((s) => !s.is_mandatory).length;
  const otherOpen = showOther || stages.some((s) => !s.is_mandatory && s.id === selectedStageId);
  const visibleStages = stages.filter((s) => s.is_mandatory || otherOpen);

  return (
    <ol ref={ref} className="relative pl-2 pr-1 pb-1" aria-label="Production stages" data-tour="stage-rail">
      {visibleStages.map((stage, i) => {
        const selected = stage.id === selectedStageId;
        const files = filesCache[stage.id] ?? [];
        const defects = stageDefectCounts[stage.id] ?? 0;
        const grouped: Record<string, SopFile[]> = {};
        files.forEach((f) => {
          const c = category(f.mime_type);
          (grouped[c] ||= []).push(f);
        });
        return (
          <li key={stage.id} className="relative pl-5 pb-1">
            {i < visibleStages.length - 1 && (
              <span className="absolute left-[6px] top-4 bottom-0 w-0.5 bg-gray-200 dark:bg-gray-600" aria-hidden="true" />
            )}
            <span
              className={`absolute left-0 top-2.5 w-3.5 h-3.5 rounded-full border-2 ${
                selected ? 'bg-primary border-primary' : 'bg-white dark:bg-gray-800 border-primary'
              }`}
              aria-hidden="true"
            />
            <div
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-pressed={selected}
              onClick={() => !disabled && onChange(stage.id)}
              onKeyDown={(e) => {
                if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onChange(stage.id);
                }
              }}
              className={`rounded-md border px-2 py-1 transition-colors ${
                disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              } ${
                selected
                  ? 'border-primary bg-primary/10 dark:bg-primary/20'
                  : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 hover:border-primary/50'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <p
                  className={`min-w-0 flex-1 truncate text-xs font-semibold ${selected ? 'text-primary' : 'text-gray-800 dark:text-gray-200'}`}
                  title={`Op ${stage.stage_sequence} ${stage.stage_name}${stage.description ? ' - ' + stage.description : ''}`}
                >
                  <span className="mr-1 text-gray-400 dark:text-gray-500 font-medium">{i + 1}</span>
                  {stage.stage_name}
                </p>
                <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                  <select
                    aria-label={`Mandatory for ${stage.stage_name}`}
                    value={stage.is_mandatory ? 'yes' : 'no'}
                    onChange={(e) => onMandatoryChange?.(stage.id, e.target.value === 'yes')}
                    disabled={disabled}
                    className={`text-[11px] font-semibold rounded-full px-1.5 py-0 border cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed ${
                      stage.is_mandatory
                        ? 'bg-orange-500 text-white border-orange-500'
                        : 'bg-transparent text-gray-500 dark:text-gray-400 border-gray-300 dark:border-gray-600'
                    }`}
                  >
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-gray-500 dark:text-gray-400 empty:hidden" onClick={(e) => e.stopPropagation()}>
                {defects > 0 && (
                  <span className="flex items-center gap-1">
                    Defects
                    <span className="font-bold text-white bg-red-500 px-1.5 rounded-full">{defects}</span>
                  </span>
                )}
                {stage.sop_count > 0 && (
                <span className="relative flex items-center gap-1">
                  SOP
                  {(
                    <>
                      <button
                        type="button"
                        onClick={(e) => toggleSop(e, stage.id)}
                        disabled={disabled}
                        className={`font-medium px-1.5 rounded-full border transition-colors disabled:opacity-50 ${
                          openId === stage.id
                            ? 'bg-blue-500 text-white border-blue-500'
                            : 'text-blue-600 dark:text-blue-400 border-blue-300 dark:border-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30'
                        }`}
                      >
                        View
                      </button>
                      {openId === stage.id && (
                        <div className="absolute left-0 top-full mt-1 z-50 min-w-[200px] bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-600 overflow-hidden">
                          {loadingId === stage.id ? (
                            <p className="text-xs text-gray-400 px-4 py-3">Loading...</p>
                          ) : files.length === 0 ? (
                            <p className="text-xs text-gray-400 px-4 py-3">No files found.</p>
                          ) : (
                            (['image', 'video', 'document'] as const).map((cat) =>
                              grouped[cat]?.length ? (
                                <div key={cat}>
                                  <div className="px-3 py-1.5 bg-gray-50 dark:bg-gray-700/60 border-b border-gray-100 dark:border-gray-600">
                                    <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                                      {CATEGORY_LABEL[cat]}
                                    </span>
                                  </div>
                                  {grouped[cat].map((f) => (
                                    <button
                                      key={f.id}
                                      type="button"
                                      onClick={() => {
                                        setOpenId(null);
                                        onViewSop?.(stage.id, f.id);
                                      }}
                                      className="w-full text-left px-4 py-2 text-xs text-gray-700 dark:text-gray-300 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 truncate"
                                      title={f.original_filename}
                                    >
                                      {f.original_filename}
                                    </button>
                                  ))}
                                </div>
                              ) : null,
                            )
                          )}
                        </div>
                      )}
                    </>
                  )}
                </span>
                )}
              </div>
            </div>
          </li>
        );
      })}
      {otherCount > 0 && (
        <li className="pl-5">
          <button
            type="button"
            onClick={() => setShowOther((v) => !v)}
            disabled={disabled}
            aria-expanded={otherOpen}
            data-tour="stage-more"
            className="w-full text-left text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:text-primary px-2 py-1 rounded-md border border-dashed border-gray-300 dark:border-gray-600"
          >
            {otherOpen ? 'Hide' : 'Show'} {otherCount} non-mandatory (No) {otherCount === 1 ? 'stage' : 'stages'}
          </button>
        </li>
      )}
    </ol>
  );
}
