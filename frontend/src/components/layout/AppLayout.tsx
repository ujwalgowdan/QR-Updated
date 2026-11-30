import { Outlet } from 'react-router-dom';
import Header from './Header.tsx';
import ErrorBoundary from '../ErrorBoundary.tsx';

/** Header + full-width content. The left navigation sidebar was removed in the
 *  3-pane redesign; System Administrator lives in the header (AdminMenu). */
export default function AppLayout() {
  return (
    <div className="h-screen flex flex-col">
      <Header />
      <main className="flex-1 min-h-0 min-w-0 overflow-auto bg-gray-50 dark:bg-gray-900 p-3 sm:p-4">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
