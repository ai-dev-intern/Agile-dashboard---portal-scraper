import React from 'react';
import { AlertTriangle, RefreshCw, Loader2 } from 'lucide-react';
import type { SyncStatus } from '../hooks/useBoardData';

interface SyncBannerProps {
  status: SyncStatus;
  lastSyncedAt: string | null;
  syncError: string | null;
  onRetry: () => void;
}

/** "2 minutes ago" / "just now" — avoids pulling in a date library. */
function timeAgo(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * Shown only when the board is not live. A silent fallback to cached data was
 * the original bug: stale rows rendered exactly like fresh ones.
 */
export default function SyncBanner({ status, lastSyncedAt, syncError, onRetry }: SyncBannerProps) {
  if (status === 'live') return null;

  if (status === 'loading' && !lastSyncedAt) {
    return (
      <div className="sync-banner sync-banner-loading" role="status">
        <Loader2 size={14} className="sync-spin" />
        <span>Loading board from server…</span>
      </div>
    );
  }

  if (status === 'loading') return null;

  return (
    <div className="sync-banner sync-banner-offline" role="alert">
      <AlertTriangle size={14} />
      <span>
        <strong>Offline</strong>
        {lastSyncedAt
          ? <> — showing cached data from {timeAgo(lastSyncedAt)}. Changes will not be saved.</>
          : <> — no cached data available.</>}
        {syncError ? <span className="sync-banner-detail"> ({syncError})</span> : null}
      </span>
      <button type="button" className="sync-banner-retry" onClick={onRetry} aria-label="Retry connecting to the server">
        <RefreshCw size={12} /> Retry
      </button>
    </div>
  );
}
