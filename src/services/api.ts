import { PlaneIssue, PlaneMember, PlaneModule, PlaneCycle } from '../data/planeData';

const env = (import.meta as any).env ?? {};
const API_BASE_URL = env.VITE_API_URL || 'http://localhost:3001/api';
const API_KEY: string = env.VITE_API_KEY || '';

/**
 * Why a result type instead of `T | null`:
 *
 * The old fetcher collapsed every failure into `null`, so callers could not tell
 * "the network is down, keep the cache" apart from "the server rejected this
 * write". Mutations therefore reported success for writes that never landed.
 */
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'offline'; error: string }
  | { ok: false; reason: 'server'; status: number; error: string };

export type ApiFailure = Extract<ApiResult<unknown>, { ok: false }>;

/** Human-readable reason for a failed call, for toasts and banners. */
export function describeFailure(failure: ApiFailure): string {
  return failure.reason === 'offline'
    ? 'Cannot reach the server. Check that the backend is running.'
    : failure.error;
}

async function request<T>(url: string, options?: RequestInit): Promise<ApiResult<T>> {
  let res: Response;

  try {
    res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(API_KEY ? { 'x-api-key': API_KEY } : {}),
        ...options?.headers
      }
    });
  } catch (error) {
    // fetch only rejects on a genuine network/CORS failure.
    return { ok: false, reason: 'offline', error: (error as Error).message };
  }

  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    // Non-JSON response (proxy error page, empty 204, ...).
  }

  if (!res.ok) {
    return {
      ok: false,
      reason: 'server',
      status: res.status,
      error: payload?.error || `HTTP ${res.status}: ${res.statusText}`
    };
  }

  return { ok: true, data: (payload?.data ?? payload) as T };
}

export const api = {
  // Healthcheck
  checkHealth: () =>
    request<{ status: string; stats: any }>(`${API_BASE_URL}/health`),

  // Issues
  getIssues: () => request<PlaneIssue[]>(`${API_BASE_URL}/issues`),

  createIssue: (issue: Partial<PlaneIssue>) =>
    request<PlaneIssue>(`${API_BASE_URL}/issues`, { method: 'POST', body: JSON.stringify(issue) }),

  updateIssue: (id: string, updates: Partial<PlaneIssue>) =>
    request<PlaneIssue>(`${API_BASE_URL}/issues/${id}`, { method: 'PATCH', body: JSON.stringify(updates) }),

  deleteIssue: (id: string) =>
    request<{ success: boolean }>(`${API_BASE_URL}/issues/${id}`, { method: 'DELETE' }),

  // Members
  getMembers: () => request<PlaneMember[]>(`${API_BASE_URL}/members`),

  createMember: (member: Partial<PlaneMember>) =>
    request<PlaneMember>(`${API_BASE_URL}/members`, { method: 'POST', body: JSON.stringify(member) }),

  updateMember: (id: string, updates: Partial<PlaneMember>) =>
    request<PlaneMember>(`${API_BASE_URL}/members/${id}`, { method: 'PATCH', body: JSON.stringify(updates) }),

  deleteMember: (id: string) =>
    request<{ success: boolean }>(`${API_BASE_URL}/members/${id}`, { method: 'DELETE' }),

  // Modules
  getModules: () => request<PlaneModule[]>(`${API_BASE_URL}/modules`),

  createModule: (mod: Partial<PlaneModule>) =>
    request<PlaneModule>(`${API_BASE_URL}/modules`, { method: 'POST', body: JSON.stringify(mod) }),

  updateModule: (id: string, updates: Partial<PlaneModule>) =>
    request<PlaneModule>(`${API_BASE_URL}/modules/${id}`, { method: 'PATCH', body: JSON.stringify(updates) }),

  /** Pass reassignTo to move dependent issues; without it the server refuses (409). */
  deleteModule: (id: string, reassignTo?: string) =>
    request<{ success: boolean }>(
      `${API_BASE_URL}/modules/${id}${reassignTo ? `?reassignTo=${encodeURIComponent(reassignTo)}` : ''}`,
      { method: 'DELETE' }
    ),

  // Cycles
  getCycles: () => request<PlaneCycle[]>(`${API_BASE_URL}/cycles`),

  createCycle: (cycle: Partial<PlaneCycle>) =>
    request<PlaneCycle>(`${API_BASE_URL}/cycles`, { method: 'POST', body: JSON.stringify(cycle) }),

  updateCycle: (id: string, updates: Partial<PlaneCycle>) =>
    request<PlaneCycle>(`${API_BASE_URL}/cycles/${id}`, { method: 'PATCH', body: JSON.stringify(updates) }),

  deleteCycle: (id: string, reassignTo?: string) =>
    request<{ success: boolean }>(
      `${API_BASE_URL}/cycles/${id}${reassignTo ? `?reassignTo=${encodeURIComponent(reassignTo)}` : ''}`,
      { method: 'DELETE' }
    )
};
