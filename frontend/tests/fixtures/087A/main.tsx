import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { CallHarness } from './CallHarness';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <CallHarness />
    </React.StrictMode>,
  );
}
