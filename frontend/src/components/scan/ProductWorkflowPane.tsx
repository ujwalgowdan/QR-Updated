import type { ReactNode } from 'react';
import type { Product } from '../../types/config.ts';

interface ProductWorkflowPaneProps {
  products: Product[];
  loading: boolean;
  selectedProductId: string;
  onSelectProduct: (productId: string) => void;
  productTodayCounts: Record<string, number>;
  disabled?: boolean;
  /** Stage rail, rendered inside the selected product's card. */
  stages: ReactNode;
}

/**
 * LEFT pane (workflow): product cards with today's count/target. The selected
 * product expands in place and shows its production stages.
 */
export default function ProductWorkflowPane({
  products,
  loading,
  selectedProductId,
  onSelectProduct,
  productTodayCounts,
  disabled = false,
  stages,
}: ProductWorkflowPaneProps) {
  if (loading) {
    return <p className="text-sm text-gray-400 dark:text-gray-500">Loading products...</p>;
  }
  return (
    <div className="flex flex-col gap-1.5" data-tour="products">
      {products.map((p) => {
        const selected = p.id === selectedProductId;
        const scanned = productTodayCounts[p.id] ?? 0;
        const target = p.production_target;
        const pct = target && target > 0 ? Math.min(100, Math.round((scanned / target) * 100)) : 0;
        // Focus mode: once a product is open, the others fade away and collapse; closing it restores them.
        const faded = !!selectedProductId && !selected;
        return (
          <div
            key={p.id}
            aria-hidden={faded}
            className={`rounded-lg border transition-all duration-200 ${
              faded ? 'opacity-0 max-h-0 overflow-hidden border-transparent pointer-events-none' : 'opacity-100 max-h-[2000px]'
            } ${
              selected
                ? 'border-primary bg-primary/5 dark:bg-primary/10'
                : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 hover:border-primary/50'
            }`}
          >
            <button
              type="button"
              tabIndex={faded ? -1 : 0}
              onClick={() => onSelectProduct(selected ? '' : p.id)}
              disabled={disabled}
              aria-expanded={selected}
              className="w-full text-left px-3 py-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span title={p.product_code} className={`block text-sm font-bold truncate ${selected ? 'text-primary' : 'text-gray-800 dark:text-gray-100'}`}>
                    {p.product_name}
                  </span>
                  
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {target != null ? (
                    <span className={`text-sm font-semibold tabular-nums ${selected ? 'text-primary' : 'text-gray-600 dark:text-gray-300'}`}>
                      {scanned}/{target}
                    </span>
                  ) : (
                    <span className="text-xs text-gray-400 dark:text-gray-500 italic">No target</span>
                  )}
                  <svg className={`w-4 h-4 text-gray-400 transition-transform ${selected ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </div>
              {target != null && (
                <div className="w-full h-1 mt-1.5 bg-gray-200 dark:bg-gray-600 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${pct >= 100 ? 'bg-green-500' : selected ? 'bg-primary' : 'bg-blue-400'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </button>
            {selected && <div className="border-t border-primary/20 pt-2 pr-1">{stages}</div>}
          </div>
        );
      })}
      {products.length === 0 && <p className="text-sm text-gray-400 dark:text-gray-500">No products configured.</p>}
      {!selectedProductId && products.length > 0 && (
        <p className="text-sm text-gray-400 dark:text-gray-500 px-1">Select a product to open its stages here.</p>
      )}
    </div>
  );
}
