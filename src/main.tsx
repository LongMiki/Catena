import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { useCatenaStore } from './store/useCatenaStore';
import { booleanContours, bounds, flattenDrawing } from './engines/vectorKernel';
import { registerServiceWorker } from './pwa/register';
import './styles/tokens.css';
import './styles/editorial.css';

// Dev/benchmark-only handle; production exposes it only with ?bench=1.
if (import.meta.env.DEV || new URLSearchParams(window.location.search).has('bench')) {
  (window as unknown as { __CATENA_STORE__: typeof useCatenaStore }).__CATENA_STORE__ = useCatenaStore;
  (window as unknown as { __CATENA_KERNEL__: unknown }).__CATENA_KERNEL__ = { booleanContours, bounds, flattenDrawing };
}

try{if(localStorage.getItem('catena.chrome')==='night')document.documentElement.dataset.chrome='night';}catch{/* optional */}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

registerServiceWorker();
