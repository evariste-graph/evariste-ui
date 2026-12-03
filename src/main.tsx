/**
 * React entrypoint for Évariste UI.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import App from './App';
import { checkServerDeployReload, handleVitePreloadError } from './deployReload';
import { BASENAME } from './routes';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', handleVitePreloadError);
  void checkServerDeployReload();
  window.setInterval(() => {
    void checkServerDeployReload();
  }, 20_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkServerDeployReload();
    }
  });
}

const container = document.getElementById('root');
if (!container) {
  throw new Error('index.html is missing <div id="root">');
}

createRoot(container).render(
  <React.StrictMode>
    <BrowserRouter basename={BASENAME}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
