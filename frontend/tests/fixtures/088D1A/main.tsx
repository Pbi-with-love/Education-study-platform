import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { HallStageFixture } from './HallStageFixture';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <HallStageFixture />
    </React.StrictMode>,
  );
}
