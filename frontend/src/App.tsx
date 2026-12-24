import React from 'react';
import { AppProviders } from './app/providers';
import { AppRouter } from './app/router';
import { SessionProvider } from './app/session';

const App: React.FC = () => (
  <AppProviders>
    <SessionProvider>
      <AppRouter />
    </SessionProvider>
  </AppProviders>
);

export default App;
