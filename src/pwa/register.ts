/// <reference types="vite/client" />

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return;
  const url = new URL('sw.js', document.baseURI);
  void navigator.serviceWorker.register(url).catch((error: unknown) => {
    console.warn('Catena 无法启用离线应用缓存', error);
  });
}
