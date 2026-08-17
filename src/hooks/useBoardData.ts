import { useCallback, useEffect, useRef, useState } from 'react';
import { PlaneIssue, PlaneMember, PlaneModule, PlaneCycle } from '../data/planeData';
import { api, describeFailure, type ApiFailure } from '../services/api';

/**
 * Owns board data and its sync lifecycle.
 *
 * The server is authoritative whenever it is reachable. localStorage is only an
 * offline cache — it is never allowed to win over a successful response, and it
 * carries a timestamp so the UI can tell the user how stale the view is.
 */

const CACHE_KEY = 'plane_board_cache_v5';

/** Superseded per-collection keys from the previous scheme. */
const LEGACY_KEYS = [
  'plane_real_issues_v4',
  'plane_real_members_v4',
  'plane_real_modules_v4',
  'plane_real_cycles_v4'
];

export type SyncStatus = 'loading' | 'live' | 'offline';

export interface BoardData {
  issues: PlaneIssue[];
  members: PlaneMember[];
  modules: PlaneModule[];
  cycles: PlaneCycle[];
}

interface CachedBoard extends BoardData {
  lastSyncedAt: string | null;
}

const EMPTY: BoardData = { issues: [], members: [], modules: [], cycles: [] };

function readCache(): CachedBoard {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        issues: parsed.issues ?? [],
        members: parsed.members ?? [],
        modules: parsed.modules ?? [],
        cycles: parsed.cycles ?? [],
        lastSyncedAt: parsed.lastSyncedAt ?? null
      };
    }
  } catch {
    // Corrupt cache is not worth surfacing — the server refill handles it.
  }
  return { ...EMPTY, lastSyncedAt: null };
}

function writeCache(data: BoardData, lastSyncedAt: string | null) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...data, lastSyncedAt }));
  } catch {
    // Quota or private-mode failures must not break the app.
  }
}

export function useBoardData() {
  const initial = useRef(readCache()).current;

  const [data, setData] = useState<BoardData>({
    issues: initial.issues,
    members: initial.members,
    modules: initial.modules,
    cycles: initial.cycles
  });
  const [status, setStatus] = useState<SyncStatus>('loading');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(initial.lastSyncedAt);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Drop the pre-v5 keys so they cannot be mistaken for live data later.
  useEffect(() => {
    LEGACY_KEYS.forEach(key => localStorage.removeItem(key));
  }, []);

  const sync = useCallback(async () => {
    setStatus(current => (current === 'live' ? 'live' : 'loading'));

    const [issues, members, modules, cycles] = await Promise.all([
      api.getIssues(), api.getMembers(), api.getModules(), api.getCycles()
    ]);

    const failure = [issues, members, modules, cycles].find(r => !r.ok) as ApiFailure | undefined;

    if (failure) {
      setStatus('offline');
      setSyncError(describeFailure(failure));
      return;
    }

    // Every request succeeded: adopt the server's answer wholesale, including
    // empty collections. The old `.length > 0` guards meant a genuinely empty
    // server could never clear a stale cache.
    const fresh: BoardData = {
      issues: (issues as { data: PlaneIssue[] }).data,
      members: (members as { data: PlaneMember[] }).data,
      modules: (modules as { data: PlaneModule[] }).data,
      cycles: (cycles as { data: PlaneCycle[] }).data
    };
    const now = new Date().toISOString();

    setData(fresh);
    setLastSyncedAt(now);
    setSyncError(null);
    setStatus('live');
    writeCache(fresh, now);
  }, []);

  useEffect(() => {
    void sync();
  }, [sync]);

  /**
   * Applies an optimistic local change and returns a rollback function. The
   * cache is refreshed on both paths so it always mirrors what is on screen.
   */
  const applyOptimistic = useCallback((update: (current: BoardData) => BoardData) => {
    let previous: BoardData;
    setData(current => {
      previous = current;
      const next = update(current);
      writeCache(next, lastSyncedAt);
      return next;
    });
    return () => {
      setData(() => {
        writeCache(previous, lastSyncedAt);
        return previous;
      });
    };
  }, [lastSyncedAt]);

  return { data, setData, status, lastSyncedAt, syncError, sync, applyOptimistic };
}
