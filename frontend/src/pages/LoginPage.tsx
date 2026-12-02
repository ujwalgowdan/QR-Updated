import { useState, useEffect, useRef, type FormEvent, type CSSProperties } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';

/**
 * Sign-in, restyled to the approved wireframes (2 Dec 2026, per user): BAM_UI split card.
 * Left: showcase panel with the bull artwork, feature chips and the hook line.
 * Right: logo row (Innotech Integration, transparent, left + BuLLMQR, right, both large),
 * "Welcome back", username/password, orange Sign in, invite-only note.
 * Auth is unchanged: the backend signs in with username + password.
 */

interface FieldErrors {
  username?: string;
  password?: string;
}

function validate(username: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  const trimmedUser = username.trim();

  if (!trimmedUser) {
    errors.username = 'Username is required';
  } else if (trimmedUser.length < 3) {
    errors.username = 'Username must be at least 3 characters';
  }

  if (!password) {
    errors.password = 'Password is required';
  } else if (password.length < 4) {
    errors.password = 'Password must be at least 4 characters';
  }

  return errors;
}

const CHIPS = ['Scan sessions', 'Stage tracking', 'Reports'];

// Showcase carousel, auto-advancing every 2 seconds (2 Dec 2026, per user).
const SLIDES = [
  { title: 'From scan to reviewed quality.', sub: 'Scan > Review > Report' },
  { title: 'Every stage, tracked live.', sub: 'Stage tracking' },
  { title: 'Reports without the paperwork.', sub: 'Reports' },
];

const inputClass = (invalid: boolean) =>
  `w-full rounded-lg border px-4 py-3 text-sm bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent dark:bg-white/5 dark:text-gray-100 dark:placeholder:text-gray-500 dark:border-white/10 ${
    invalid ? 'border-danger' : 'border-gray-200'
  }`;

// Same panel gradient and art treatment as the BAM_UI login (2 Dec 2026, per user): the full-size
// bull artwork, centred, sized by the height left after the body, edges faded into the gradient.
const PANEL_BG =
  'radial-gradient(55% 36% at 50% 82%, rgba(236, 104, 52, .5), transparent 72%), radial-gradient(48% 40% at 0% 100%, rgba(8, 58, 130, .7), transparent 72%), linear-gradient(180deg, #3D86C0 0%, #14568F 58%, #0A5A96 100%)';
const ART_FADE = {
  maskImage:
    'linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent), linear-gradient(180deg, #000 72%, transparent 100%)',
  WebkitMaskImage:
    'linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent), linear-gradient(180deg, #000 72%, transparent 100%)',
  maskComposite: 'intersect',
  WebkitMaskComposite: 'source-in',
} as CSSProperties;

// Isolated so the 2s carousel tick repaints only the showcase panel, not the form.
function ShowcasePanel() {
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    const t = window.setInterval(() => setSlide((s) => (s + 1) % SLIDES.length), 2000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <div className="relative hidden lg:flex flex-col rounded-2xl m-4 overflow-hidden text-white" style={{ background: PANEL_BG }}>
      <img
        src="/bull-panel.png"
        alt=""
        aria-hidden="true"
        width={580}
        height={440}
        className="block flex-1 min-h-0 w-auto max-w-full max-h-[50vh] self-center object-cover object-top pointer-events-none select-none"
        style={ART_FADE}
      />
      <div className="flex-none px-3.5 pb-3">
        <div className="flex items-center gap-2 mb-2 ml-1">
          {CHIPS.map((c) => (
            <span
              key={c}
              className="rounded-lg border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm"
            >
              {c}
            </span>
          ))}
        </div>
        <div className="rounded-xl border border-white/25 bg-white/10 p-4 backdrop-blur-sm" aria-live="polite">
          <p className="text-xl font-semibold text-white">{SLIDES[slide].title}</p>
          <p className="mt-1 text-sm text-white/80">{SLIDES[slide].sub}</p>
        </div>
        <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
          {SLIDES.map((s, i) => (
            <span
              key={s.title}
              className={`h-1.5 rounded-full transition-all ${i === slide ? 'w-6 bg-orange-400' : 'w-1.5 bg-white/50'}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [keep, setKeep] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [serverError, setServerError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [touched, setTouched] = useState<{ username?: boolean; password?: boolean }>({});
  const [submitting, setSubmitting] = useState(false);

  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const usernameRef = useRef<HTMLInputElement>(null);

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/scan';

  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, from]);

  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

  function handleBlur(field: 'username' | 'password') {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setFieldErrors(validate(username, password));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError('');

    const errors = validate(username, password);
    setFieldErrors(errors);
    setTouched({ username: true, password: true });

    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await login({ username: username.trim(), password });
      navigate(from, { replace: true });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (isAuthenticated) return null;

  const hasErrors = Object.keys(validate(username, password)).length > 0;

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-gradient-to-br from-orange-50 via-gray-100 to-blue-100 dark:from-gray-950 dark:via-gray-950 dark:to-gray-900">
      <div className="w-full max-w-5xl grid lg:grid-cols-[1.05fr_1fr] rounded-3xl bg-white shadow-2xl overflow-hidden dark:bg-gray-900 dark:border dark:border-white/10">
        {/* Showcase panel */}
        <ShowcasePanel />

        {/* Form side */}
        <div className="px-7 py-6 sm:px-10 sm:py-7">
          <div className="flex items-center justify-between gap-4">
            <img src="/innotech-logo.png" alt="Innotech Integration" className="h-14 sm:h-16 w-auto" />
            <span className="h-12 w-px bg-gray-200 dark:bg-white/15" aria-hidden="true" />
            <img src="/bullmqr-lockup.png" alt="BuLLMQR" className="h-10 sm:h-12 w-auto max-w-[46%] object-contain" />
          </div>

          <h1 className="mt-6 text-3xl sm:text-4xl font-bold text-gray-900 dark:text-white">Welcome back</h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Sign in to your BuLLMQR workspace.</p>

          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-3.5">
            {serverError && (
              <div className="bg-red-50 dark:bg-red-900/30 text-danger text-sm p-3 rounded-md border border-red-200 dark:border-red-800" role="alert">
                {serverError}
              </div>
            )}

            <div>
              <label htmlFor="username" className="block text-sm font-semibold text-gray-800 dark:text-gray-200 mb-1.5">
                Username
              </label>
              <input
                ref={usernameRef}
                id="username"
                type="text"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (touched.username) setFieldErrors(validate(e.target.value, password));
                }}
                onBlur={() => handleBlur('username')}
                aria-invalid={touched.username && !!fieldErrors.username}
                aria-describedby={fieldErrors.username ? 'username-error' : undefined}
                className={inputClass(!!(touched.username && fieldErrors.username))}
                placeholder="Enter your username"
              />
              {touched.username && fieldErrors.username && (
                <p id="username-error" className="mt-1 text-sm text-danger">{fieldErrors.username}</p>
              )}
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-semibold text-gray-800 dark:text-gray-200 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (touched.password) setFieldErrors(validate(username, e.target.value));
                  }}
                  onBlur={() => handleBlur('password')}
                  aria-invalid={touched.password && !!fieldErrors.password}
                  aria-describedby={fieldErrors.password ? 'password-error' : undefined}
                  className={`${inputClass(!!(touched.password && fieldErrors.password))} pr-11`}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  aria-pressed={show}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                >
                  {show ? (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
              {touched.password && fieldErrors.password && (
                <p id="password-error" className="mt-1 text-sm text-danger">{fieldErrors.password}</p>
              )}
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={keep}
                  onChange={(e) => setKeep(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 accent-primary"
                />
                Keep me signed in
              </label>
              <button
                type="button"
                onClick={() => setForgot((f) => !f)}
                aria-expanded={forgot}
                className="text-sm font-medium text-primary hover:underline"
              >
                Forgot password?
              </button>
            </div>
            {forgot && (
              <p className="text-xs text-gray-500 dark:text-gray-400" role="status">
                Contact your administrator to reset your password.
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || hasErrors}
              className="w-full rounded-xl bg-gradient-to-r from-orange-400 to-orange-500 py-3.5 text-lg font-semibold text-gray-900 transition hover:from-orange-500 hover:to-orange-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
            Access is invite-only. Contact your administrator for an account.
          </p>
        </div>
      </div>
    </div>
  );
}
