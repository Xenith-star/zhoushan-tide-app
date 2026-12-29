/**
 * 舟山本地官方信息（实测水位）：
 * 抓取舟山引航站公开页面 http://hai.tsphp.com/index.php 内嵌的 var MENUS={...}; 实时站点 JSON，
 * 解析各港区实测水位（米）与观测时间。硬超时 4 秒，5 分钟缓存，任何异常优雅降级绝不抛错。
 * v1.4：真正解析 MENUS；保留 fetchZhoushanOfficial() 无参数调用（默认岱山高亭港区）的兼容。
 */
import { fetchTextWithTimeout } from '../http.js';
import { distanceKm, getStation } from '../stations.js';

const SOURCE_NAME = '舟山海洋预报 / 引航站';
const REALTIME_NAME = '舟山引航站实测';
const OFFICIAL_URL = 'http://hai.tsphp.com/index.php';
const OFFICIAL_TIMEOUT_MS = 4000;
const OFFICIAL_CACHE_TTL_MS = 5 * 60 * 1000;
const OFFICIAL_FAIL_TTL_MS = 45 * 1000;

// 站点点位 -> 引航站港区编号（MENUS key）
const STATION_PORT_MAP = {
  daishan: '27', // 高亭港区
  dinghai: '28', // 定海港区
  shenjiamen: '30', // 沈家门港区
  yangshan: '34', // 洋山港区
};
const DEFAULT_STATION_ID = 'daishan';

let pageCache = null; // { at, ports: array|null }
const resultCache = new Map(); // stationKey -> { at, value }

function extractHHMM(observedAt) {
  if (typeof observedAt !== 'string') return '';
  const m = /(\d{1,2}:\d{2})/.exec(observedAt);
  return m ? m[1].padStart(5, '0') : '';
}

function normalizeArg(arg) {
  if (!arg || typeof arg !== 'object') {
    return { station: getStation(DEFAULT_STATION_ID), force: false };
  }
  const force = Boolean(arg.force);
  if (arg.station && typeof arg.station === 'object') return { station: arg.station, force };
  if (typeof arg.id === 'string' && arg.id.trim()) return { station: arg, force };
  const id = typeof arg.stationId === 'string' && arg.stationId.trim() ? arg.stationId.trim() : DEFAULT_STATION_ID;
  let station = getStation(id);
  if (!station && Number.isFinite(Number(arg.lat)) && Number.isFinite(Number(arg.lng))) {
    station = { id, name: id, lat: Number(arg.lat), lng: Number(arg.lng) };
  }
  if (!station) station = getStation(DEFAULT_STATION_ID);
  return { station, force };
}

function resolveStationArg(stationArg) {
  if (stationArg && typeof stationArg === 'object') {
    if (
      typeof stationArg.id === 'string' &&
      Number.isFinite(Number(stationArg.lat)) &&
      Number.isFinite(Number(stationArg.lng))
    ) {
      return stationArg;
    }
    if (typeof stationArg.stationId === 'string') {
      const s = getStation(stationArg.stationId);
      if (s) return s;
    }
  }
  if (typeof stationArg === 'string') {
    const s = getStation(stationArg);
    if (s) return s;
  }
  return getStation(DEFAULT_STATION_ID);
}

/** 旧版通用文本解析（保留导出，兼容旧单测） */
export function parseWaterLevelCm(html) {
  if (typeof html !== 'string' || !html) return null;
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ');
  const patterns = [
    /(?:实时水位|当前水位|水位|潮位|潮高)[^\d\-]{0,16}(-?\d+(?:\.\d+)?)\s*(cm|厘米|m|米)?/i,
    /(-?\d+(?:\.\d+)?)\s*(cm|厘米)\s*(?:水位|潮位|潮高)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    let val = Number(m[1]);
    if (!Number.isFinite(val)) continue;
    const unit = (m[2] || '').toLowerCase();
    if (unit === 'm' || unit === '米') val *= 100;
    else if (unit === '' && Math.abs(val) <= 20) val *= 100;
    if (val >= -500 && val <= 1500) return Math.round(val);
  }
  return null;
}

/**
 * 解析页面中的 `var MENUS={...};`
 * 返回有效实测港区数组：[{ id, portName, lat, lng, levelM, observedAt }]
 */
export function parseMenusPorts(html) {
  if (typeof html !== 'string' || !html) return null;
  const m = /var\s+MENUS\s*=\s*(\{[\s\S]*?\})\s*(?:;|<\/script>|$)/i.exec(html);
  if (!m) return null;
  let obj;
  try {
    obj = JSON.parse(m[1]);
  } catch {
    try {
      obj = JSON.parse(m[1].replace(/,\s*([}\]])/g, '$1'));
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const ports = [];
  for (const [key, arr] of Object.entries(obj)) {
    if (!Array.isArray(arr) || arr.length < 7) continue;
    const portName = typeof arr[0] === 'string' ? arr[0].trim() : '';
    const lat = Number(arr[3]);
    const lng = Number(arr[4]);
    let levelM = null;
    const rawLevel = arr[6];
    if (typeof rawLevel === 'number' && Number.isFinite(rawLevel)) levelM = rawLevel;
    else if (typeof rawLevel === 'string' && rawLevel.trim() !== '') {
      const n = Number(rawLevel);
      if (Number.isFinite(n)) levelM = n;
    }
    const observedAt =
      typeof arr[8] === 'string'
        ? arr[8].trim()
        : typeof arr[8] === 'number'
          ? String(arr[8])
          : '';
    if (!portName || !Number.isFinite(lat) || !Number.isFinite(lng) || levelM == null) continue;
    // 舟山潮位合理范围（米）：-2 ~ 12
    if (levelM < -2 || levelM > 12) continue;
    ports.push({ id: String(key), portName, lat, lng, levelM, observedAt });
  }
  return ports.length ? ports : null;
}

/** 解析失败或网络失败时，用最近有实测水位的港区按经纬度匹配 */
function selectPort(ports, station) {
  const mappedId = STATION_PORT_MAP[station.id];
  if (mappedId) {
    const hit = ports.find((p) => p.id === mappedId);
    if (hit) return hit;
  }
  let best = null;
  let bestDist = Infinity;
  for (const p of ports) {
    const d = distanceKm(station.lat, station.lng, p.lat, p.lng);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

function buildOfficialResult(ports, station, reachable) {
  if (!ports) {
    return {
      available: false,
      name: SOURCE_NAME,
      portName: null,
      realtimeWaterLevelCm: null,
      observedAt: null,
      note: reachable
        ? '官方页面已连通但未解析到实时水位，当前展示主模型数据'
        : '官方实况暂未连通，当前展示主模型数据',
    };
  }
  const port = selectPort(ports, station);
  if (!port) {
    return {
      available: false,
      name: SOURCE_NAME,
      portName: null,
      realtimeWaterLevelCm: null,
      observedAt: null,
      note: '官方页面已连通但未解析到实时水位，当前展示主模型数据',
    };
  }
  const cm = Math.round(port.levelM * 100);
  const hm = extractHHMM(port.observedAt);
  return {
    available: true,
    name: REALTIME_NAME,
    portName: port.portName,
    realtimeWaterLevelCm: cm,
    observedAt: port.observedAt || null,
    note: `已接入${port.portName}实时实测水位 ${port.levelM.toFixed(2)}m${hm ? `（${hm}）` : ''}`,
  };
}

/**
 * 同步解析页面 HTML 并返回指定站点的官方实测水位结果（供单测/复用）。
 * 畸形/空 HTML 永不抛错，返回 available: false。
 */
export function parseOfficialForStation(html, stationArg) {
  try {
    const station = resolveStationArg(stationArg);
    const ports = parseMenusPorts(html);
    return buildOfficialResult(ports, station, true);
  } catch {
    return buildOfficialResult(null, getStation(DEFAULT_STATION_ID), false);
  }
}

export const parseOfficialHtml = parseOfficialForStation;

async function loadPorts(force) {
  const ttl = pageCache?.ports ? OFFICIAL_CACHE_TTL_MS : OFFICIAL_FAIL_TTL_MS;
  if (!force && pageCache && Date.now() - pageCache.at < ttl) {
    return { ports: pageCache.ports, reachable: pageCache.reachable };
  }
  try {
    const html = await fetchTextWithTimeout(OFFICIAL_URL, {
      timeoutMs: OFFICIAL_TIMEOUT_MS,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ZhoushanTideBot/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    const ports = parseMenusPorts(html);
    pageCache = { at: Date.now(), ports, reachable: true };
    return { ports, reachable: true };
  } catch {
    pageCache = { at: Date.now(), ports: null, reachable: false };
    return { ports: null, reachable: false };
  }
}

/**
 * 获取舟山引航站实测水位。
 * 兼容调用方式：fetchZhoushanOfficial() / fetchZhoushanOfficial(station) /
 * fetchZhoushanOfficial({ station }) / fetchZhoushanOfficial({ force: true })。
 */
export async function fetchZhoushanOfficial(arg = {}) {
  const { station, force } = normalizeArg(arg);
  const stationKey = station?.id || DEFAULT_STATION_ID;
  const cachedResult = resultCache.get(stationKey);
  const cachedTtl = cachedResult?.value?.available ? OFFICIAL_CACHE_TTL_MS : OFFICIAL_FAIL_TTL_MS;
  if (!force && cachedResult && Date.now() - cachedResult.at < cachedTtl) {
    return cachedResult.value;
  }

  const { ports, reachable } = await loadPorts(force);
  const result = buildOfficialResult(ports, station, reachable);

  resultCache.set(stationKey, { at: Date.now(), value: result });
  return result;
}

/** 仅测试用：清空模块级官方缓存 */
export function resetOfficialCache() {
  pageCache = null;
  resultCache.clear();
}
