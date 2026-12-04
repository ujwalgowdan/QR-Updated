import { useState, useRef, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { useAdminAccess } from '../../context/AdminAccessContext.tsx';
import AdminPasswordModal from '../AdminPasswordModal.tsx';

const ADMIN_NAV_ITEMS = [
  { path: '/analytics', label: 'Analytics' },
  { path: '/scan-history', label: 'Scan History' },
  { path: '/copq', label: 'COPQ' },
  { path: '/config', label: 'Configuration' },
];

/**
 * Admin entry in the header (replaces the old left sidebar).
 * Same gate as before: the SA password is required each time the menu is opened
 * after being locked; supervisors and admins only.
 */
export default function AdminMenu() {
  const { user } = useAuth();
  const { isAdminUnlocked, lockAdmin } = useAdminAccess();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [open]);

  if (!user || !['supervisor', 'admin'].includes(user.role)) return null;

  function handleClick() {
    if (isAdminUnlocked) {
      setOpen((v) => !v);
    } else {
      setShowPasswordModal(true);
    }
  }

  function handleBackToScan() {
    lockAdmin();
    setOpen(false);
    navigate('/scan');
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={handleClick}
        data-tour="admin"
        aria-haspopup="true"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer min-h-[32px]"
      >
        <span className="hidden sm:inline">Admin</span>
        <span className="sm:hidden">Admin</span>
        <svg className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && isAdminUnlocked && (
        <div className="absolute right-0 top-full mt-1 w-56 bg-white dark:bg-gray-800 rounded-md shadow-lg border border-gray-200 dark:border-gray-700 py-1 z-50">
          {ADMIN_NAV_ITEMS.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `block px-4 py-2.5 text-sm transition-colors ${
                  isActive
                    ? 'bg-primary text-white'
                    : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={handleBackToScan}
            className="w-full text-left px-4 py-2.5 text-sm border-t border-gray-100 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
          >
            Lock &amp; back to Scan
          </button>
        </div>
      )}

      <AdminPasswordModal
        open={showPasswordModal}
        onClose={() => setShowPasswordModal(false)}
        onSuccess={() => {
          setShowPasswordModal(false);
          setOpen(false);
          navigate('/analytics');
        }}
      />
    </div>
  );
}
