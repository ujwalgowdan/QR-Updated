interface NearDuplicateDialogProps {
  scannedCode: string;
  similarCode: string;
  onConfirm: () => void;
  onCancel: () => void;
  disabled?: boolean;
}

// No autoFocus on any button: scanners type as keyboards, so a rescan's trailing
// Enter must never be able to confirm creation. Requires an explicit click.
export default function NearDuplicateDialog({
  scannedCode,
  similarCode,
  onConfirm,
  onCancel,
  disabled = false,
}: NearDuplicateDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div
        role="alertdialog"
        aria-labelledby="near-dup-title"
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-md mx-4 p-6"
      >
        <h3 id="near-dup-title" className="text-lg font-semibold text-gray-800 dark:text-gray-100">
          Similar work order already exists
        </h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 mb-4">
          The scanned code differs by one character from an existing work order. This is usually a
          mis-scan — rescan unless this really is a new work order.
        </p>

        <dl className="space-y-2 mb-5 text-sm">
          <div>
            <dt className="text-gray-500 dark:text-gray-400">Scanned</dt>
            <dd data-testid="near-dup-scanned" className="font-mono break-all text-danger">{scannedCode}</dd>
          </div>
          <div>
            <dt className="text-gray-500 dark:text-gray-400">Existing</dt>
            <dd data-testid="near-dup-existing" className="font-mono break-all text-gray-800 dark:text-gray-100">{similarCode}</dd>
          </div>
        </dl>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={disabled}
            className="flex-1 bg-primary text-white px-4 py-3 rounded-md hover:bg-primary-dark transition-colors disabled:opacity-60"
          >
            Cancel and rescan
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={disabled}
            className="flex-1 border border-danger text-danger px-4 py-3 rounded-md hover:bg-red-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-60"
          >
            Create new work order
          </button>
        </div>
      </div>
    </div>
  );
}
