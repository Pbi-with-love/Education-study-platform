import React from 'react';
import { useMatch } from 'react-router';
import { AppProviders } from './app/providers';
import { AppRouter } from './app/router';
import { SessionProvider } from './app/session';
import SharedAchievements from './pages/SharedAchievements';

function AppEntry() {
  const match = useMatch('/share/:code');
  if (match?.params.code) return <SharedAchievements code={match.params.code} />;
  return (
    <SessionProvider>
      <AppRouter />
    </SessionProvider>
  );
}

const App: React.FC = () => (
  <AppProviders>
    <AppEntry />
  </AppProviders>
);

export default App;
