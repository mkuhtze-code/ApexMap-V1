import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useOfflineQueue } from '../hooks/useOfflineQueue';
import { clearSaveError, syncOfflineQueue } from '../lib/offlineQueue';

function listLabels(labels: string[]): string {
  if (labels.length <= 2) return labels.join(' · ');
  return `${labels.slice(0, 2).join(' · ')} +${labels.length - 2} more`;
}

/**
 * Plain top banner for connection state and the sync queue.
 * It never hides a failed save.
 */
export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { items, saveError } = useOfflineQueue();
  const [syncing, setSyncing] = useState(false);
  const wasOnlineRef = useRef(isOnline);

  const runSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await syncOfflineQueue();
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    const becameOnline = isOnline && !wasOnlineRef.current;
    wasOnlineRef.current = isOnline;
    if (isOnline && (becameOnline || items.length > 0)) {
      void runSync();
    }
    // Only react to connection changes. Retrying failed online saves is a
    // button action, not a silent loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  const pending = items.filter((item) => item.status === 'pending');
  const failed = items.filter((item) => item.status === 'failed');
  const waitingCount = pending.length + failed.length;

  if (isOnline && waitingCount === 0 && !saveError) return null;

  const labels = listLabels(items.map((item) => item.label));
  const firstFailure = failed[0]?.lastError;
  const isFailureTone = isOnline && (failed.length > 0 || Boolean(saveError));
  const toneClass = isFailureTone
    ? 'border-red-700 bg-red-600 text-white'
    : isOnline
    ? 'border-sky-700 bg-sky-600 text-white'
    : 'border-amber-300 bg-amber-400 text-slate-950';

  let headline = '';
  let detail = '';

  if (!isOnline) {
    headline = 'No connection. Working offline.';
    if (waitingCount > 0) {
      detail =
        failed.length > 0
          ? `${waitingCount} change${waitingCount === 1 ? '' : 's'} waiting. ${failed.length} failed last time.`
          : `${waitingCount} change${waitingCount === 1 ? '' : 's'} waiting to sync.`;
    } else {
      detail = 'Changes save on this device.';
    }
  } else if (syncing) {
    headline = `Back online. Syncing ${items.length} change${items.length === 1 ? '' : 's'}…`;
    detail = labels;
  } else if (failed.length > 0) {
    headline = `${failed.length} change${failed.length === 1 ? '' : 's'} not synced.`;
    detail = labels ? `${labels} — ${firstFailure || 'Could not sync.'}` : firstFailure || 'Could not sync.';
  } else if (items.length > 0) {
    headline = `${items.length} change${items.length === 1 ? '' : 's'} waiting to sync.`;
    detail = labels;
  }

  return (
    <div
      role={isFailureTone || saveError ? 'alert' : 'status'}
      aria-live="polite"
      className={`sticky top-0 z-[80] w-full shrink-0 border-b px-3 py-2 text-xs shadow-sm ${toneClass}`}
    >
      <div className="flex items-start gap-2">
        {isFailureTone || saveError ? (
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        ) : !isOnline ? (
          <WifiOff aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <RefreshCw
            aria-hidden="true"
            className={`mt-0.5 h-4 w-4 shrink-0 ${syncing ? 'animate-spin' : ''}`}
          />
        )}

        <div className="min-w-0 flex-1">
          {headline && <div className="font-semibold leading-snug">{headline}</div>}
          {detail && isOnline && failed.length > 0 && !syncing ? (
            <div className="mt-0.5 break-words font-medium leading-snug">{detail}</div>
          ) : null}
          {detail && !(isOnline && failed.length > 0 && !syncing) ? (
            <div className="mt-0.5 break-words leading-snug opacity-90">{detail}</div>
          ) : null}
          {!isOnline && labels ? (
            <div className="mt-0.5 break-words leading-snug opacity-90">{labels}</div>
          ) : null}
          {saveError && (
            <div className="mt-1 break-words font-semibold leading-snug">
              Save failed: {saveError.message}
            </div>
          )}
        </div>

        {isOnline && !syncing && waitingCount > 0 && (
          <button
            type="button"
            onClick={() => void runSync()}
            className={`flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${
              isFailureTone
                ? 'border-white/40 bg-white/10 hover:bg-white/20'
                : 'border-white/40 bg-white/10 hover:bg-white/20'
            }`}
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        )}

        {saveError && (
          <button
            type="button"
            onClick={() => clearSaveError()}
            aria-label="Dismiss save error"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-current/30 hover:bg-white/10"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
};
