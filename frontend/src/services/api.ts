import type {
  CalendarResponse,
  DashboardResponse,
  HealthResponse,
  PresetSpotsResponse,
  SpotAdviceRequest,
  SpotAdviceResponse,
  StationsResponse,
} from '../types/api';
import { loadApiBaseUrl, loadQWeatherConfig } from './storage';

function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = loadApiBaseUrl();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export class ApiRequestError extends Error {
  status?: number;
  isNetworkError: boolean;

  constructor(message: string, options?: { status?: number; isNetworkError?: boolean }) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = options?.status;
    this.isNetworkError = Boolean(options?.isNetworkError);
  }
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extra,
  };
  const { apiKey, apiHost } = loadQWeatherConfig();
  if (apiKey) {
    headers['X-QWeather-Key'] = apiKey;
  }
  if (apiHost) {
    headers['X-QWeather-Host'] = apiHost;
  }
  return headers;
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const { method = 'GET', body, timeoutMs = 10000, signal } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      window.clearTimeout(timer);
      throw new ApiRequestError('请求已取消', { isNetworkError: false });
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(resolveApiUrl(path), {
      method,
      headers: buildHeaders(body !== undefined ? { 'Content-Type': 'application/json' } : undefined),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson && typeof errJson.error === 'string') {
          detail = errJson.error;
        } else if (errJson && typeof errJson.message === 'string') {
          detail = errJson.message;
        }
      } catch {
        // Ignore non-JSON error body
      }
      throw new ApiRequestError(`接口请求失败（${detail}）`, {
        status: res.status,
        isNetworkError: false,
      });
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiRequestError('请求超时或后端服务未响应', { isNetworkError: true });
    }
    throw new ApiRequestError('无法连接到后端服务，请确认后端已启动或检查网络连接', {
      isNetworkError: true,
    });
  } finally {
    window.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export const apiClient = {
  getHealth(signal?: AbortSignal): Promise<HealthResponse> {
    return requestJson<HealthResponse>('/api/health', { timeoutMs: 6000, signal });
  },

  getStations(signal?: AbortSignal): Promise<StationsResponse> {
    return requestJson<StationsResponse>('/api/stations', { timeoutMs: 8000, signal });
  },

  getDashboard(station: string, date: string, signal?: AbortSignal): Promise<DashboardResponse> {
    const qs = new URLSearchParams({ station, date }).toString();
    return requestJson<DashboardResponse>(`/api/dashboard?${qs}`, { timeoutMs: 12000, signal });
  },

  getCalendar(station: string, month: string, signal?: AbortSignal): Promise<CalendarResponse> {
    const qs = new URLSearchParams({ station, month }).toString();
    return requestJson<CalendarResponse>(`/api/calendar?${qs}`, { timeoutMs: 10000, signal });
  },

  getPresetSpots(signal?: AbortSignal): Promise<PresetSpotsResponse> {
    return requestJson<PresetSpotsResponse>('/api/spots/presets', { timeoutMs: 8000, signal });
  },

  getSpotAdvice(payload: SpotAdviceRequest, signal?: AbortSignal): Promise<SpotAdviceResponse> {
    return requestJson<SpotAdviceResponse>('/api/advice/spot', {
      method: 'POST',
      body: payload,
      timeoutMs: 12000,
      signal,
    });
  },
};
