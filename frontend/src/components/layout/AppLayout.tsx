import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Header from './Header.tsx';
import Sidebar from './Sidebar.tsx';
import ErrorBoundary from '../ErrorBoundary.tsx';

export default function AppLayout() {
  // Open by default on desktop, collapsed on mobile (where the sidebar is an overlay drawer).
  const [sidebarVisible, setSidebarVisible] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 768,
  );

  // On mobile, navigating or tapping the backdrop closes the drawer; on desktop the
  // sidebar stays put (it's an inline column, not an overlay).
  const closeOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarVisible(false);
    }
  };

  return (
    <div className="h-screen flex flex-col">
      <Header onToggleSidebar={() => setSidebarVisible((v) => !v)} sidebarVisible={sidebarVisible} />
      <div className="flex flex-1 overflow-hidden relative">
        {/* Mobile-only backdrop behind the drawer */}
        {sidebarVisible && (
          <div
            className="fixed inset-0 top-16 bg-black/50 z-30 md:hidden"
            onClick={() => setSidebarVisible(false)}
            aria-hidden="true"
          />
        )}
        <Sidebar open={sidebarVisible} onNavigate={closeOnMobile} />
        <main className="flex-1 min-w-0 overflow-auto bg-gray-50 dark:bg-gray-900 p-3 sm:p-4 md:p-6">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
