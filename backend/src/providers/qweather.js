/**
 * 和风天气（QWeather）主数据源。
 * 读取用户的 Key / Host 后并行请求：
 *   /v7/weather/now、/v7/weather/24h、/v7/warning/now、
 *   /v7/ocean/tide、/v7/astronomy/sun、/v7/astronomy/moon
 * 任一接口失败都只降级该部分数据，绝不抛出阻塞主流程。
 */
import { fetchJsonWithTimeout } from '../http.js';
import { beijingPartsFromMs, pad2, round, windScaleFromMs } from '../time.js';

export const DEFAULT_QWEATHER_HOST = 'devapi.qweather.com';

export function normalizeQWeatherHost(host) {
  let h = String(host || '').trim();
  if (!h) return DEFAULT_QWEATHER_HOST;
  h = h.replace(/^https?:\/\//i, '').split('/')[0].trim();
  if (!h || !/^[a-z0-9.-]+(?::\d+)?$/i.test(h)) return DEFAULT_QWEATHER_HOST;
  return h;
}

export function mapQWeatherText(text) {
  const t = String(text || '');
  if (t.includes('雷')) return { condition: t, icon: 'thunder' };
  if (t.includes('雪')) return { condition: t, icon: 'snow' };
  if (t.includes('雨')) return { condition: t, icon: 'rain' };
  if (t.includes('雾') || t.includes('霾')) return { condition: t, icon: 'fog' };
  if (t.includes('阴')) return { condition: t, icon: 'overcast' };
  if (t.includes('多云')) return { condition: t, icon: 'cloudy' };
  if (t.includes('晴间') || t.includes('少云')) return { condition: t, icon: 'partly-cloudy' };
  if (t.includes('晴')) return { condition: t, icon: 'sunny' };
  if (t.includes('风') || t.includes('沙')) return { condition: t, icon: 'windy' };
  return { condition: t || '多云', icon: 'cloudy' };
}

function buildUrl(host, path, params) {
  const url = new URL(`https://${host}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  return url.toString();
}

async function qwGet(host, path, params, key, timeoutMs = 5000) {
  const url = buildUrl(host, path, { ...params, key });
  const data = await fetchJsonWithTimeout(url, {
    timeoutMs,
    headers: {
      'X-QW-Api-Key': key,
      Accept: 'application/json',
    },
  });
  if (!data || String(data.code) !== '200') {
    throw new Error(`qweather code ${data?.code}`);
  }
  return data;
}

function normalizeTideTable(tideTable) {
  if (!Array.isArray(tideTable)) return null;
  const list = [];
  for (const item of tideTable) {
    if (!item || !item.fxTime) continue;
    const ms = Date.parse(item.fxTime);
    if (!Number.isFinite(ms)) continue;
    const rawH = Number(item.height);
    if (!Number.isFinite(rawH)) continue;
    const height = rawH > 20 ? rawH / 100 : rawH;
    const type = item.type === 'H' ? 'high' : item.type === 'L' ? 'low' : null;
    if (!type) continue;
    list.push({ ms, type, height: round(height, 2) });
  }
  if (!list.length) return null;
  list.sort((a, b) => a.ms - b.ms);
  return list;
}

function normalizeWarnings(data) {
  const arr = Array.isArray(data?.warning) ? data.warning : [];
  return arr.map((w) => ({
    title: w.title || `${w.typeName || '气象'}预警`,
    type: w.typeName || w.type || '气象',
    level: w.level || '',
    severity: w.severity || '',
    severityColor: w.severityColor || '',
    text: w.text || '',
    pubTime: w.pubTime || '',
  }));
}

function timeLabelFromISO(iso) {
  if (typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  if (Number.isFinite(ms)) {
    const p = beijingPartsFromMs(ms);
    return `${pad2(p.hour)}:${pad2(p.minute)}`;
  }
  const m = /T(\d{2}:\d{2})/.exec(iso);
  return m ? m[1] : null;
}

/**
 * 拉取和风天气全部所需数据。
 * @returns {Promise<object>} 各子接口可能为 null，不抛出
 */
export async function fetchQWeather({ key, host, station, dateStr }) {
  const h = normalizeQWeatherHost(host);
  const loc = `${station.lng},${station.lat}`;
  const dateCompact = dateStr.replace(/-/g, '');

  const [nowRes, h24Res, warnRes, tideRes, sunRes, moonRes] = await Promise.allSettled([
    qwGet(h, '/v7/weather/now', { location: loc }, key),
    qwGet(h, '/v7/weather/24h', { location: loc }, key),
    qwGet(h, '/v7/warning/now', { location: loc }, key),
    qwGet(h, '/v7/ocean/tide', { location: loc, date: dateCompact }, key),
    qwGet(h, '/v7/astronomy/sun', { location: loc, date: dateCompact }, key),
    qwGet(h, '/v7/astronomy/moon', { location: loc, date: dateCompact }, key),
  ]);

  let now = null;
  if (nowRes.status === 'fulfilled' && nowRes.value?.now) {
    const n = nowRes.value.now;
    const mapped = mapQWeatherText(n.text);
    const windSpeedMs = round(Number(n.windSpeed) / 3.6, 1);
    now = {
      temp: round(Number(n.temp), 1),
      feelsLike: round(Number(n.feelsLike ?? n.temp), 1),
      condition: mapped.condition,
      icon: mapped.icon,
      windDir: n.windDir || '东南风',
      windDirDeg: Number(n.wind360) || 0,
      windSpeedMs,
      windScale: windScaleFromMs(windSpeedMs),
      humidity: Math.round(Number(n.humidity ?? 70)),
      precipitationMm: round(Number(n.precip ?? 0), 1),
      pressureHpa: Math.round(Number(n.pressure ?? 1013)),
      visibilityKm: n.vis == null ? 15 : round(Number(n.vis), 1),
    };
  }

  const hourlyByKey = new Map();
  if (h24Res.status === 'fulfilled' && Array.isArray(h24Res.value?.hourly)) {
    for (const it of h24Res.value.hourly) {
      if (!it || !it.fxTime) continue;
      const ms = Date.parse(it.fxTime);
      if (!Number.isFinite(ms)) continue;
      const p = beijingPartsFromMs(ms);
      const key2 = `${p.dateStr}|${p.hour}`;
      if (hourlyByKey.has(key2)) continue;
      const mapped = mapQWeatherText(it.text);
      const windSpeedMs = round(Number(it.windSpeed) / 3.6, 1);
      hourlyByKey.set(key2, {
        hour: p.hour,
        temp: round(Number(it.temp), 1),
        feelsLike: round(Number(it.temp), 1),
        condition: mapped.condition,
        icon: mapped.icon,
        windDir: it.windDir || '东南风',
        windDirDeg: Number(it.wind360) || 0,
        windSpeedMs,
        windGustMs: null,
        windScale: windScaleFromMs(windSpeedMs),
        pressureHpa: Math.round(Number(it.pressure ?? 1013)),
        humidity: Math.round(Number(it.humidity ?? 70)),
        precipitationMm: round(Number(it.precip ?? 0), 1),
        precipProb: Math.round(Number(it.pop ?? 0)),
        visibilityKm: it.vis == null ? 15 : round(Number(it.vis), 1),
        code: null,
        cloud: it.cloud == null ? 50 : Math.round(Number(it.cloud)),
      });
    }
  }

  const warnings = warnRes.status === 'fulfilled' ? normalizeWarnings(warnRes.value) : [];

  let tideExtremes = null;
  if (tideRes.status === 'fulfilled') {
    tideExtremes = normalizeTideTable(tideRes.value?.tideTable);
  }

  let sun = null;
  if (sunRes.status === 'fulfilled' && sunRes.value) {
    const rawRise = typeof sunRes.value.sunrise === 'string' ? sunRes.value.sunrise : sunRes.value.sunrise?.sunrise;
    const rawSet = typeof sunRes.value.sunset === 'string' ? sunRes.value.sunset : sunRes.value.sunset?.sunset;
    const sunrise = timeLabelFromISO(rawRise);
    const sunset = timeLabelFromISO(rawSet);
    if (sunrise && sunset) sun = { sunrise, sunset };
  }

  let moonPhase = null;
  if (moonRes.status === 'fulfilled' && moonRes.value) {
    const arr = Array.isArray(moonRes.value.moonPhase) ? moonRes.value.moonPhase : [];
    const names = ['新月', '娥眉月', '上弦月', '盈凸月', '满月', '亏凸月', '下弦月', '残月'];
    const hit = arr[0]?.name || arr[0]?.text || null;
    if (typeof hit === 'string' && hit) moonPhase = hit;
    void names;
  }

  return {
    ok: Boolean(now || hourlyByKey.size || warnings.length || tideExtremes),
    host: h,
    now,
    hourlyByKey,
    warnings,
    tideExtremes,
    sun,
    moonPhase,
    errors: {
      now: nowRes.status === 'rejected' ? String(nowRes.reason?.message || nowRes.reason) : null,
      hourly: h24Res.status === 'rejected' ? String(h24Res.reason?.message || h24Res.reason) : null,
      warning: warnRes.status === 'rejected' ? String(warnRes.reason?.message || warnRes.reason) : null,
      tide: tideRes.status === 'rejected' ? String(tideRes.reason?.message || tideRes.reason) : null,
    },
  };
}
