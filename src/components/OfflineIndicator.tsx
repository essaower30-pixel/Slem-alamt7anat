import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

interface OfflineIndicatorProps {
  pendingSyncCount?: number;
  isSyncing?: boolean;
  justSyncedCount?: number;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  pendingSyncCount = 0,
  isSyncing = false,
  justSyncedCount = 0,
}) => {
  const isOnline = useOnlineStatus();

  if (!isOnline) {
    return (
      <div
        role="status"
        className="fixed bottom-16 left-3 right-3 sm:left-4 sm:right-auto z-40 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg border border-amber-500"
      >
        <WifiOff className="w-4 h-4 shrink-0" />
        <span>
          الوضع المحلي (بدون إنترنت) — التطبيق يعمل وتُحفظ بياناتك على الجهاز
          {pendingSyncCount > 0 ? ` (${pendingSyncCount} بانتظار المزامنة)` : ''}
        </span>
      </div>
    );
  }

  if (isSyncing) {
    return (
      <div
        role="status"
        className="fixed bottom-16 left-4 z-40 flex items-center gap-2 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
      >
        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
        <span>جارٍ مزامنة البيانات المحفوظة...</span>
      </div>
    );
  }

  if (justSyncedCount > 0) {
    return (
      <div
        role="status"
        className="fixed bottom-16 left-4 z-40 flex items-center gap-2 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>تمت مزامنة {justSyncedCount} تعديل محفوظ أوفلاين بنجاح</span>
      </div>
    );
  }

  return null;
};
