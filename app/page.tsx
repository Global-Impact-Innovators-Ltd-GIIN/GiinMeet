"use client";

import React from 'react';
import dynamic from 'next/dynamic';

// Disable SSR for the main SPA page to prevent hydration mismatches on browser APIs (localStorage, navigator, window)
const App = dynamic(() => import('../src/App'), {
  ssr: false,
});

// Safari safety (2026-12-11): a render crash or a stale cached chunk
// must never leave a header with a blank page under it. Show a short
// recovery screen with one Reload button that clears the app cache.
class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { /* recovery screen below is the handling */ }
  reload = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch { /* reload anyway */ }
    window.location.reload();
  };
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', backgroundColor: '#0B1526', color: '#F1F5F9', fontFamily: 'system-ui, sans-serif', padding: '1.5rem', textAlign: 'center' }}>
        <div style={{ fontSize: '1.25rem', fontWeight: 800 }}>GiinMeet</div>
        <div style={{ fontSize: '0.95rem', color: '#B6C2D6' }}>Something did not load. Tap Reload.</div>
        <button onClick={() => void this.reload()} style={{ backgroundColor: '#FABD02', color: '#111827', border: 'none', borderRadius: '10px', padding: '0.8rem 1.6rem', fontSize: '1rem', fontWeight: 800, cursor: 'pointer' }}>Reload</button>
      </div>
    );
  }
}

export default function Home() {
  return (
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
}
