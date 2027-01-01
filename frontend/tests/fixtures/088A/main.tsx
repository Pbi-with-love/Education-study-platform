import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { HallFixture } from './HallFixture';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <HallFixture />
    </React.StrictMode>,
  );
}
