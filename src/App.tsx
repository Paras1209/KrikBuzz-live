import { useState } from 'react';
import type { User } from './shared/types';
import { setAuthToken } from './lib/api';
import { RouterProvider, useRouter } from './lib/router';
import { ThemeProvider } from './lib/theme';
import { Header } from './components/Header';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthPage } from './pages/AuthPage';
import { MatchListPage } from './pages/MatchListPage';
import { MatchPage } from './pages/MatchPage';

function AppShell() {
  const { path, navigate } = useRouter();
  const [user, setUser] = useState<User | null>(null);

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    navigate('/');
  }

  let view: React.ReactNode;
  if (path === '/login') {
    view = <AuthPage mode="login" onAuthenticated={setUser} />;
  } else if (path === '/signup') {
    view = <AuthPage mode="signup" onAuthenticated={setUser} />;
  } else if (path.startsWith('/match/')) {
    const matchId = decodeURIComponent(path.slice('/match/'.length).split('?')[0]) || 'demo';
    view = <MatchPage matchId={matchId} user={user} />;
  } else {
    view = <MatchListPage />;
  }

  return (
    <div className="min-h-screen bg-transparent">
      <Header user={user} onLogout={handleLogout} />
      {view}
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <RouterProvider>
        <AppShell />
      </RouterProvider>
    </ThemeProvider>
  );
}
