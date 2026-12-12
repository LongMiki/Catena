import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { useCatenaStore } from './store/useCatenaStore';
import { registerServiceWorker } from './pwa/register';
import './styles/tokens.css';
import './styles/editorial.css';

// Dev-only handle for the vector UI benchmark; never exposed in production.
if (import.meta.env.DEV) {
  (window as unknown as { __CATENA_STORE__: typeof useCatenaStore }).__CATENA_STORE__ = useCatenaStore;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

registerServiceWorker();
