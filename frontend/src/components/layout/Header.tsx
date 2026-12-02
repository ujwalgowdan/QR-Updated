import { useLocation } from 'react-router-dom';
import { useWebSocket } from '../../context/WebSocketContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import UserProfileDropdown from './UserProfileDropdown.tsx';
import AdminMenu from './AdminMenu.tsx';
import { startScanTour } from '../../walkthrough/tour.ts';

export default function Header() {
  const { status } = useWebSocket();
  const { theme, toggleTheme } = useTheme();
  const { pathname } = useLocation();

  const statusColor =
    status === 'connected'
      ? 'bg-success'
      : status === 'connecting'
        ? 'bg-warning'
        : 'bg-danger';

  return (
    <header className="bg-black h-12 flex items-center justify-between px-3 md:px-4 shrink-0 shadow-md relative z-20">
      <div className="flex items-center gap-2.5 min-w-0">
        <img src="/Innotech-mark.png" alt="Innotech" className="h-9 w-auto shrink-0" />
        <img src="/BuLLMQR-logo.jpg" alt="BuLLMQR" className="h-9 w-auto shrink-0 rounded-md" />
      </div>

      <div className="flex items-center gap-1 md:gap-2 shrink-0">
        <div className="flex items-center gap-2 text-xs text-white/80 mr-1" data-tour="live">
          <span className={`inline-block w-2 h-2 rounded-full ${statusColor}`} />
          <span className="hidden sm:inline">
            {status === 'connected' ? 'Live' : status === 'connecting' ? 'Connecting...' : 'Offline'}
          </span>
        </div>

        {/* Tour replay (?): the scan-page walkthrough runs once per login; this replays it. */}
        {pathname === '/scan' && (
          <button
            onClick={() => startScanTour()}
            data-tour="help"
            className="p-1 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-md text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            title="Take the page tour"
            aria-label="Take the page tour"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </button>
        )}

        <button
          onClick={toggleTheme}
          data-tour="theme"
          className="p-1 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-md text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
          ) : (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
            </svg>
          )}
        </button>

        <AdminMenu />
        <UserProfileDropdown />
      </div>
    </header>
  );
}
