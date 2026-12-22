import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { User } from '../shared/types';
import { ApiClientError, api, setAuthToken } from '../lib/api';
import { Link, useRouter } from '../lib/router';

export function AuthPage({
  mode,
  onAuthenticated,
}: {
  mode: 'login' | 'signup';
  onAuthenticated: (user: User) => void;
}) {
  const { navigate } = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res =
        mode === 'signup'
          ? await api.signup({ name: name.trim(), email: email.trim(), password })
          : await api.login({ email: email.trim(), password });
      setAuthToken(res.token);
      onAuthenticated(res.user);
      navigate('/match/demo');
    } catch (err) {
      if (err instanceof ApiClientError) {
        const detail = err.details?.[0]?.issue;
        setError(detail ?? err.message);
      } else {
        setError('Authentication failed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-56px)] max-w-md flex-col justify-center px-4 py-10">
      <div className="glass-card p-7 sm:p-8">
        <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold tracking-normal text-white">
          {mode === 'signup' ? 'Create fan account' : 'Sign in to Krikbuzz Live'}
        </h1>
        <p className="mt-1.5 text-sm text-slate-300">
          {mode === 'signup'
            ? 'Join the live match to predict overs, chat with fans, and ask match questions.'
            : 'Access predictions, live fan chat, and grounded match Q&A.'}
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          {mode === 'signup' ? (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-200">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                autoComplete="name"
                maxLength={50}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Asha Sharma"
                className="skeuo-input mt-1.5 min-h-[44px] w-full px-3.5 text-sm"
              />
            </div>
          ) : null}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-200">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="skeuo-input mt-1.5 min-h-[44px] w-full px-3.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-200">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'signup' ? 8 : 1}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
              className="skeuo-input mt-1.5 min-h-[44px] w-full px-3.5 text-sm"
            />
          </div>

          {error ? (
            <p role="alert" className="glass-alert-error px-3.5 py-2.5 text-xs font-medium">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="skeuo-btn-primary flex min-h-[46px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {mode === 'signup' ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-400">
          {mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-emerald-400 hover:underline">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New to Krikbuzz Live?{' '}
              <Link to="/signup" className="font-semibold text-emerald-400 hover:underline">
                Create an account
              </Link>
            </>
          )}
        </p>
      </div>
    </main>
  );
}
