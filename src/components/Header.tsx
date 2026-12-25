import { LogOut, Moon, Sun, User as UserIcon } from 'lucide-react';
import type { User } from '../shared/types';
import { Link, useRouter } from '../lib/router';
import { useTheme } from '../lib/theme';
import { PWAInstallButton } from './PWAInstallButton';

export function Header({
  user,
  onLogout,
}: {
  user: User | null;
  onLogout: () => void;
}) {
  const { path } = useRouter();
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === 'light';

  return (
    <header className="sticky top-0 z-40 glass-header">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single wordmark */}
        <Link
          to="/"
          className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-normal text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          Krikbuzz Live
        </Link>

        {/* Zone 2: Concise single-line nav links */}
        <nav
          aria-label="Primary"
          className="hidden sm:flex items-center gap-6 text-sm font-medium text-slate-300"
        >
          <Link
            to="/"
            ariaCurrent={path === '/' ? 'page' : undefined}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-white ${
              path === '/' ? 'text-white underline decoration-emerald-400 decoration-2 underline-offset-8' : ''
            }`}
          >
            Matches
          </Link>
          <Link
            to="/match/demo"
            ariaCurrent={path.startsWith('/match/') ? 'page' : undefined}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-white ${
              path.startsWith('/match/')
                ? 'text-white underline decoration-emerald-400 decoration-2 underline-offset-8'
                : ''
            }`}
          >
            Live Match
          </Link>
        </nav>

        {/* Zone 3: Install + Theme toggle + primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isLight ? 'Switch to dark theme' : 'Switch to light theme'}
            title={isLight ? 'Switch to dark theme' : 'Switch to light theme'}
            aria-pressed={isLight}
            className="skeuo-btn-secondary theme-toggle-btn inline-flex h-10 w-10 items-center justify-center shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            {isLight ? (
              <Moon className="h-[18px] w-[18px] text-slate-700" aria-hidden="true" />
            ) : (
              <Sun className="h-[18px] w-[18px] text-amber-300" aria-hidden="true" />
            )}
          </button>

          {user ? (
            <button
              type="button"
              onClick={onLogout}
              aria-label={`Sign out ${user.name}`}
              className="skeuo-btn-secondary inline-flex min-h-[40px] items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              <UserIcon className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span className="max-w-[100px] truncate">{user.name}</span>
              <LogOut className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            </button>
          ) : (
            <Link
              to="/login"
              className="skeuo-btn-primary inline-flex min-h-[40px] items-center px-4 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
