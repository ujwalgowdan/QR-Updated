import { useWebSocket } from '../../context/WebSocketContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import UserProfileDropdown from './UserProfileDropdown.tsx';

interface HeaderProps {
  onToggleSidebar?: () => void;
  sidebarVisible?: boolean;
}

export default function Header({ onToggleSidebar, sidebarVisible }: HeaderProps) {
  const { status } = useWebSocket();
  const { theme, toggleTheme } = useTheme();

  const statusColor =
    status === 'connected'
      ? 'bg-success'
      : status === 'connecting'
        ? 'bg-warning'
        : 'bg-danger';

  return (
    <header className="bg-black h-16 md:h-20 flex items-center justify-between px-3 sm:px-4 md:px-6 shrink-0 shadow-md relative z-20">
      <div className="flex items-center gap-2 md:gap-3 min-w-0">
        {onToggleSidebar && (
          <button
            onClick={onToggleSidebar}
            className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-md text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            title={sidebarVisible ? 'Hide navigation' : 'Show navigation'}
          >
            {sidebarVisible ? (
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
              </svg>
            ) : (
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
              </svg>
            )}
          </button>
        )}
        <img src="/Innotech-Integration.png" alt="Innotech" className="h-10 sm:h-12 md:h-16 max-w-full" />
      </div>

      <div className="flex items-center gap-2 md:gap-4 shrink-0">
        <div className="flex items-center gap-2 text-sm text-white/80">
          <span className={`inline-block w-2 h-2 rounded-full ${statusColor}`} />
          <span className="hidden sm:inline">
            {status === 'connected' ? 'Live' : status === 'connecting' ? 'Connecting...' : 'Offline'}
          </span>
        </div>

        <button
          onClick={toggleTheme}
          className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-md text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
          ) : (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
            </svg>
          )}
        </button>

        <UserProfileDropdown />
      </div>
    </header>
  );
}
