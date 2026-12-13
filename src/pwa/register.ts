/// <reference types="vite/client" />

let waitingWorker: ServiceWorker | null = null;

/**
 * Activate the waiting release and reload. Without this the browser keeps the
 * old bundle until every tab of the site is closed, which makes a fresh deploy
 * look like "the fix did nothing".
 */
export function applyUpdate() {
  const worker = waitingWorker;
  waitingWorker = null;
  if (!worker) {
    window.location.reload();
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  worker.postMessage({ type: 'SKIP_WAITING' });
}

export function registerServiceWorker() {
  if (import.meta.env.MODE === "desktop" || !import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return;
  const url = new URL('sw.js', document.baseURI);
  void navigator.serviceWorker.register(url).then((registration) => {
    const announce = () => {
      if (!navigator.serviceWorker.controller) return; // first install: nothing to compare against
      waitingWorker = registration.waiting;
      window.dispatchEvent(new CustomEvent('catena:update-ready'));
    };
    if (registration.waiting) announce();
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed') announce();
      });
    });
    void registration.update();
    // A tab that stays open for days would otherwise never notice a deployment.
    window.setInterval(() => { void registration.update(); }, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void registration.update();
    });
  }).catch((error: unknown) => {
    console.warn('Catena 无法启用离线应用缓存', error);
  });
}
