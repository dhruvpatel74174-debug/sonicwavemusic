import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Register Network-First Auto-Update Service Worker so installed PWAs & APKs
// always pick up new deployments automatically on open without reinstalling.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        // Check for updated SW immediately and whenever app returns to foreground
        registration.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => {});
          }
        });
      })
      .catch(() => {
        // Ignore registration errors in restricted iframe contexts
      });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
