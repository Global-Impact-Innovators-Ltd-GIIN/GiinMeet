// Parity Wave K, New 43: the offline indicator.
//
// A banner plus header state when the connection drops, shown at the
// top of the app (mounted in App.tsx). It uses the browser
// online/offline events plus the failed-request signal in
// src/utils/offline.ts. Tapping it opens the Offline mode screen,
// where the user sees what is saved on this device and what is
// waiting to send. Nothing renders while online.
import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { t } from '../i18n';

interface OfflineBannerProps {
  onOpenOffline: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ onOpenOffline }) => {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        backgroundColor: '#FEF3C7',
        color: '#92400E',
        border: '1px solid #FCD34D',
        borderRadius: 'var(--radius-md)',
        padding: '0.6rem 1rem',
        marginBottom: '1.25rem',
        fontSize: '0.9rem',
        fontWeight: 600,
        lineHeight: 1.5,
      }}
    >
      <WifiOff size={17} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1 }}>{t('offline.banner')}</span>
      <button
        type="button"
        onClick={onOpenOffline}
        style={{
          background: 'none',
          border: '1px solid #92400E',
          borderRadius: 'var(--radius-sm)',
          color: '#92400E',
          fontSize: '0.8rem',
          fontWeight: 700,
          padding: '0.3rem 0.75rem',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        {t('offline.banner_open')}
      </button>
    </div>
  );
};
