import { useEffect, useState } from 'react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    let active = true;

    const verifyConnectivity = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        if (active) setIsOnline(true);
        return;
      }
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (active) setIsOnline(res.ok);
      } catch {
        if (active) setIsOnline(false);
      }
    };

    void verifyConnectivity();

    const handleOnline = () => {
      if (active) setIsOnline(true);
    };
    const handleOffline = () => {
      void verifyConnectivity();
    };
    const handleFocus = () => {
      void verifyConnectivity();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocus);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  return isOnline;
}

interface OfflineIndicatorProps {
  pendingSyncCount?: number;
  isSyncing?: boolean;
  justSyncedCount?: number;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = () => {
  // Silent background persistence without intrusive floating offline/telemetry popups
  return null;
};
