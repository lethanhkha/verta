export type EngineMode = 'tauri-native' | 'local-agent' | 'cloud';

export interface HealthInfo {
  status: string;
  service?: string;
  engine?: string;
  version?: string;
}

export interface UsageInfo {
  authenticated: boolean;
  display_name: string;
  email?: string | null;
  plan_tier: string;
  daily_used: number;
  daily_limit: number;
  max_file_mb: number;
  cloud_enforced: boolean;
  pro_available: boolean;
}

export interface RuntimeStatus {
  mode: EngineMode;
  label: string;
  health: HealthInfo | null;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

async function fetchWithTimeout(url: string, timeoutMs = 1200): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, credentials: 'include' });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function detectRuntime(): Promise<RuntimeStatus> {
  if (typeof window !== 'undefined' && window.__TAURI_INTERNALS__) {
    return {
      mode: 'tauri-native',
      label: 'Local Desktop Engine',
      health: { status: 'ok', engine: 'verta-desktop-rust' },
    };
  }

  try {
    const localRes = await fetchWithTimeout('http://127.0.0.1:8088/api/health', 1200);
    if (localRes.ok) {
      const health = (await localRes.json()) as HealthInfo;
      if (health?.status === 'ok') {
        const isLocalHost =
          window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
        return {
          mode: isLocalHost ? 'local-agent' : 'local-agent',
          label: 'Local Engine Connected',
          health,
        };
      }
    }
  } catch {
    // Local agent unavailable; fall back to Cloud API
  }

  try {
    const cloudRes = await fetchWithTimeout('/api/health', 3000);
    if (cloudRes.ok) {
      const health = (await cloudRes.json()) as HealthInfo;
      return {
        mode: 'cloud',
        label: 'Cloud Mode',
        health,
      };
    }
  } catch {
    // Ignore network error for shell status display
  }

  return {
    mode: 'cloud',
    label: 'Cloud Mode (Offline)',
    health: null,
  };
}

export async function fetchUsage(): Promise<UsageInfo | null> {
  try {
    const res = await fetch('/api/me/usage', { credentials: 'include' });
    if (!res.ok) return null;
    return (await res.json()) as UsageInfo;
  } catch {
    return null;
  }
}
