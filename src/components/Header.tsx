import { LogOut, User as UserIcon } from 'lucide-react';
import type { User } from '../shared/types';
import { Link, useRouter } from '../lib/router';

export function Header({
  user,
  onLogout,
}: {
  user: User | null;
  onLogout: () => void;
}) {
  const { path } = useRouter();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-13 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single wordmark */}
        <Link
          to="/"
          className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
        >
          Krikbuzz Live
        </Link>

        {/* Zone 2: Concise single-line nav links */}
        <nav
          aria-label="Primary"
          className="hidden sm:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <Link
            to="/"
            ariaCurrent={path === '/' ? 'page' : undefined}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-950 ${
              path === '/' ? 'text-slate-950 underline decoration-emerald-700 decoration-2 underline-offset-8' : ''
            }`}
          >
            Matches
          </Link>
          <Link
            to="/match/demo"
            ariaCurrent={path.startsWith('/match/') ? 'page' : undefined}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-950 ${
              path.startsWith('/match/')
                ? 'text-slate-950 underline decoration-emerald-700 decoration-2 underline-offset-8'
                : ''
            }`}
          >
            Live Match
          </Link>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              aria-label={`Sign out ${user.name}`}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              <UserIcon className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span className="max-w-[100px] truncate">{user.name}</span>
              <LogOut className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            </button>
          ) : (
            <Link
              to="/login"
              className="inline-flex min-h-[40px] items-center rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
