import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { AuthProvider } from './contexts/AuthContext.tsx';
import { runSampleDataCleanupOnce } from './utils/sampleDataCleanup';
import './index.css';

// Remove known sample rows saved by earlier builds before the app reads them.
runSampleDataCleanupOnce();

// Tier 1 Google Maps Platform quota & auth failure listener
const triggerGmpQuotaEvent = () => {
  (window as unknown as { __gmpQuotaExceeded?: boolean }).__gmpQuotaExceeded = true;
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  triggerGmpQuotaEvent();
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    triggerGmpQuotaEvent();
  }
};

// Register PWA Service Worker for offline caching & standalone installability
registerSW({
  immediate: true,
  onOfflineReady() {
    console.info('Exact Roofing Engine ready for offline site operation.');
  }
});

createRoot(document.getElementById('root')!).render(
  <AuthProvider>
    <App />
  </AuthProvider>
);

