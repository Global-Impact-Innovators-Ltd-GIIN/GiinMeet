// Parity Wave K, New 43: the online status hook.
//
// Listens to the browser online/offline events plus the
// failed-request signal in src/utils/offline.ts, so a connection
// that drops without an offline event still shows the offline
// state. Kept in its own file because src/utils/offline.ts must
// stay hook-free: supabaseClient.ts imports it, and supabaseClient
// is also imported by server API routes.
import { useEffect, useState } from 'react';
import { isOnlineNow } from '../utils/offline';

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() => isOnlineNow());
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('giinmeet:request-failed', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('giinmeet:request-failed', goOffline);
    };
  }, []);
  return online;
}
