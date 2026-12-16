import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

function showFatalOverlay(title: string, detail: string) {
  try {
    const existing = document.getElementById('sonicwave-fatal-overlay');
    if (existing) {
      existing.innerText += `\n\n${title}: ${detail}`;
      return;
    }
    const box = document.createElement('div');
    box.id = 'sonicwave-fatal-overlay';
    box.style.cssText =
      'position:fixed;inset:0;z-index:999999;background:#09090b;color:#f87171;padding:20px;font-family:monospace;font-size:12px;overflow:auto;white-space:pre-wrap;word-break:break-word;';
    box.innerText = `SonicWave Startup Error:\n${title}\n\n${detail}`;
    document.body.appendChild(box);
  } catch {}
}

window.addEventListener('error', (event) => {
  showFatalOverlay(
    event.message || 'Uncaught Error',
    `${event.filename || ''}:${event.lineno || ''}:${event.colno || ''}\n${event.error?.stack || ''}`
  );
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  showFatalOverlay(
    'Unhandled Promise Rejection',
    reason instanceof Error ? `${reason.message}\n${reason.stack || ''}` : String(reason)
  );
});

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null; componentStack: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null, componentStack: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.setState({ componentStack: info.componentStack || '' });
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#09090b',
            color: '#f87171',
            padding: '20px',
            fontFamily: 'monospace',
            fontSize: '12px',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {`SonicWave Render Crash:\n${this.state.error.message}\n\nComponent Tree:\n${this.state.componentStack}\n\nStack:\n${this.state.error.stack || ''}`}
        </div>
      );
    }
    return this.props.children;
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        registration.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
