import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import { AvatarEditorFixture } from './AvatarEditorFixture';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <AvatarEditorFixture />
    </React.StrictMode>,
  );
}
