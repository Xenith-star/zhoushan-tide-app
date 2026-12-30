/**
 * 手机端免服务器直连引擎（Capacitor Native Standalone Engine）：
 * 直接复用 backend/src 的完整潮汐调和、舟山引航站实测基准校准、9 鱼种评分与钓点建议算法，
 * 通过 CapacitorHttp 从手机原生层直连 Open-Meteo / 和风天气 / 舟山引航站（无跨域、无需任何个人主机或中转服务器）。
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { setHttpTransport } from '@backend-engine/http.js';
import { cache } from '@backend-engine/cache.js';
import {
  DEFAULT_STATION_ID,
  distanceKm,
  findNearestStation,
  getStation,
  publicStations,
} from '@backend-engine/stations.js';
import { publicPresetSpots } from '@backend-engine/presets.js';
import {
  buildHourlyDetail,
  getCalendar,
  getDashboardData,
} from '@backend-engine/dataService.js';
import { buildFishing, buildSpotAdvice } from '@backend-engine/fishingEngine.js';
import { resetOfficialCache } from '@backend-engine/providers/zhoushanOfficial.js';
import { isValidDateStr, nowBeijingISO, round, todayBeijing } from '@backend-engine/time.js';
import type {
  CalendarResponse,
  DashboardResponse,
  HealthResponse,
  PresetSpotsResponse,
  SpotAdviceRequest,
  SpotAdviceResponse,
  StationsResponse,
} from '../types/api';
import { loadQWeatherConfig } from './storage';

const DISCLAIMER =
  '潮汐与海况数据仅供参考，不作为航海或下海安全依据，出钓前请以官方海洋预报及海事通告为准。';

let transportConfigured = false;

function ensureNativeHttpTransport(): void {
  if (transportConfigured) return;
  transportConfigured = true;

  if (!Capacitor.isNativePlatform()) {
    return;
  }

  setHttpTransport(async ({ url, headers, timeoutMs, responseType }) => {
    const cleanHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers || {})) {
      if (v != null && String(v).trim() !== '') {
        cleanHeaders[k] = String(v);
      }
    }

    const res = await CapacitorHttp.get({
      url,
      headers: cleanHeaders,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      responseType: responseType === 'text' ? 'text' : 'json',
      shouldEncodeUrlParams: false,
    });

    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }

    if (responseType === 'text') {
      return typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
    }

    if (typeof res.data === 'string') {
      return JSON.parse(res.data);
    }
    return res.data;
  });
}

function getLocalAuth(): { key: string | null; host: string | null } {
  const { apiKey, apiHost } = loadQWeatherConfig();
  return {
    key: apiKey || null,
    host: apiHost || null,
  };
}

export function clearStandaloneCache(): void {
  cache.clear();
  resetOfficialCache();
}

export const standaloneApiClient = {
  async getHealth(): Promise<HealthResponse> {
    ensureNativeHttpTransport();
    const { apiKey } = loadQWeatherConfig();
    return {
      ok: true,
      service: 'zhoushan-tide-native-standalone',
      hasServerQWeatherKey: Boolean(apiKey),
      timestamp: nowBeijingISO(),
    };
  },

  async getStations(): Promise<StationsResponse> {
    return { stations: publicStations() };
  },

  async getDashboard(stationId: string, date: string): Promise<DashboardResponse> {
    ensureNativeHttpTransport();
    const station = getStation(stationId) || getStation(DEFAULT_STATION_ID)!;
    const dateStr = isValidDateStr(date) ? date : todayBeijing();
    const data = await getDashboardData({
      station,
      dateStr,
      auth: getLocalAuth(),
    });
    const fishing = buildFishing(data);
    const tide = data.tide as Record<string, unknown>;
    return {
      meta: data.meta,
      tide: {
        currentHeight: tide.currentHeight,
        unit: tide.unit || 'm',
        trend: tide.trend,
        trendLabel: tide.trendLabel,
        tideType: tide.tideType,
        tidalRange: tide.tidalRange,
        nextEvent: tide.nextEvent,
        extremes: tide.extremes,
        hourly: tide.hourly,
        multiDay: tide.multiDay,
        calibration: tide.calibration ?? null,
      },
      weather: data.weather,
      marine: data.marine,
      hourlyDetail: buildHourlyDetail(data),
      hourlyDetail7d: Array.isArray(data.hourlyDetail7d) ? data.hourlyDetail7d : [],
      fishing,
      weekSummary: fishing.weekSummary,
      forecast15d: fishing.forecast15d,
      disclaimer: DISCLAIMER,
    } as unknown as DashboardResponse;
  },

  async getCalendar(stationId: string, month: string): Promise<CalendarResponse> {
    const station = getStation(stationId) || getStation(DEFAULT_STATION_ID)!;
    const safeMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
      ? month
      : todayBeijing().slice(0, 7);
    return getCalendar({ station, month: safeMonth }) as unknown as CalendarResponse;
  },

  async getPresetSpots(): Promise<PresetSpotsResponse> {
    return { spots: publicPresetSpots() };
  },

  async getSpotAdvice(payload: SpotAdviceRequest): Promise<SpotAdviceResponse> {
    ensureNativeHttpTransport();
    const lat = Number(payload.lat);
    const lng = Number(payload.lng);
    const dateStr = payload.date && isValidDateStr(payload.date) ? payload.date : todayBeijing();

    let station = payload.stationId ? getStation(payload.stationId) : null;
    let dist = station ? distanceKm(lat, lng, station.lat, station.lng) : 0;
    if (!station) {
      const nearest = findNearestStation(lat, lng);
      station = nearest.station;
      dist = nearest.distanceKm;
    }

    const data = await getDashboardData({
      station,
      dateStr,
      auth: getLocalAuth(),
    });
    const fishing = buildFishing(data);
    return buildSpotAdvice({
      data,
      fishing,
      spot: {
        name: payload.name?.trim() || '自定义钓点',
        methods: Array.isArray(payload.methods) ? payload.methods : [],
        fishSpecies: Array.isArray(payload.fishSpecies) ? payload.fishSpecies : [],
        matchedStation: {
          id: station.id,
          name: station.name,
          distanceKm: round(dist, 1),
        },
      },
    }) as unknown as SpotAdviceResponse;
  },
};
