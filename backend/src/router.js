/**
 * 统一请求分发：供 server.js（本地 HTTP）与 Serverless（Vercel Functions）复用。
 * 所有响应统一 JSON + 完整 CORS（含 OPTIONS 预检，允许 X-QWeather-Key / X-QWeather-Host）。
 */
import http from 'node:http';
import {
  DEFAULT_STATION_ID,
  distanceKm,
  findNearestStation,
  getStation,
  publicStations,
} from './stations.js';
import { publicPresetSpots } from './presets.js';
import { buildHourlyDetail, getCalendar, getDashboardData } from './dataService.js';
import { buildFishing, buildSpotAdvice } from './fishingEngine.js';
import { isValidDateStr, nowBeijingISO, round, todayBeijing } from './time.js';
import { normalizeQWeatherHost } from './providers/qweather.js';

export const DISCLAIMER =
  '潮汐与海况数据仅供参考，不作为航海或下海安全依据，出钓前请以官方海洋预报及海事通告为准。';

export const API_ENDPOINTS = [
  'GET /api/health',
  'GET /api/stations',
  'GET /api/dashboard?station=daishan&date=YYYY-MM-DD',
  'GET /api/spots/presets',
  'POST /api/advice/spot',
  'GET /api/calendar?station=daishan&month=YYYY-MM',
];

export function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-QWeather-Key, X-QWeather-Host, Authorization',
    'Access-Control-Max-Age': '86400',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
}

function getHeader(headers, name) {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

/** 读取和风 Key/Host：请求头优先，其次环境变量 */
export function extractAuth(headers = {}) {
  const headerKey = String(getHeader(headers, 'x-qweather-key') || '').trim();
  const envKey = String(process.env.QWEATHER_API_KEY || '').trim();
  const key = headerKey || envKey || null;
  const headerHost = String(getHeader(headers, 'x-qweather-host') || '').trim();
  const envHost = String(process.env.QWEATHER_API_HOST || '').trim();
  const host = normalizeQWeatherHost(headerHost || envHost);
  return { key, host, fromHeader: Boolean(headerKey) };
}

function normalizePath(raw) {
  let p = String(raw || '/');
  const qIdx = p.indexOf('?');
  if (qIdx >= 0) p = p.slice(0, qIdx);
  try {
    p = decodeURIComponent(p);
  } catch {
    // 保留原样
  }
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.length > 1) p = p.replace(/\/+$/, '');
  return p;
}

function publicTide(tide) {
  return {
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
  };
}

function publicWeather(weather) {
  return {
    temp: weather.temp,
    feelsLike: weather.feelsLike,
    condition: weather.condition,
    icon: weather.icon,
    windDir: weather.windDir,
    windDirDeg: weather.windDirDeg,
    windSpeedMs: weather.windSpeedMs,
    windGustMs: weather.windGustMs,
    windScale: weather.windScale,
    pressureHpa: weather.pressureHpa,
    pressureChange24h: weather.pressureChange24h,
    humidity: weather.humidity,
    precipitationMm: weather.precipitationMm,
    visibilityKm: weather.visibilityKm,
    sunrise: weather.sunrise,
    sunset: weather.sunset,
    moonPhase: weather.moonPhase,
    astronomy: weather.astronomy,
    rainNotice: weather.rainNotice,
    warnings: Array.isArray(weather.warnings) ? weather.warnings : [],
  };
}

function publicMarine(marine) {
  return {
    waveHeightM: marine.waveHeightM,
    wavePeriodS: marine.wavePeriodS,
    waterTempC: marine.waterTempC,
  };
}

export function buildDashboardResponse(data) {
  const fishing = buildFishing(data);
  return {
    meta: data.meta,
    tide: publicTide(data.tide),
    weather: publicWeather(data.weather),
    marine: publicMarine(data.marine),
    hourlyDetail: buildHourlyDetail(data),
    hourlyDetail7d: Array.isArray(data.hourlyDetail7d) ? data.hourlyDetail7d : [],
    fishing,
    weekSummary: fishing.weekSummary,
    forecast15d: fishing.forecast15d,
    disclaimer: DISCLAIMER,
  };
}

function json(status, body, extraHeaders = {}) {
  return { status, body, headers: extraHeaders };
}

async function handleDashboard(query = {}, headers = {}) {
  const rawStation = query.station != null && String(query.station).trim() !== '' ? String(query.station).trim() : DEFAULT_STATION_ID;
  const station = getStation(rawStation);
  if (!station) {
    return json(400, {
      error: `未知站点: ${rawStation}`,
      availableStations: publicStations().map((s) => ({ id: s.id, name: s.name })),
    });
  }
  const rawDate = query.date != null && String(query.date).trim() !== '' ? String(query.date).trim() : todayBeijing();
  if (!isValidDateStr(rawDate)) {
    return json(400, { error: `日期格式无效: ${rawDate}，应为 YYYY-MM-DD` });
  }
  const auth = extractAuth(headers);
  const data = await getDashboardData({ station, dateStr: rawDate, auth });
  return json(200, buildDashboardResponse(data));
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

async function handleCalendar(query = {}) {
  const rawStation =
    query.station != null && String(query.station).trim() !== ''
      ? String(query.station).trim()
      : DEFAULT_STATION_ID;
  const station = getStation(rawStation);
  if (!station) {
    return json(400, {
      error: `未知站点: ${rawStation}`,
      availableStations: publicStations().map((s) => ({ id: s.id, name: s.name })),
    });
  }
  let month =
    query.month != null && String(query.month).trim() !== ''
      ? String(query.month).trim()
      : todayBeijing().slice(0, 7);
  const m = MONTH_RE.exec(month);
  if (!m) {
    return json(400, { error: `月份格式无效: ${month}，应为 YYYY-MM` });
  }
  const year = Number(m[1]);
  if (year < 1900 || year > 2200) {
    return json(400, { error: `月份超出支持范围: ${month}` });
  }
  return json(200, getCalendar({ station, month }));
}

function parseBody(body) {
  if (body == null) return {};
  if (typeof body === 'string') {
    const trimmed = body.trim();
    if (!trimmed) return {};
    return JSON.parse(trimmed);
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(body)) {
    const trimmed = body.toString('utf8').trim();
    if (!trimmed) return {};
    return JSON.parse(trimmed);
  }
  return body;
}

function normalizeStringArray(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(/[,，、]/).map((v) => v.trim()).filter(Boolean);
  }
  return [];
}

async function handleSpotAdvice(rawBody, headers = {}) {
  let body;
  try {
    body = parseBody(rawBody);
  } catch {
    return json(400, { error: '请求体必须为合法 JSON' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json(400, { error: '请求体必须为 JSON 对象' });
  }

  const lat = body.lat == null || body.lat === '' ? NaN : Number(body.lat);
  const lng = body.lng == null || body.lng === '' ? NaN : Number(body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return json(400, { error: 'lat/lng 必须为有效经纬度数字（lat: -90~90, lng: -180~180）' });
  }

  const rawDate = body.date != null && String(body.date).trim() !== '' ? String(body.date).trim() : todayBeijing();
  if (!isValidDateStr(rawDate)) {
    return json(400, { error: `日期格式无效: ${rawDate}，应为 YYYY-MM-DD` });
  }

  let station = null;
  let dist = null;
  if (typeof body.stationId === 'string' && body.stationId.trim()) {
    station = getStation(body.stationId);
    if (station) dist = distanceKm(lat, lng, station.lat, station.lng);
  }
  if (!station) {
    const nearest = findNearestStation(lat, lng);
    station = nearest.station;
    dist = nearest.distanceKm;
  }
  const matchedStation = {
    id: station.id,
    name: station.name,
    distanceKm: round(dist, 1),
  };

  const name =
    typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : '自定义钓点';
  const methods = normalizeStringArray(body.methods);
  const fishSpecies = normalizeStringArray(body.fishSpecies);

  const auth = extractAuth(headers);
  const data = await getDashboardData({ station, dateStr: rawDate, auth });
  const fishing = buildFishing(data);
  const advice = buildSpotAdvice({
    data,
    fishing,
    spot: { name, methods, fishSpecies, matchedStation },
  });
  return json(200, advice);
}

/**
 * 统一请求处理入口。
 * @param {{method?: string, path?: string, query?: Record<string, any>, headers?: Record<string, any>, body?: any}} req
 * @returns {Promise<{status: number, headers: Record<string,string>, body: any}>}
 */
export async function handleRequest(req = {}) {
  const method = String(req.method || 'GET').toUpperCase();
  const path = normalizePath(req.path);
  const query = req.query && typeof req.query === 'object' ? req.query : {};
  const headers = req.headers || {};
  const baseHeaders = corsHeaders();

  if (method === 'OPTIONS') {
    return { status: 204, headers: baseHeaders, body: null };
  }

  let result;
  try {
    if (path === '/api/health') {
      if (method !== 'GET') result = json(405, { error: 'Method Not Allowed', allowed: ['GET'] });
      else {
        const envKey = String(process.env.QWEATHER_API_KEY || '').trim();
        result = json(200, {
          ok: true,
          service: 'zhoushan-tide-api',
          hasServerQWeatherKey: Boolean(envKey),
          timestamp: nowBeijingISO(),
        });
      }
    } else if (path === '/api/stations') {
      if (method !== 'GET') result = json(405, { error: 'Method Not Allowed', allowed: ['GET'] });
      else result = json(200, { stations: publicStations() });
    } else if (path === '/api/dashboard') {
      if (method !== 'GET') result = json(405, { error: 'Method Not Allowed', allowed: ['GET'] });
      else result = await handleDashboard(query, headers);
    } else if (path === '/api/calendar') {
      if (method !== 'GET') result = json(405, { error: 'Method Not Allowed', allowed: ['GET'] });
      else result = await handleCalendar(query);
    } else if (path === '/api/spots/presets') {
      if (method !== 'GET') result = json(405, { error: 'Method Not Allowed', allowed: ['GET'] });
      else result = json(200, { spots: publicPresetSpots() });
    } else if (path === '/api/advice/spot') {
      if (method !== 'POST') result = json(405, { error: 'Method Not Allowed', allowed: ['POST'] });
      else result = await handleSpotAdvice(req.body, headers);
    } else {
      result = json(404, { error: 'Not Found', path, endpoints: API_ENDPOINTS });
    }
  } catch (err) {
    console.error('[zhoushan-tide-api] unhandled error:', err);
    result = json(500, { error: 'Internal Server Error', message: String(err?.message || err) });
  }

  return {
    status: result.status,
    headers: { ...baseHeaders, ...(result.headers || {}) },
    body: result.body,
  };
}

/* ------------------------------------------------------------------ */
/* 本地 Node HTTP 适配器                                               */
/* ------------------------------------------------------------------ */

const MAX_BODY_BYTES = 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

export function createNodeHandler() {
  return async function nodeHandler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const query = Object.fromEntries(url.searchParams.entries());
      let body = null;
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        try {
          body = await readBody(req);
        } catch (err) {
          if (String(err?.message || '').includes('too large')) {
            res.writeHead(413, corsHeaders());
            res.end(JSON.stringify({ error: '请求体过大（上限 1MB）' }));
            return;
          }
          throw err;
        }
      }
      const result = await handleRequest({
        method: req.method,
        path: url.pathname,
        query,
        headers: req.headers,
        body,
      });
      res.writeHead(result.status, result.headers);
      if (result.body == null) res.end();
      else res.end(JSON.stringify(result.body));
    } catch (err) {
      console.error('[zhoushan-tide-api] node handler error:', err);
      res.writeHead(500, corsHeaders());
      res.end(JSON.stringify({ error: 'Internal Server Error' }));
    }
  };
}

/** 供 Serverless/测试复用 */
export { http };
