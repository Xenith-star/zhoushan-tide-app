/**
 * 零 Key 免费兜底数据源：
 * - Open-Meteo Weather API（免费、免 Key，实况/逐小时/日出日落）
 * - Open-Meteo Marine API（浪高、浪周期、海表温度）
 * - 舟山正规半日潮调和推算模型（M2/S2/N2/K1/O1/M4 + 站点潮时差 + 大潮小潮）
 * - 内置季节气候默认模型（完全离线兜底）
 */
import { fetchJsonWithTimeout } from '../http.js';
import {
  beijingMs,
  beijingNowParts,
  beijingPartsFromMs,
  calcSunTimes,
  formatMinutes,
  getSeason,
  lunarInfo,
  mod,
  pad2,
  round,
  windDirLabel,
  windScaleFromMs,
  clamp,
} from '../time.js';

/* ------------------------------------------------------------------ */
/* 天气代码映射                                                        */
/* ------------------------------------------------------------------ */

export function weatherCodeToInfo(code) {
  const c = Number(code);
  if (c === 0) return { condition: '晴', icon: 'sunny' };
  if (c === 1) return { condition: '晴间多云', icon: 'partly-cloudy' };
  if (c === 2) return { condition: '多云', icon: 'cloudy' };
  if (c === 3) return { condition: '阴', icon: 'overcast' };
  if (c === 45 || c === 48) return { condition: '雾', icon: 'fog' };
  if ([51, 53, 55, 56, 57].includes(c)) return { condition: '毛毛雨', icon: 'rain' };
  if ([61, 63].includes(c)) return { condition: '小雨', icon: 'rain' };
  if ([65, 66, 67].includes(c)) return { condition: '大雨', icon: 'rain' };
  if ([71, 73, 75, 77].includes(c)) return { condition: '雪', icon: 'snow' };
  if ([80, 81, 82].includes(c)) return { condition: '阵雨', icon: 'rain' };
  if ([85, 86].includes(c)) return { condition: '阵雪', icon: 'snow' };
  if (c >= 95) return { condition: '雷阵雨', icon: 'thunder' };
  return { condition: '多云', icon: 'cloudy' };
}

/** 兜底模式下依据实况推导的预警（用于安全红线 3） */
export function deriveFallbackWarnings(code, { windSpeedMs, windGustMs, visibilityKm } = {}) {
  const warnings = [];
  const c = Number(code);
  if (c >= 95) {
    warnings.push({
      title: '雷电黄色预警（实况推断）',
      type: '雷电',
      level: '黄色',
      severity: 'moderate',
      text: '实况监测到雷暴天气，请避免在礁石、开阔水域及高处停留。',
    });
  }
  if ([65, 66, 67, 82].includes(c)) {
    warnings.push({
      title: '暴雨蓝色预警（实况推断）',
      type: '暴雨',
      level: '蓝色',
      severity: 'minor',
      text: '实况出现强降水，岸边湿滑且能见度下降，请注意安全。',
    });
  }
  if (c === 45 || c === 48 || (visibilityKm != null && visibilityKm < 1.0)) {
    warnings.push({
      title: '大雾黄色预警（实况推断）',
      type: '大雾',
      level: '黄色',
      severity: 'moderate',
      text: '能见度较低，海上航行与岸钓请注意安全。',
    });
  }
  if (Number(windSpeedMs) >= 10.8 || Number(windGustMs) >= 13.9) {
    warnings.push({
      title: '大风黄色预警（实况推断）',
      type: '大风',
      level: '黄色',
      severity: 'moderate',
      text: '实况风力已达 6 级及以上或阵风 7 级及以上，请停止出海与下礁。',
    });
  }
  return warnings;
}

/* ------------------------------------------------------------------ */
/* 季节气候默认模型                                                    */
/* ------------------------------------------------------------------ */

const MONTHLY_CLIMATE = [
  null,
  { temp: 6.5, water: 9.5, wind: 6.2, wave: 0.9, pressure: 1022, condition: '多云', code: 2 },
  { temp: 7.5, water: 9.0, wind: 6.0, wave: 0.9, pressure: 1020, condition: '多云', code: 2 },
  { temp: 11.0, water: 10.5, wind: 5.2, wave: 0.7, pressure: 1018, condition: '多云', code: 2 },
  { temp: 15.5, water: 14.0, wind: 4.6, wave: 0.6, pressure: 1015, condition: '晴间多云', code: 1 },
  { temp: 20.5, water: 18.5, wind: 4.2, wave: 0.5, pressure: 1011, condition: '晴间多云', code: 1 },
  { temp: 24.5, water: 23.0, wind: 3.8, wave: 0.5, pressure: 1007, condition: '多云', code: 2 },
  { temp: 28.0, water: 27.0, wind: 3.6, wave: 0.6, pressure: 1005, condition: '晴间多云', code: 1 },
  { temp: 28.0, water: 28.0, wind: 3.8, wave: 0.6, pressure: 1006, condition: '多云', code: 2 },
  { temp: 24.5, water: 26.0, wind: 4.5, wave: 0.6, pressure: 1011, condition: '晴间多云', code: 1 },
  { temp: 19.5, water: 22.0, wind: 5.2, wave: 0.7, pressure: 1015, condition: '晴', code: 0 },
  { temp: 14.5, water: 17.0, wind: 5.6, wave: 0.8, pressure: 1018, condition: '多云', code: 2 },
  { temp: 9.5, water: 12.5, wind: 6.0, wave: 0.9, pressure: 1021, condition: '多云', code: 2 },
];

export function seasonalWaterTemp(month) {
  return (MONTHLY_CLIMATE[month] || MONTHLY_CLIMATE[1]).water;
}

export function seasonalMarine(month, windSpeedMs = 4) {
  const m = MONTHLY_CLIMATE[month] || MONTHLY_CLIMATE[1];
  const wind = Number.isFinite(Number(windSpeedMs)) ? Number(windSpeedMs) : m.wind;
  const waveHeightM = round(clamp(0.15 + wind * 0.09, 0.2, 4.5), 1);
  return {
    waveHeightM,
    wavePeriodS: round(3.2 + waveHeightM * 2.8, 1),
    waterTempC: round(m.water, 1),
  };
}

/** 完全离线时的季节默认天气（current + 24h） */
export function buildOfflineWeather(station, dateStr) {
  const month = Number(dateStr.slice(5, 7));
  const m = MONTHLY_CLIMATE[month] || MONTHLY_CLIMATE[1];
  const sun = calcSunTimes(station.lat, station.lng, dateStr);
  const lunar = lunarInfo(dateStr);
  const windSpeedMs = round(m.wind, 1);
  const windGustMs = round(m.wind * 1.45, 1);
  const windDirDeg = [0, 10, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300][month - 1] ?? 45;
  const weather = {
    temp: m.temp,
    feelsLike: round(m.temp - (windSpeedMs > 5 ? 2.2 : 1.2), 1),
    condition: m.condition,
    icon: weatherCodeToInfo(m.code).icon,
    windDir: windDirLabel(windDirDeg),
    windDirDeg,
    windSpeedMs,
    windGustMs,
    windScale: windScaleFromMs(windSpeedMs),
    pressureHpa: m.pressure,
    pressureChange24h: 0,
    humidity: 68,
    precipitationMm: 0,
    visibilityKm: 14,
    sunrise: sun.sunrise,
    sunset: sun.sunset,
    moonPhase: lunar.moonPhase,
    warnings: [],
  };
  const marine = seasonalMarine(month, windSpeedMs);
  const hourly = [];
  for (let h = 0; h < 24; h += 1) {
    const diurnal = 2.3 * Math.sin(((h - 8) / 24) * 2 * Math.PI);
    const temp = round(m.temp + diurnal, 1);
    hourly.push({
      hour: h,
      temp,
      feelsLike: round(temp - (windSpeedMs > 5 ? 2.2 : 1.2), 1),
      condition: m.condition,
      icon: weather.icon,
      windDir: weather.windDir,
      windDirDeg,
      windSpeedMs,
      windGustMs,
      windScale: weather.windScale,
      pressureHpa: m.pressure,
      humidity: 68,
      precipitationMm: 0,
      precipProb: 0,
      visibilityKm: 14,
      code: m.code,
      waveHeightM: marine.waveHeightM,
      wavePeriodS: marine.wavePeriodS,
      waterTempC: round(marine.waterTempC, 1),
    });
  }
  return { weather, marine, hourly };
}

/* ------------------------------------------------------------------ */
/* Open-Meteo Weather & Marine                                         */
/* ------------------------------------------------------------------ */

function normalizeOmHourly(hourly, index) {
  const visRaw = hourly.visibility?.[index];
  return {
    temp: round(hourly.temperature_2m?.[index] ?? 15, 1),
    feelsLike: round(hourly.apparent_temperature?.[index] ?? hourly.temperature_2m?.[index] ?? 15, 1),
    humidity: Math.round(hourly.relative_humidity_2m?.[index] ?? 70),
    precipitationMm: round(hourly.precipitation?.[index] ?? 0, 1),
    precipProb: Math.round(hourly.precipitation_probability?.[index] ?? 0),
    pressureHpa: Math.round(hourly.pressure_msl?.[index] ?? 1013),
    windSpeedMs: round(hourly.wind_speed_10m?.[index] ?? 4, 1),
    windDirDeg: Math.round(hourly.wind_direction_10m?.[index] ?? 45),
    windGustMs: round(hourly.wind_gusts_10m?.[index] ?? (hourly.wind_speed_10m?.[index] ?? 4) * 1.4, 1),
    visibilityKm: visRaw == null ? 15 : round(visRaw / 1000, 1),
    code: hourly.weather_code?.[index] ?? 2,
    cloud: Math.round(hourly.cloud_cover?.[index] ?? 50),
  };
}

export async function fetchOpenMeteoWeather(station, dateStr) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(station.lat));
  url.searchParams.set('longitude', String(station.lng));
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,surface_pressure,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,weather_code,cloud_cover'
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,precipitation_probability,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,weather_code,cloud_cover'
  );
  url.searchParams.set('daily', 'sunrise,sunset,temperature_2m_max,temperature_2m_min');
  url.searchParams.set('past_days', '1');
  // v1.5：Open-Meteo Weather 免费支持最多 16 天，这里取 10 天（+past_days=1）覆盖 7 天窗口并留余量
  url.searchParams.set('forecast_days', '10');
  url.searchParams.set('wind_speed_unit', 'ms');
  url.searchParams.set('temperature_unit', 'celsius');
  url.searchParams.set('precipitation_unit', 'mm');
  url.searchParams.set('timezone', 'Asia/Shanghai');

  const data = await fetchJsonWithTimeout(url.toString(), { timeoutMs: 6000 });
  if (!data || !data.current || !data.hourly || !Array.isArray(data.hourly.time)) {
    throw new Error('invalid open-meteo response');
  }
  const cur = data.current;
  const curInfo = weatherCodeToInfo(cur.weather_code);
  const current = {
    time: cur.time,
    temp: round(cur.temperature_2m, 1),
    feelsLike: round(cur.apparent_temperature ?? cur.temperature_2m, 1),
    humidity: Math.round(cur.relative_humidity_2m ?? 70),
    precipitationMm: round(cur.precipitation ?? 0, 1),
    pressureHpa: Math.round(cur.pressure_msl ?? cur.surface_pressure ?? 1013),
    windSpeedMs: round(cur.wind_speed_10m ?? 0, 1),
    windDirDeg: Math.round(cur.wind_direction_10m ?? 45),
    windGustMs: round(cur.wind_gusts_10m ?? (cur.wind_speed_10m ?? 0) * 1.4, 1),
    visibilityKm: cur.visibility == null ? 15 : round(cur.visibility / 1000, 1),
    code: cur.weather_code,
    condition: curInfo.condition,
    icon: curInfo.icon,
  };

  const hourlyByKey = new Map();
  const times = data.hourly.time;
  for (let i = 0; i < times.length; i += 1) {
    const t = times[i];
    if (typeof t !== 'string' || t.length < 13) continue;
    const d = t.slice(0, 10);
    const h = Number(t.slice(11, 13));
    const entry = normalizeOmHourly(data.hourly, i);
    const info = weatherCodeToInfo(entry.code);
    entry.condition = info.condition;
    entry.icon = info.icon;
    entry.windDir = windDirLabel(entry.windDirDeg);
    entry.windScale = windScaleFromMs(entry.windSpeedMs);
    entry.hour = h;
    hourlyByKey.set(`${d}|${h}`, entry);
  }

  const dailyIdx = (data.daily?.time || []).indexOf(dateStr);
  const sunriseRaw = dailyIdx >= 0 ? data.daily?.sunrise?.[dailyIdx] : null;
  const sunsetRaw = dailyIdx >= 0 ? data.daily?.sunset?.[dailyIdx] : null;
  const fallbackSun = calcSunTimes(station.lat, station.lng, dateStr);
  const sun = {
    sunrise: typeof sunriseRaw === 'string' && sunriseRaw.length >= 16 ? sunriseRaw.slice(11, 16) : fallbackSun.sunrise,
    sunset: typeof sunsetRaw === 'string' && sunsetRaw.length >= 16 ? sunsetRaw.slice(11, 16) : fallbackSun.sunset,
  };

  return { ok: true, current, hourlyByKey, sun };
}

export async function fetchOpenMeteoMarine(station, dateStr) {
  const url = new URL('https://marine-api.open-meteo.com/v1/marine');
  url.searchParams.set('latitude', String(station.lat));
  url.searchParams.set('longitude', String(station.lng));
  url.searchParams.set('current', 'wave_height,wave_period,wave_direction,sea_surface_temperature');
  url.searchParams.set('hourly', 'wave_height,wave_period,wave_direction,sea_surface_temperature');
  url.searchParams.set('past_days', '1');
  // v1.5：Marine 实测支持 10 天（限 7 天窗口留余量）；若未来上游上限变化失败会自动降级风浪经验模型
  url.searchParams.set('forecast_days', '10');
  url.searchParams.set('timezone', 'Asia/Shanghai');

  const data = await fetchJsonWithTimeout(url.toString(), { timeoutMs: 5000 });
  if (!data || !data.hourly || !Array.isArray(data.hourly.time)) {
    throw new Error('invalid open-meteo marine response');
  }
  const hourlyByKey = new Map();
  const times = data.hourly.time;
  for (let i = 0; i < times.length; i += 1) {
    const t = times[i];
    if (typeof t !== 'string' || t.length < 13) continue;
    const d = t.slice(0, 10);
    const h = Number(t.slice(11, 13));
    const wave = data.hourly.wave_height?.[i];
    const period = data.hourly.wave_period?.[i];
    const sst = data.hourly.sea_surface_temperature?.[i];
    hourlyByKey.set(`${d}|${h}`, {
      waveHeightM: wave == null ? null : round(wave, 2),
      wavePeriodS: period == null ? null : round(period, 1),
      waterTempC: sst == null ? null : round(sst, 1),
    });
  }
  const cur = data.current || {};
  const current = {
    waveHeightM: cur.wave_height == null ? null : round(cur.wave_height, 2),
    wavePeriodS: cur.wave_period == null ? null : round(cur.wave_period, 1),
    waterTempC: cur.sea_surface_temperature == null ? null : round(cur.sea_surface_temperature, 1),
  };
  return { ok: true, current, hourlyByKey };
}

/** 并行拉取 Open-Meteo 天气与海况，任一失败不抛出 */
export async function fetchOpenMeteoBundle(station, dateStr) {
  const [weatherRes, marineRes] = await Promise.allSettled([
    fetchOpenMeteoWeather(station, dateStr),
    fetchOpenMeteoMarine(station, dateStr),
  ]);
  return {
    weather: weatherRes.status === 'fulfilled' ? weatherRes.value : null,
    marine: marineRes.status === 'fulfilled' ? marineRes.value : null,
    weatherError: weatherRes.status === 'rejected' ? String(weatherRes.reason?.message || weatherRes.reason) : null,
    marineError: marineRes.status === 'rejected' ? String(marineRes.reason?.message || marineRes.reason) : null,
  };
}

/* ------------------------------------------------------------------ */
/* 舟山正规半日潮调和推算模型                                           */
/* ------------------------------------------------------------------ */

// 参考时刻：2000-01-07 12:20（北京时间，农历初一），定海高潮时刻
const TIDE_EPOCH_MS = Date.UTC(2000, 0, 7, 4, 20, 0);
const Z0 = 2.2; // 平均海平面（m）
const CONSTITUENTS = [
  { name: 'M2', periodH: 12.4206012, amp: 1.08, phase: 0 },
  { name: 'S2', periodH: 12.0, amp: 0.38, phase: 0 },
  { name: 'N2', periodH: 12.6583475, amp: 0.16, phase: -0.5 },
  { name: 'K1', periodH: 23.9344721, amp: 0.12, phase: 0.9 },
  { name: 'O1', periodH: 25.8193417, amp: 0.08, phase: -0.4 },
  { name: 'M4', periodH: 6.2103006, amp: 0.05, phase: 0.7 },
];

/** 定海基准潮高（m），站点通过潮时差与潮差系数修正 */
export function tideHeightAt(station, ms) {
  const offsetMs = (station.tideOffsetMin || 0) * 60000;
  const t = ms - offsetMs;
  const factor = station.rangeFactor ?? 1;
  let h = Z0;
  for (const c of CONSTITUENTS) {
    const omega = (2 * Math.PI) / (c.periodH * 3600000);
    h += c.amp * factor * Math.cos(omega * (t - TIDE_EPOCH_MS) + c.phase);
  }
  return Math.max(0.02, h);
}

function tideTrendAt(station, ms) {
  const before = tideHeightAt(station, ms - 12 * 60000);
  const after = tideHeightAt(station, ms + 12 * 60000);
  const diff = after - before;
  if (diff > 0.025) return 'rising';
  if (diff < -0.025) return 'falling';
  return 'slack';
}

function trendLabelOf(trend) {
  if (trend === 'rising') return '涨潮中';
  if (trend === 'falling') return '落潮中';
  return '平潮';
}

/** 在 [fromMs, toMs] 内按分钟扫描所有极值 */
export function scanExtremes(station, fromMs, toMs, heightFn = tideHeightAt) {
  const events = [];
  if (toMs - fromMs < 4 * 60000) return events;
  const step = 60000;
  const heights = [];
  for (let t = fromMs; t <= toMs; t += step) heights.push(heightFn(station, t));
  // 导数变号点
  let lastAccepted = { type: null, ms: -Infinity };
  for (let i = 1; i < heights.length - 1; i += 1) {
    const dPrev = heights[i] - heights[i - 1];
    const dNext = heights[i + 1] - heights[i];
    let type = null;
    if (dPrev > 0 && dNext <= 0) type = 'high';
    else if (dPrev < 0 && dNext >= 0) type = 'low';
    if (!type) continue;
    const ms = fromMs + i * step;
    // 极值平台或相邻分钟误差：合并 120 分钟内的同类极值
    if (lastAccepted.type === type && ms - lastAccepted.ms < 120 * 60000) continue;
    if (lastAccepted.type && lastAccepted.type !== type && ms - lastAccepted.ms < 90 * 60000) {
      // 间隔过近的异类极值，保留变化更显著者
      const prevH = heightFn(station, lastAccepted.ms);
      if (type === 'high' && heights[i] >= prevH) events.pop();
      else if (type === 'low' && heights[i] <= prevH) events.pop();
      else continue;
    }
    events.push({ type, ms, height: round(heights[i], 2) });
    lastAccepted = { type, ms };
  }
  return events;
}

function formatExtreme(ev) {
  const p = beijingPartsFromMs(ev.ms);
  return { type: ev.type, time: `${pad2(p.hour)}:${pad2(p.minute)}`, height: round(ev.height, 2) };
}

function nextEventFromMs(station, refMs, heightFn = tideHeightAt) {
  const events = scanExtremes(station, refMs - 2 * 60000, refMs + 15 * 3600000, heightFn);
  const next = events.find((e) => e.ms > refMs + 30000) || events[events.length - 1];
  if (!next) return null;
  const p = beijingPartsFromMs(next.ms);
  return {
    type: next.type,
    label: next.type === 'high' ? '下次高潮' : '下次低潮',
    time: `${pad2(p.hour)}:${pad2(p.minute)}`,
    height: round(next.height, 2),
    countdownMinutes: Math.max(0, Math.round((next.ms - refMs) / 60000)),
  };
}

function tideTypeFromRange(range) {
  if (range >= 2.7) return '活汛·大潮';
  if (range >= 1.9) return '活汛·中潮';
  return '死汛·小潮';
}

/** v1.1：潮汐日历分类（严格取值 大潮|中潮|小潮） */
export function tideClassOfRange(range) {
  const r = Number(range) || 0;
  if (r >= 2.7) return '大潮';
  if (r >= 1.9) return '中潮';
  return '小潮';
}

/** 海况浪级标签（依据有效波高，米） */
export function waveLabelOf(waveHeightM) {
  const w = Math.max(0, Number(waveHeightM) || 0);
  if (w < 0.1) return '无浪';
  if (w < 0.5) return '微浪';
  if (w < 1.25) return '小浪';
  if (w < 2.5) return '中浪';
  if (w < 4) return '大浪';
  if (w < 6) return '巨浪';
  if (w < 9) return '狂浪';
  if (w < 14) return '狂涛';
  return '怒涛';
}

/**
 * 轻量单日潮汐摘要（用于 /api/calendar 与 weekSummary）：
 * 10 分钟粗扫 + 极值附近 1 分钟精扫，单日约 187 次模型求值，整月 < 15ms。
 */
export function computeDayTideSummary(station, dateStr) {
  const dayStart = beijingMs(dateStr, 0);
  let maxH = -Infinity;
  let maxM = 0;
  let minH = Infinity;
  let minM = 0;
  for (let m = 0; m <= 1440; m += 10) {
    const h = tideHeightAt(station, dayStart + m * 60000);
    if (h > maxH) {
      maxH = h;
      maxM = m;
    }
    if (h < minH) {
      minH = h;
      minM = m;
    }
  }
  const refine = (center, isMax) => {
    let best = isMax ? -Infinity : Infinity;
    const from = Math.max(0, center - 10);
    const to = Math.min(1440, center + 10);
    for (let m = from; m <= to; m += 1) {
      const h = tideHeightAt(station, dayStart + m * 60000);
      if (isMax ? h > best : h < best) best = h;
    }
    return best;
  };
  const maxHigh = round(refine(maxM, true), 2);
  const minLow = round(refine(minM, false), 2);
  const tidalRange = round(maxHigh - minLow, 2);
  return {
    tidalRange,
    maxHigh,
    minLow,
    tideClass: tideClassOfRange(tidalRange),
  };
}

function referenceMsFor(dateStr, refHour, refMinute, isToday) {
  if (isToday) return Date.now();
  return beijingMs(dateStr, refHour, refMinute);
}

/**
 * 生成调和潮汐模型完整的 tide 数据结构
 * @param {object} station
 * @param {string} dateStr YYYY-MM-DD
 * @param {{ refHour?: number, refMinute?: number, isToday?: boolean }} opts
 */
export function generateHarmonicTide(station, dateStr, opts = {}) {
  const { refHour = 12, refMinute = 0, isToday = false } = opts;
  const dayStart = beijingMs(dateStr, 0);
  const dayEnd = dayStart + 24 * 3600000;

  const hourly = [];
  for (let h = 0; h < 24; h += 1) {
    const ms = dayStart + h * 3600000;
    hourly.push({
      hour: `${pad2(h)}:00`,
      height: round(tideHeightAt(station, ms), 2),
      trend: tideTrendAt(station, ms),
    });
  }

  // 全日逐分钟极值
  const inDay = scanExtremes(station, dayStart, dayEnd - 60000);
  const highs = inDay.filter((e) => e.type === 'high');
  const lows = inDay.filter((e) => e.type === 'low');
  let extremes = inDay.slice();
  if (highs.length < 2 || lows.length < 2) {
    // 全日恰好跨过边界时补足 2 高 2 低
    const around = scanExtremes(station, dayStart - 4 * 3600000, dayEnd + 4 * 3600000);
    for (const type of ['high', 'low']) {
      const have = extremes.filter((e) => e.type === type);
      if (have.length < 2) {
        const pool = around
          .filter((e) => e.type === type && !extremes.some((x) => x.ms === e.ms))
          .sort((a, b) => Math.abs(a.ms - (dayStart + dayEnd) / 2) - Math.abs(b.ms - (dayStart + dayEnd) / 2));
        for (const extra of pool) {
          if (extremes.filter((e) => e.type === type).length >= 2) break;
          extremes.push(extra);
        }
      }
    }
    extremes.sort((a, b) => a.ms - b.ms);
  }

  // 当日最高/最低（按分钟）
  let maxH = -Infinity;
  let minH = Infinity;
  for (let m = 0; m < 1440; m += 5) {
    const h = tideHeightAt(station, dayStart + m * 60000);
    if (h > maxH) maxH = h;
    if (h < minH) minH = h;
  }
  const tidalRange = round(maxH - minH, 2);

  const refMs = referenceMsFor(dateStr, refHour, refMinute, isToday);
  const currentHeight = round(tideHeightAt(station, refMs), 2);
  const trend = tideTrendAt(station, refMs);
  const lunar = lunarInfo(dateStr);

  return {
    currentHeight,
    unit: 'm',
    trend,
    trendLabel: trendLabelOf(trend),
    tideType: tideTypeFromRange(tidalRange),
    tidalRange,
    nextEvent: nextEventFromMs(station, refMs),
    extremes: extremes.map(formatExtreme),
    hourly,
    // 内部字段（不直接对外，仅用于打分与说明）
    lunarDay: lunar.lunarDay,
    lunarPhase: lunar.moonPhase,
    springFactor: lunar.springFactor,
  };
}

/**
 * 把外部（和风）潮汐极值表转成统一 tide 结构。
 * 潮高按相邻高/低潮之间的余弦曲线插值。
 */
export function buildTideFromExtremes(station, dateStr, rawExtremes, opts = {}) {
  const { refHour = 12, refMinute = 0, isToday = false } = opts;
  if (!Array.isArray(rawExtremes) || rawExtremes.length < 2) return null;

  // rawExtremes: [{ ms, type:'high'|'low', height }]
  let list = rawExtremes
    .filter((e) => Number.isFinite(e.ms) && Number.isFinite(e.height) && (e.type === 'high' || e.type === 'low'))
    .map((e) => ({ ...e }))
    .sort((a, b) => a.ms - b.ms);
  if (list.length < 2) return null;
  // 去重：2 小时内同类型只保留一个
  const dedup = [];
  for (const e of list) {
    const prev = dedup[dedup.length - 1];
    if (prev && prev.type === e.type && e.ms - prev.ms < 2 * 3600000) continue;
    dedup.push(e);
  }
  list = dedup;

  const dayStart = beijingMs(dateStr, 0);
  const dayEnd = dayStart + 24 * 3600000;
  const inDay = list.filter((e) => e.ms >= dayStart && e.ms < dayEnd);
  if (inDay.length < 2) return null;

  // 边界外推用的虚拟极值
  const listForInterp = list.slice();
  if (listForInterp[0].ms > dayStart - 3600000) {
    const first = listForInterp[0];
    const second = listForInterp[1];
    const opposite = listForInterp.find((e) => e.type !== first.type);
    const h = opposite ? opposite.height : first.height;
    listForInterp.unshift({ ms: first.ms - 12.42 * 3600000, type: first.type === 'high' ? 'low' : 'high', height: h });
    // second 仅用于消除未使用变量
    void second;
  }
  if (listForInterp[listForInterp.length - 1].ms < dayEnd) {
    const last = listForInterp[listForInterp.length - 1];
    const opposite = [...listForInterp].reverse().find((e) => e.type !== last.type);
    const h = opposite ? opposite.height : last.height;
    listForInterp.push({ ms: last.ms + 12.42 * 3600000, type: last.type === 'high' ? 'low' : 'high', height: h });
  }

  const heightAt = (ms) => {
    if (ms <= listForInterp[0].ms) return listForInterp[0].height;
    const last = listForInterp[listForInterp.length - 1];
    if (ms >= last.ms) return last.height;
    for (let i = 0; i < listForInterp.length - 1; i += 1) {
      const a = listForInterp[i];
      const b = listForInterp[i + 1];
      if (ms >= a.ms && ms <= b.ms) {
        const frac = (ms - a.ms) / Math.max(1, b.ms - a.ms);
        // 余弦插值：a 为高潮/低潮时导数自然为 0
        return a.height + ((b.height - a.height) * (1 - Math.cos(Math.PI * frac))) / 2;
      }
    }
    return last.height;
  };
  const trendAt = (ms) => {
    const diff = heightAt(ms + 12 * 60000) - heightAt(ms - 12 * 60000);
    if (diff > 0.025) return 'rising';
    if (diff < -0.025) return 'falling';
    return 'slack';
  };

  const hourly = [];
  let maxH = -Infinity;
  let minH = Infinity;
  for (let h = 0; h < 24; h += 1) {
    const ms = dayStart + h * 3600000;
    const hh = round(heightAt(ms), 2);
    maxH = Math.max(maxH, hh);
    minH = Math.min(minH, hh);
    hourly.push({ hour: `${pad2(h)}:00`, height: hh, trend: trendAt(ms) });
  }
  for (let m = 0; m < 1440; m += 10) {
    const hh = heightAt(dayStart + m * 60000);
    maxH = Math.max(maxH, hh);
    minH = Math.min(minH, hh);
  }
  const tidalRange = round(maxH - minH, 2);

  // 保证 2 高 2 低：若当日不足则从全天极值表补足
  let dayExtremes = inDay.slice();
  for (const type of ['high', 'low']) {
    const have = dayExtremes.filter((e) => e.type === type);
    if (have.length < 2) {
      const pool = list
        .filter((e) => e.type === type && !dayExtremes.some((x) => x.ms === e.ms))
        .sort((a, b) => Math.abs(a.ms - (dayStart + dayEnd) / 2) - Math.abs(b.ms - (dayStart + dayEnd) / 2));
      for (const e of pool) {
        if (dayExtremes.filter((x) => x.type === type).length >= 2) break;
        dayExtremes.push(e);
      }
    }
  }
  dayExtremes.sort((a, b) => a.ms - b.ms);

  const refMs = referenceMsFor(dateStr, refHour, refMinute, isToday);
  const trend = trendAt(refMs);
  const lunar = lunarInfo(dateStr);
  // 下一极值：从含边界外推的极值表中取参考时刻之后最近的一个
  let nextRaw = listForInterp.find((e) => e.ms > refMs + 30000) || listForInterp[listForInterp.length - 1];
  let nextEvent = null;
  if (nextRaw) {
    const p = beijingPartsFromMs(nextRaw.ms);
    nextEvent = {
      type: nextRaw.type,
      label: nextRaw.type === 'high' ? '下次高潮' : '下次低潮',
      time: `${pad2(p.hour)}:${pad2(p.minute)}`,
      height: round(nextRaw.height, 2),
      countdownMinutes: Math.max(0, Math.round((nextRaw.ms - refMs) / 60000)),
    };
  }

  return {
    currentHeight: round(heightAt(refMs), 2),
    unit: 'm',
    trend,
    trendLabel: trendLabelOf(trend),
    tideType: tideTypeFromRange(tidalRange),
    tidalRange,
    nextEvent,
    extremes: dayExtremes.map(formatExtreme),
    // 当日真实极值（不含为满足 2 高 2 低而补充的相邻日极值），供 multiDay 使用
    inDayExtremes: inDay.map(formatExtreme),
    hourly,
    lunarDay: lunar.lunarDay,
    lunarPhase: lunar.moonPhase,
    springFactor: lunar.springFactor,
  };
}
