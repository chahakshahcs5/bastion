import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './ui/ErrorBoundary.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  if ('caches' in window) {
    void window.caches.delete('bastion-game-assets-v1').catch(() => {
      // Ignore CacheStorage errors in restricted sandboxes
    });
  }
  if ('serviceWorker' in navigator) {
    registerSW({
      immediate: true,
      onRegisterError() {
        // Gracefully ignore SW registration failures in restricted sandbox iframes
      },
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
