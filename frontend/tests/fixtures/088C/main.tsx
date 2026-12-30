import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { HallOverlayHarness } from './HallOverlayHarness';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <HallOverlayHarness />
    </React.StrictMode>,
  );
}
