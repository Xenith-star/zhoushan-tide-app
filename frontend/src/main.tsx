import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { applyFontSizeScale, loadFontSizeScale } from './services/storage';

// Apply persisted font-size scale immediately before first paint
applyFontSizeScale(loadFontSizeScale());

// Register PWA Service Worker on web (skip inside native Capacitor WebView)
const isNativeCapacitor = Boolean(
  (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
);
if ('serviceWorker' in navigator && !isNativeCapacitor && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore SW registration failure on unsupported/insecure contexts
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
