import type { FishingSpot, QWeatherConfig } from '../types/api';
import { DEFAULT_STATION_ID } from './constants';

export type FontSizeScale = 'sm' | 'md' | 'lg' | 'xl';

export interface FontSizeOption {
  id: FontSizeScale;
  label: string;
  percent: string;
  px: number;
}

export const FONT_SIZE_OPTIONS: FontSizeOption[] = [
  { id: 'sm', label: '标准', percent: '100%', px: 16 },
  { id: 'md', label: '偏大', percent: '112%', px: 18 },
  { id: 'lg', label: '大字', percent: '125%', px: 20 },
  { id: 'xl', label: '超大', percent: '138%', px: 22 },
];

const KEYS = {
  QWEATHER_KEY: 'zs_qweather_api_key',
  QWEATHER_HOST: 'zs_qweather_api_host',
  API_BASE_URL: 'zs_api_base_url_v1',
  CUSTOM_SPOTS: 'zs_custom_fishing_spots_v1',
  SELECTED_STATION: 'zs_selected_station_id',
  STATION_USER_SELECTED: 'zs_selected_station_user_set_v11',
  FONT_SIZE_SCALE: 'zs_font_size_scale_v13',
} as const;

export function loadApiBaseUrl(): string {
  try {
    const saved = (localStorage.getItem(KEYS.API_BASE_URL) ?? '').trim();
    if (saved) return saved.replace(/\/+$/, '');
  } catch {
    // Ignore storage errors
  }
  const envUrl = String(import.meta.env.VITE_API_BASE_URL ?? '').trim();
  return envUrl ? envUrl.replace(/\/+$/, '') : '';
}

export function saveApiBaseUrl(url: string): void {
  try {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (cleaned) {
      localStorage.setItem(KEYS.API_BASE_URL, cleaned);
    } else {
      localStorage.removeItem(KEYS.API_BASE_URL);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadFontSizeScale(): FontSizeScale {
  try {
    const saved = localStorage.getItem(KEYS.FONT_SIZE_SCALE);
    if (saved === 'sm' || saved === 'md' || saved === 'lg' || saved === 'xl') {
      return saved;
    }
    return 'sm';
  } catch {
    return 'sm';
  }
}

export function saveFontSizeScale(scale: FontSizeScale): void {
  try {
    localStorage.setItem(KEYS.FONT_SIZE_SCALE, scale);
  } catch {
    // Ignore storage errors
  }
}

export function applyFontSizeScale(scale: FontSizeScale): void {
  if (typeof document === 'undefined') return;
  const opt = FONT_SIZE_OPTIONS.find((o) => o.id === scale) ?? FONT_SIZE_OPTIONS[0];
  document.documentElement.style.fontSize = `${opt.px}px`;
}

export function loadQWeatherConfig(): QWeatherConfig {
  try {
    return {
      apiKey: (localStorage.getItem(KEYS.QWEATHER_KEY) ?? '').trim(),
      apiHost: (localStorage.getItem(KEYS.QWEATHER_HOST) ?? '').trim(),
    };
  } catch {
    return { apiKey: '', apiHost: '' };
  }
}

export function saveQWeatherConfig(config: QWeatherConfig): void {
  try {
    const key = config.apiKey.trim();
    const host = config.apiHost.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (key) {
      localStorage.setItem(KEYS.QWEATHER_KEY, key);
    } else {
      localStorage.removeItem(KEYS.QWEATHER_KEY);
    }
    if (host) {
      localStorage.setItem(KEYS.QWEATHER_HOST, host);
    } else {
      localStorage.removeItem(KEYS.QWEATHER_HOST);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearQWeatherConfig(): void {
  try {
    localStorage.removeItem(KEYS.QWEATHER_KEY);
    localStorage.removeItem(KEYS.QWEATHER_HOST);
  } catch {
    // Ignore
  }
}

/**
 * Default to Daishan Gaoting (`daishan`) unless the user has explicitly selected a station.
 */
export function loadSelectedStation(): string {
  try {
    const userSet = localStorage.getItem(KEYS.STATION_USER_SELECTED);
    if (!userSet) {
      return DEFAULT_STATION_ID;
    }
    return localStorage.getItem(KEYS.SELECTED_STATION) || DEFAULT_STATION_ID;
  } catch {
    return DEFAULT_STATION_ID;
  }
}

export function saveSelectedStation(stationId: string): void {
  try {
    localStorage.setItem(KEYS.SELECTED_STATION, stationId);
    localStorage.setItem(KEYS.STATION_USER_SELECTED, '1');
  } catch {
    // Ignore
  }
}

export function loadCustomSpots(): FishingSpot[] {
  try {
    const raw = localStorage.getItem(KEYS.CUSTOM_SPOTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is FishingSpot =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.lat === 'number' &&
          typeof item.lng === 'number' &&
          Number.isFinite(item.lat) &&
          Number.isFinite(item.lng)
      )
      .map((item) => ({
        ...item,
        methods: Array.isArray(item.methods) ? item.methods.map(String) : ['岸钓'],
        fishSpecies: Array.isArray(item.fishSpecies) ? item.fishSpecies.map(String) : [],
        notes: typeof item.notes === 'string' ? item.notes : '',
        isPreset: false,
      }));
  } catch {
    return [];
  }
}

export function saveCustomSpots(spots: FishingSpot[]): void {
  try {
    const sanitized = spots.map((s) => ({ ...s, isPreset: false }));
    localStorage.setItem(KEYS.CUSTOM_SPOTS, JSON.stringify(sanitized));
  } catch {
    // Ignore
  }
}

export interface SpotBackupPayload {
  version: number;
  exportedAt: string;
  app: string;
  spots: FishingSpot[];
}

export function exportCustomSpotsJson(spots: FishingSpot[]): string {
  const payload: SpotBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    app: 'zhoushan-tide-fishing',
    spots: spots.map((s) => ({ ...s, isPreset: false })),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedSpotsJson(rawText: string): {
  spots: FishingSpot[];
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawText);
    const list: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.spots)
        ? parsed.spots
        : [];
    if (!Array.isArray(list) || list.length === 0) {
      return { spots: [], error: 'JSON 中未找到有效的钓点数组（需要 spots 数组或钓点列表）' };
    }

    const valid: FishingSpot[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const lat = Number(obj.lat);
      const lng = Number(obj.lng);
      const name = typeof obj.name === 'string' ? obj.name.trim() : '';
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;

      const methods = Array.isArray(obj.methods)
        ? obj.methods.map((m) => String(m).trim()).filter(Boolean)
        : ['岸钓'];
      const fishSpecies = Array.isArray(obj.fishSpecies)
        ? obj.fishSpecies.map((f) => String(f).trim()).filter(Boolean)
        : [];

      valid.push({
        id:
          typeof obj.id === 'string' && obj.id.trim()
            ? obj.id.trim()
            : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        stationId: typeof obj.stationId === 'string' ? obj.stationId : undefined,
        lat: Math.round(lat * 100000) / 100000,
        lng: Math.round(lng * 100000) / 100000,
        terrain: typeof obj.terrain === 'string' ? obj.terrain : '自定义钓点',
        methods: methods.length > 0 ? methods : ['岸钓'],
        fishSpecies,
        notes: typeof obj.notes === 'string' ? obj.notes : '',
        isPreset: false,
        createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    if (valid.length === 0) {
      return { spots: [], error: '导入文件中没有符合格式要求（含名称和有效经纬度）的钓点' };
    }
    return { spots: valid };
  } catch {
    return { spots: [], error: 'JSON 格式解析失败，请确认文件为合法 JSON 备份' };
  }
}
