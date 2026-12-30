/**
 * 数据聚合层：按「和风天气主源 → Open-Meteo 免费兜底 → 内置离线模型」三级策略
 * 组装 dashboard / advice 所需的统一数据，并带 15 分钟内存缓存。
 */
import { cache, dashboardCacheKey, hashCredentials } from './cache.js';
import { fetchQWeather, normalizeQWeatherHost } from './providers/qweather.js';
import { fetchZhoushanOfficial } from './providers/zhoushanOfficial.js';
import {
  buildOfflineWeather,
  buildTideFromExtremes,
  computeDayTideSummary,
  deriveFallbackWarnings,
  fetchOpenMeteoBundle,
  generateHarmonicTide,
  scanExtremes,
  seasonalMarine,
  seasonalWaterTemp,
  tideHeightAt,
  waveLabelOf,
  weatherCodeToInfo,
} from './providers/fallback.js';
import {
  addDays,
  beijingMs,
  beijingNowParts,
  beijingPartsFromMs,
  buildAstronomy,
  calcSunTimes,
  chineseLunarDay,
  lunarInfo,
  nowBeijingISO,
  pad2,
  parseHHMM,
  round,
  weekdayName,
  weekdayOfDate,
  windDirLabel,
  windScaleFromMs,
} from './time.js';

function numOr(v, fallback) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeDeg(d) {
  const n = Math.round(numOr(d, 0));
  return ((n % 360) + 360) % 360;
}

/**
 * 物理估算溶氧量（mg/L，v1.4 校准）：
 * 标准饱和溶氧多项式 DO_sat(T) = 14.62 - 0.3898T + 0.006969T² - 0.00005897T³，
 * 海表考虑盐度系数约 0.85，再乘以实际水体溶氧饱和率（0.56~0.84 之间，
 * 受气压 P/1013.25、风力复氧、白天光合作用调节），最终夹紧在 4.8~8.0 mg/L，
 * 使冬季 5–12°C 水体溶氧自然落在 5.0~8.0 mg/L 的贴近实测区间。
 */
export function estimateDissolvedOxygen(waterTempC, pressureHpa, windSpeedMs, opts = {}) {
  const t = Math.min(35, Math.max(0, numOr(waterTempC, 15)));
  const freshSat = 14.62 - 0.3898 * t + 0.006969 * t * t - 0.00005897 * t * t * t;
  const seaSat = freshSat * 0.85;
  const hour = Number.isFinite(Number(opts.hour)) ? Number(opts.hour) : 12;
  const icon = String(opts.icon || '');
  const condition = String(opts.condition || '');
  // 白天光合作用增氧（6:00-18:00 正弦，晴天最强、阴雨最弱）
  let photo = 0;
  if (hour >= 6 && hour <= 18) {
    const sunCurve = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
    const weatherFactor =
      icon === 'sunny' || icon === 'partly-cloudy'
        ? 0.12
        : icon === 'cloudy' || icon === 'overcast' || /多云|阴/.test(condition)
          ? 0.06
          : 0.03;
    photo = sunCurve * weatherFactor;
  }
  // 风力复氧（0.10~0.32）与气压修正
  const windAeration = Math.min(0.32, Math.max(0.1, 0.1 + numOr(windSpeedMs, 4) * 0.035));
  const pFactor = Math.min(1.08, Math.max(0.88, numOr(pressureHpa, 1013.25) / 1013.25));
  const saturationRate = Math.min(0.84, Math.max(0.56, 0.52 + windAeration + (pFactor - 1) * 0.6 + photo));
  const doVal = seaSat * saturationRate;
  return round(Math.min(8.0, Math.max(4.8, doVal)), 1);
}

/** 体感温度舒适度标签 */
function tempComfortOf(tempC) {
  const t = Number(tempC);
  if (!Number.isFinite(t) || t < 0) return '很冷';
  if (t < 10) return '偏冷';
  if (t < 17) return '凉爽';
  if (t < 27) return '舒适';
  return '偏热';
}

/** 当前及未来 2 小时降水提示语 */
function buildRainNotice(hourlyWeather, refHour, condition, precipitationMm) {
  const start = Math.min(23, Math.max(0, Number.isFinite(Number(refHour)) ? Number(refHour) : 12));
  const slice = [];
  for (let i = start; i <= Math.min(23, start + 2); i += 1) {
    if (hourlyWeather[i]) slice.push(hourlyWeather[i]);
  }
  const maxProb = Math.max(0, ...slice.map((h) => numOr(h.precipProb, 0)));
  const totalPrecip = slice.reduce((a, h) => a + numOr(h.precipitationMm, 0), 0);
  const rainyCond = slice.some((h) => /雨|雪|雷/.test(String(h.condition || '')));
  const curRain = /雨|雪|雷/.test(String(condition || '')) || numOr(precipitationMm, 0) >= 0.1;
  const thunder = slice.some((h) => Number(h.code) >= 95 || h.icon === 'thunder' || String(h.condition || '').includes('雷'));
  if (totalPrecip >= 5 || thunder) {
    return '未来两小时有明显降水并可能伴有雷电，建议携带雨具并减少户外停留';
  }
  if (totalPrecip >= 0.1 || maxProb >= 50 || (rainyCond && maxProb >= 30)) {
    return '未来两小时预计有降水，建议携带雨具';
  }
  if (maxProb >= 30 || rainyCond || curRain) {
    return '未来两小时可能有零星小雨，建议备好雨具以防万一';
  }
  return '未来两小时不会下雨，放心出门吧';
}

function pressureChange24h(om, dateStr, refHour) {
  const map = om?.weather?.hourlyByKey;
  if (!map) return 0;
  const cur = map.get(`${dateStr}|${refHour}`)?.pressureHpa ?? om.weather?.current?.pressureHpa;
  const prev = map.get(`${addDays(dateStr, -1)}|${refHour}`)?.pressureHpa;
  if (Number.isFinite(Number(cur)) && Number.isFinite(Number(prev))) {
    return round(Number(cur) - Number(prev), 1);
  }
  return 0;
}

function buildHourlyWeatherList({
  useQWeather,
  qweather,
  om,
  dateStr,
  month,
  refHour,
  offline,
  station = null,
  allowNowApprox = true,
}) {
  const qwMap = qweather?.hourlyByKey || new Map();
  const omWeatherMap = om?.weather?.hourlyByKey || new Map();
  const omMarineMap = om?.marine?.hourlyByKey || new Map();
  const list = [];
  let lazyOffline = offline;

  for (let h = 0; h < 24; h += 1) {
    const key = `${dateStr}|${h}`;
    let base = null;
    if (useQWeather) {
      const qw = qwMap.get(key);
      if (qw) base = { ...qw };
    }
    if (!base && om?.weather) {
      const omw = omWeatherMap.get(key);
      if (omw) base = { ...omw };
    }
    if (!base && allowNowApprox && useQWeather && qweather?.now) {
      // 和风 24h 未覆盖该日期/小时时用实况值平滑近似
      const n = qweather.now;
      base = {
        hour: h,
        temp: n.temp,
        feelsLike: n.feelsLike,
        condition: n.condition,
        icon: n.icon,
        windDir: n.windDir,
        windDirDeg: n.windDirDeg,
        windSpeedMs: n.windSpeedMs,
        windGustMs: null,
        windScale: n.windScale,
        pressureHpa: n.pressureHpa,
        humidity: n.humidity,
        precipitationMm: n.precipitationMm,
        precipProb: 0,
        visibilityKm: n.visibilityKm,
        code: null,
      };
    }
    if (!base && lazyOffline) {
      const off = lazyOffline.hourly[h];
      base = { ...off };
    }
    if (!base) {
      // 最后兜底：季节默认（按站点/日期轻量生成一次）
      const st = station || { lat: 30.008, lng: 122.106, tideOffsetMin: 0 };
      lazyOffline = buildOfflineWeather(st, dateStr);
      base = { ...lazyOffline.hourly[h] };
    }

    const marineOm = omMarineMap.get(key);
    const waveFallback = seasonalMarine(month, base.windSpeedMs);
    const windGustMs = round(
      numOr(
        base.windGustMs,
        omWeatherMap.get(key)?.windGustMs ?? numOr(base.windSpeedMs, 0) * 1.45
      ),
      1
    );
    const windSpeedMs = round(numOr(base.windSpeedMs, 0), 1);
    const info = base.condition
      ? { condition: base.condition, icon: base.icon || mapIconFallback(base.condition) }
      : weatherCodeToInfo(base.code);

    list.push({
      hour: h,
      temp: round(numOr(base.temp, 15), 1),
      feelsLike: round(numOr(base.feelsLike, base.temp ?? 15), 1),
      condition: info.condition || '多云',
      icon: info.icon || 'cloudy',
      windDir: base.windDir || windDirLabel(base.windDirDeg),
      windDirDeg: numOr(base.windDirDeg, 45),
      windSpeedMs,
      windGustMs,
      windScale: windScaleFromMs(windSpeedMs),
      pressureHpa: Math.round(numOr(base.pressureHpa, 1013)),
      humidity: Math.round(numOr(base.humidity, 70)),
      precipitationMm: round(numOr(base.precipitationMm, 0), 1),
      precipProb: Math.round(numOr(base.precipProb, 0)),
      visibilityKm: round(numOr(base.visibilityKm, 15), 1),
      code: base.code ?? null,
      waveHeightM: round(numOr(marineOm?.waveHeightM, waveFallback.waveHeightM), 2),
      wavePeriodS: round(numOr(marineOm?.wavePeriodS, waveFallback.wavePeriodS), 1),
      waterTempC: round(numOr(marineOm?.waterTempC, seasonalWaterTemp(month)), 1),
    });
  }
  return list;
}

function mapIconFallback(condition) {
  const t = String(condition || '');
  if (t.includes('雷')) return 'thunder';
  if (t.includes('雪')) return 'snow';
  if (t.includes('雨')) return 'rain';
  if (t.includes('雾') || t.includes('霾')) return 'fog';
  if (t.includes('阴')) return 'overcast';
  if (t.includes('多云')) return 'cloudy';
  if (t.includes('晴间') || t.includes('少云')) return 'partly-cloudy';
  if (t.includes('晴')) return 'sunny';
  return 'cloudy';
}

function pickWorstCode(codes) {
  const list = (codes || []).map((c) => Number(c)).filter((c) => Number.isFinite(c));
  if (list.some((c) => c >= 95)) return 95;
  if (list.some((c) => [65, 66, 67, 82].includes(c))) return 65;
  if (list.some((c) => c === 45 || c === 48)) return 45;
  return list[0] ?? 2;
}

/**
 * 构建 15 天概览所需的逐日预报摘要（today 起 15 天，前 7 天同时服务 weekSummary）。
 * 复用本次已拉取的 Open-Meteo（16 天） / 和风 24h 数据，缺失日期回退内置季节模型，不产生额外网络请求。
 */
function buildWeekForecast({
  station,
  today,
  selectedDateStr,
  useQWeather,
  qweather,
  om,
  offline,
  selectedHourly,
  selectedWeather,
}) {
  const week = [];
  for (let i = 0; i < 15; i += 1) {
    const date = addDays(today, i);
    const month = Number(date.slice(5, 7));
    let hourly;
    if (date === selectedDateStr && Array.isArray(selectedHourly)) {
      hourly = selectedHourly;
    } else {
      hourly = buildHourlyWeatherList({
        useQWeather,
        qweather,
        om,
        dateStr: date,
        month,
        refHour: 12,
        offline: null,
        station,
        allowNowApprox: false,
      });
    }
    const rep = hourly[12] || hourly[0];
    let condition = rep.condition;
    let icon = rep.icon;
    let warnings;
    let pressureChange;
    if (date === selectedDateStr && selectedWeather) {
      condition = selectedWeather.condition;
      icon = selectedWeather.icon;
      warnings = selectedWeather.warnings || [];
      pressureChange = selectedWeather.pressureChange24h ?? 0;
    } else {
      const maxGust = Math.max(...hourly.map((h) => numOr(h.windGustMs, 0)));
      const maxWind = Math.max(...hourly.map((h) => numOr(h.windSpeedMs, 0)));
      const visList = hourly.map((h) => Number(h.visibilityKm)).filter((v) => Number.isFinite(v));
      const minVis = visList.length ? Math.min(...visList) : rep.visibilityKm;
      const worstCode = pickWorstCode(hourly.map((h) => h.code));
      warnings = deriveFallbackWarnings(worstCode, {
        windSpeedMs: maxWind,
        windGustMs: maxGust,
        visibilityKm: minVis,
      });
      pressureChange = round(
        (hourly[23]?.pressureHpa ?? rep.pressureHpa) - (hourly[0]?.pressureHpa ?? rep.pressureHpa),
        1
      );
    }
    week.push({
      date,
      condition,
      icon,
      representative: {
        temp: round(numOr(rep.temp, 15), 1),
        feelsLike: round(numOr(rep.feelsLike, rep.temp ?? 15), 1),
        condition: rep.condition,
        icon: rep.icon,
        windDir: rep.windDir,
        windDirDeg: normalizeDeg(rep.windDirDeg),
        windSpeedMs: round(numOr(rep.windSpeedMs, 4), 1),
        windGustMs: round(numOr(rep.windGustMs, 5), 1),
        windScale: rep.windScale ?? windScaleFromMs(rep.windSpeedMs),
        pressureHpa: Math.round(numOr(rep.pressureHpa, 1013)),
        humidity: Math.round(numOr(rep.humidity, 70)),
        precipitationMm: round(numOr(rep.precipitationMm, 0), 1),
        visibilityKm: round(numOr(rep.visibilityKm, 15), 1),
        waveHeightM: round(numOr(rep.waveHeightM, 0.5), 2),
        wavePeriodS: round(numOr(rep.wavePeriodS, 5), 1),
        waterTempC: round(numOr(rep.waterTempC, seasonalWaterTemp(month)), 1),
      },
      hourly,
      warnings,
      pressureChange24h: pressureChange,
    });
  }
  return week;
}

/* ------------------------------------------------------------------ */
/* 舟山引航站实测水位基准校准                                           */
/* ------------------------------------------------------------------ */

const MAX_CALIBRATION_AGE_MS = 3 * 3600 * 1000;
const MAX_CALIBRATION_OFFSET_M = 2.5;

/**
 * 解析舟山引航站观测时间字符串（北京时间）为 UTC 毫秒。
 * 支持 "YYYY-MM-DD HH:MM(:SS)" 或 "HH:MM"（按今日北京时间解析）。
 */
export function parseOfficialObservedMs(observedAt, todayDateStr) {
  if (typeof observedAt !== 'string' || !observedAt.trim()) return null;
  const s = observedAt.trim();
  const full = /^(\d{4})-(\d{2})-(\d{2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (full) {
    const dStr = `${full[1]}-${full[2]}-${full[3]}`;
    const hh = Number(full[4]);
    const mm = Number(full[5]);
    const ss = full[6] ? Number(full[6]) : 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return beijingMs(dStr, hh, mm) + ss * 1000;
    }
  }
  const hm = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (hm && todayDateStr) {
    const hh = Number(hm[1]);
    const mm = Number(hm[2]);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return beijingMs(todayDateStr, hh, mm);
    }
  }
  return null;
}

/**
 * 将舟山引航站实时实测水位与调和潮汐模型进行垂直基准对齐：
 * 仅做常数基准平移（不改变涨落趋势与潮差），使主潮位、下一极值、24h 与 7 天曲线完全统一。
 */
export function calibrateHarmonicTideWithOfficial({
  tide,
  station,
  official,
  todayDateStr,
  nowMs = Date.now(),
}) {
  const rawCurrentHeight = tide.currentHeight;
  const officialAvailable =
    Boolean(official?.available) && Number.isFinite(Number(official?.realtimeWaterLevelCm));
  const officialM = officialAvailable ? round(Number(official.realtimeWaterLevelCm) / 100, 2) : null;

  const baseMeta = {
    applied: false,
    offsetM: 0,
    portName: official?.portName || null,
    observedHeightM: officialM,
    observedAt: official?.observedAt || null,
    rawModelHeightM: rawCurrentHeight,
  };

  if (!officialAvailable || officialM == null) {
    tide.calibration = baseMeta;
    return 0;
  }

  const observedMs = parseOfficialObservedMs(official.observedAt, todayDateStr) ?? nowMs;
  if (Math.abs(nowMs - observedMs) > MAX_CALIBRATION_AGE_MS) {
    tide.calibration = baseMeta;
    return 0;
  }

  const modelAtObserved = tideHeightAt(station, observedMs);
  let offsetM = round(officialM - modelAtObserved, 2);
  if (!Number.isFinite(offsetM) || Math.abs(offsetM) > MAX_CALIBRATION_OFFSET_M) {
    tide.calibration = baseMeta;
    return 0;
  }

  // 若负向偏移过大，限制偏移避免潮位被裁成负值导致曲线折平
  if (offsetM < 0) {
    const minH = Math.min(
      tide.currentHeight,
      ...tide.hourly.map((h) => h.height),
      ...tide.extremes.map((e) => e.height),
      tide.nextEvent ? tide.nextEvent.height : Infinity
    );
    const minAllowedOffset = round(0.05 - minH, 2);
    if (offsetM < minAllowedOffset) offsetM = Math.min(0, minAllowedOffset);
  }

  const shift = (val) => round(Number(val) + offsetM, 2);
  tide.currentHeight = shift(tide.currentHeight);
  if (tide.nextEvent && Number.isFinite(Number(tide.nextEvent.height))) {
    tide.nextEvent = { ...tide.nextEvent, height: shift(tide.nextEvent.height) };
  }
  tide.extremes = tide.extremes.map((e) => ({ ...e, height: shift(e.height) }));
  tide.hourly = tide.hourly.map((h) => ({ ...h, height: shift(h.height) }));
  tide.calibration = {
    applied: true,
    offsetM,
    portName: official.portName || null,
    observedHeightM: officialM,
    observedAt: official.observedAt || null,
    rawModelHeightM: rawCurrentHeight,
  };
  return offsetM;
}

/**
 * 构建（并缓存）指定站点 + 日期的统一数据。
 * @param {{station: object, dateStr: string, auth: {key: string|null, host: string|null}}} params
 */
export async function getDashboardData({ station, dateStr, auth = {} }) {
  const key = auth.key ? String(auth.key).trim() : '';
  const host = normalizeQWeatherHost(auth.host);
  const keyHash = hashCredentials(key, host);
  const cacheKey = dashboardCacheKey(station.id, dateStr, keyHash);
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const now = beijingNowParts();
  const isToday = dateStr === now.dateStr;
  const refHour = now.hour;
  const refMinute = now.minute;
  const month = Number(dateStr.slice(5, 7));
  const tideOpts = { refHour, refMinute, isToday };

  const [official, qweather, om] = await Promise.all([
    fetchZhoushanOfficial({ station }),
    key ? fetchQWeather({ key, host, station, dateStr }) : Promise.resolve(null),
    fetchOpenMeteoBundle(station, dateStr),
  ]);

  const qwHourlyMap = qweather?.hourlyByKey || new Map();
  const qwHasDateHourly = [...qwHourlyMap.keys()].some((k) => k.startsWith(`${dateStr}|`));
  const useQWeather = Boolean(qweather && (qweather.now || qwHasDateHourly));
  const omWeatherOk = Boolean(om.weather && om.weather.ok);

  let sourceMode;
  if (useQWeather) sourceMode = 'qweather';
  else if (omWeatherOk) sourceMode = 'fallback-live';
  else sourceMode = 'fallback-offline';

  const offline = sourceMode === 'fallback-offline' ? buildOfflineWeather(station, dateStr) : null;
  const lunar = lunarInfo(dateStr);
  const localSun = calcSunTimes(station.lat, station.lng, dateStr);

  /* ---------------- 潮汐 ---------------- */
  let tide = null;
  let tideSource = '';
  let tideFromQWeather = false;
  let tideDatumOffsetM = 0;
  if (useQWeather && qweather.tideExtremes) {
    tide = buildTideFromExtremes(station, dateStr, qweather.tideExtremes, tideOpts);
    if (tide) {
      tideSource = '和风天气潮汐';
      tideFromQWeather = true;
      tide.calibration = {
        applied: false,
        offsetM: 0,
        portName: official?.portName || null,
        observedHeightM:
          official?.available && Number.isFinite(Number(official.realtimeWaterLevelCm))
            ? round(Number(official.realtimeWaterLevelCm) / 100, 2)
            : null,
        observedAt: official?.observedAt || null,
        rawModelHeightM: tide.currentHeight,
      };
    }
  }
  if (!tide) {
    tide = generateHarmonicTide(station, dateStr, tideOpts);
    tideDatumOffsetM = calibrateHarmonicTideWithOfficial({
      tide,
      station,
      official,
      todayDateStr: now.dateStr,
    });
    tideSource = tide.calibration?.applied
      ? '舟山半日潮模型（引航站实测校准）'
      : '舟山半日潮推算模型';
  }

  /* ---------------- 逐小时天气/海况 ---------------- */
  const hourlyWeather = buildHourlyWeatherList({
    useQWeather,
    qweather,
    om,
    dateStr,
    month,
    refHour,
    offline,
    station,
  });

  /* ---------------- 当前天气 ---------------- */
  let weather;
  let weatherSource;
  if (useQWeather) {
    weatherSource = '和风天气 QWeather 实况';
    const qn = isToday ? (qweather.now || null) : null;
    const omCur = isToday ? (om.weather?.current || null) : null;
    const refKey = `${dateStr}|${isToday ? refHour : 12}`;
    const omHour = om.weather?.hourlyByKey?.get(refKey) || null;
    const fallbackHour = hourlyWeather[Math.min(23, Math.max(0, isToday ? refHour : 12))];
    const base = qn || omCur || fallbackHour;
    const windSpeedMs = round(numOr(base.windSpeedMs, 4), 1);
    const windGustMs = round(
      numOr(
        qn && omCur && isToday ? omCur.windGustMs : null,
        omHour?.windGustMs ?? fallbackHour?.windGustMs ?? windSpeedMs * 1.45
      ),
      1
    );
    const sun = qweather.sun || om.weather?.sun || localSun;
    weather = {
      temp: round(numOr(base.temp, 15), 1),
      feelsLike: round(numOr(base.feelsLike, base.temp ?? 15), 1),
      condition: base.condition || '多云',
      icon: base.icon || mapIconFallback(base.condition),
      windDir: base.windDir || windDirLabel(base.windDirDeg),
      windDirDeg: normalizeDeg(base.windDirDeg),
      windSpeedMs,
      windGustMs,
      windScale: windScaleFromMs(windSpeedMs),
      pressureHpa: Math.round(numOr(base.pressureHpa, 1013)),
      pressureChange24h: pressureChange24h(om, dateStr, isToday ? refHour : 12),
      humidity: Math.round(numOr(base.humidity, 70)),
      precipitationMm: round(numOr(base.precipitationMm, 0), 1),
      visibilityKm: round(numOr(base.visibilityKm, 15), 1),
      sunrise: sun.sunrise,
      sunset: sun.sunset,
      moonPhase: qweather.moonPhase || lunar.moonPhase,
      warnings: qweather.warnings || [],
    };
  } else if (omWeatherOk) {
    weatherSource = 'Open-Meteo 实况';
    const fallbackHour = hourlyWeather[Math.min(23, Math.max(0, isToday ? refHour : 12))];
    const cur = isToday ? om.weather.current : fallbackHour;
    const sun = om.weather.sun || localSun;
    const windSpeedMs = round(numOr(cur.windSpeedMs, fallbackHour.windSpeedMs), 1);
    const windGustMs = round(numOr(cur.windGustMs, fallbackHour.windGustMs), 1);
    const visibilityKm = round(numOr(cur.visibilityKm, fallbackHour.visibilityKm), 1);
    const warnings = deriveFallbackWarnings(cur.code, {
      windSpeedMs,
      windGustMs,
      visibilityKm,
    });
    weather = {
      temp: round(numOr(cur.temp, fallbackHour.temp), 1),
      feelsLike: round(numOr(cur.feelsLike, fallbackHour.feelsLike), 1),
      condition: cur.condition || fallbackHour.condition,
      icon: cur.icon || fallbackHour.icon,
      windDir: cur.windDir || windDirLabel(cur.windDirDeg),
      windDirDeg: normalizeDeg(cur.windDirDeg ?? fallbackHour.windDirDeg),
      windSpeedMs,
      windGustMs,
      windScale: windScaleFromMs(windSpeedMs),
      pressureHpa: Math.round(numOr(cur.pressureHpa, fallbackHour.pressureHpa)),
      pressureChange24h: pressureChange24h(om, dateStr, isToday ? refHour : 12),
      humidity: Math.round(numOr(cur.humidity, fallbackHour.humidity)),
      precipitationMm: round(numOr(cur.precipitationMm, 0), 1),
      visibilityKm,
      sunrise: sun.sunrise,
      sunset: sun.sunset,
      moonPhase: lunar.moonPhase,
      warnings,
    };
  } else {
    weatherSource = '内置季节模型（离线兜底）';
    const off = offline.weather;
    weather = {
      ...off,
      sunrise: off.sunrise || localSun.sunrise,
      sunset: off.sunset || localSun.sunset,
      moonPhase: lunar.moonPhase,
      warnings: [],
    };
  }

  // v1.1：风向角度（0-359）与天文信息（农历/月相/月出月落/晨昏/日照时长）
  weather.windDirDeg = normalizeDeg(weather.windDirDeg);
  weather.astronomy = buildAstronomy({
    lat: station.lat,
    lng: station.lng,
    dateStr,
    sunrise: weather.sunrise,
    sunset: weather.sunset,
  });
  // v1.2：当前及未来 2 小时降水提示语
  weather.rainNotice = buildRainNotice(
    hourlyWeather,
    isToday ? refHour : 12,
    weather.condition,
    weather.precipitationMm
  );
  // v1.4.1：连续 7 天（168h + 边界锚点）无缝潮汐（与实测基准校准保持一致）
  tide.multiDay = buildMultiDayTide({
    station,
    dateStr,
    today: now.dateStr,
    tide,
    tideFromQWeather,
    useQWeather,
    qweather,
    weather,
    datumOffsetM: tideDatumOffsetM,
  });

  /* ---------------- 当前海况 ---------------- */
  const marineCurKey = `${dateStr}|${isToday ? refHour : 12}`;
  const marineOmCur = isToday ? (om.marine?.current || {}) : {};
  const marineOmHour = om.marine?.hourlyByKey?.get(marineCurKey) || {};
  const fallbackMarine = seasonalMarine(month, weather.windSpeedMs);
  const marine = {
    waveHeightM: round(
      numOr(marineOmCur.waveHeightM, numOr(marineOmHour.waveHeightM, fallbackMarine.waveHeightM)),
      2
    ),
    wavePeriodS: round(
      numOr(marineOmCur.wavePeriodS, numOr(marineOmHour.wavePeriodS, fallbackMarine.wavePeriodS)),
      1
    ),
    waterTempC: round(
      numOr(marineOmCur.waterTempC, numOr(marineOmHour.waterTempC, seasonalWaterTemp(month))),
      1
    ),
  };

  const meta = {
    stationId: station.id,
    stationName: station.name,
    date: dateStr,
    updatedAt: nowBeijingISO(),
    sourceMode,
    sources: {
      tide: tideSource,
      weather: weatherSource,
      official: {
        available: Boolean(official?.available),
        name: official?.name || '舟山海洋预报 / 引航站',
        portName: official?.portName ?? null,
        realtimeWaterLevelCm: official?.realtimeWaterLevelCm ?? null,
        observedAt: official?.observedAt ?? null,
        note: official?.note || '官方实况暂未连通，当前展示主模型数据',
      },
    },
  };

  const data = {
    meta,
    tide,
    weather,
    marine,
    hourlyWeather,
    weekForecast: buildWeekForecast({
      station,
      today: now.dateStr,
      selectedDateStr: dateStr,
      useQWeather,
      qweather,
      om,
      offline,
      selectedHourly: hourlyWeather,
      selectedWeather: weather,
    }),
    station,
    dateStr,
    isToday,
    refHour,
    refMinute,
    nowParts: now,
  };
  // v1.5：连续 7 天（168h）逐小时天气明细
  data.hourlyDetail7d = buildHourlyDetail7d(data, { useQWeather, qweather, om });

  cache.set(cacheKey, data);
  return data;
}

/** 数据源指纹（供调试/测试） */
export function credentialFingerprint(auth = {}) {
  const key = auth.key ? String(auth.key).trim() : '';
  return hashCredentials(key, normalizeQWeatherHost(auth.host));
}

/* ------------------------------------------------------------------ */
/* v1.1：逐小时明细（hourlyDetail）                                     */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* v1.4.1：连续 3 天（72 小时 + 边界点）无缝潮汐数据                     */
/* ------------------------------------------------------------------ */

function tideTypeFromClass(cls) {
  if (cls === '大潮') return '活汛·大潮';
  if (cls === '中潮') return '活汛·中潮';
  return '死汛·小潮';
}

/**
 * 生成 tide.multiDay：days(3) + hourly(73) + extremes（连续 3 天全部高/低潮极值）。
 * - 默认基于舟山调和模型，跨日天然连续；
 * - 若和风潮汐可用，优先采用对应日期的和风潮汐，缺失日期以调和模型补齐，
 *   并在混合数据源的日界处做斜率锚定平滑，避免午夜跳变；
 * - 纯调和路径耗时约 1-3ms。
 */
export function buildMultiDayTide({
  station,
  dateStr,
  today,
  tide,
  tideFromQWeather = false,
  useQWeather = false,
  qweather = null,
  weather = {},
  datumOffsetM = 0,
}) {
  const DAYS = 7; // v1.5：连续 7 天（168h + 第 8 天 00:00 边界锚点）
  const safeOffset = Number.isFinite(Number(datumOffsetM)) ? Number(datumOffsetM) : 0;
  const shiftHarmonic = (h) => round(round(h, 2) + safeOffset, 2);
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(dateStr, i));
  const spanStart = beijingMs(dateStr, 0);
  const dayTides = [
    {
      isHarmonic: !tideFromQWeather,
      hourly: tide.hourly,
      inDayExtremes: tideFromQWeather ? tide.inDayExtremes || null : null,
      tideType: tide.tideType,
    },
  ];

  for (let d = 1; d < DAYS; d += 1) {
    const dd = dates[d];
    let dayTide = null;
    if (useQWeather && qweather?.tideExtremes) {
      try {
        dayTide = buildTideFromExtremes(station, dd, qweather.tideExtremes, {
          isToday: false,
          refHour: 12,
          refMinute: 0,
        });
      } catch {
        dayTide = null;
      }
    }
    if (dayTide) {
      dayTides.push({
        isHarmonic: false,
        hourly: dayTide.hourly,
        inDayExtremes: dayTide.inDayExtremes || null,
        tideType: dayTide.tideType,
      });
    } else {
      const dStart = beijingMs(dd, 0);
      const hourly = [];
      for (let h = 0; h < 24; h += 1) {
        hourly.push({
          hour: `${pad2(h)}:00`,
          height: shiftHarmonic(tideHeightAt(station, dStart + h * 3600000)),
          trend: 'slack',
        });
      }
      const cls = computeDayTideSummary(station, dd).tideClass;
      dayTides.push({
        isHarmonic: true,
        hourly,
        inDayExtremes: null,
        tideType: tideTypeFromClass(cls),
      });
    }
  }

  // 组装 169 个逐小时潮高（0..167 为 7 天完整 168 小时，168 为第 8 天 00:00 边界锚点）
  const heights = [];
  for (let d = 0; d < DAYS; d += 1) {
    const dayHeights = dayTides[d].hourly.map((h) => round(Number(h?.height ?? 0), 2));
    let offset = 0;
    if (
      d > 0 &&
      (!dayTides[d - 1].isHarmonic || !dayTides[d].isHarmonic) &&
      heights.length >= 2
    ) {
      const prevLast = heights[heights.length - 1];
      const prevPrev = heights[heights.length - 2];
      const expectedNext = prevLast + (prevLast - prevPrev);
      const anchor = expectedNext - dayHeights[0];
      if (Math.abs(anchor) > 0.03) offset = anchor;
    }
    for (let h = 0; h < 24; h += 1) {
      const adj =
        offset === 0 ? dayHeights[h] : round(dayHeights[h] + offset * (1 - h / 24), 2);
      heights.push(adj);
    }
  }
  if (dayTides[DAYS - 1].isHarmonic) {
    heights.push(shiftHarmonic(tideHeightAt(station, spanStart + DAYS * 24 * 3600000)));
  } else {
    const last = heights.length - 1;
    heights.push(round(heights[last] + (heights[last] - heights[last - 1]), 2));
  }

  const trendOfDiff = (diff) => (diff > 0.02 ? 'rising' : diff < -0.02 ? 'falling' : 'slack');
  const hourly = [];
  const totalHours = DAYS * 24;
  for (let i = 0; i <= totalHours; i += 1) {
    const dayIndex = Math.floor(i / 24);
    const date = dayIndex < DAYS ? dates[dayIndex] : addDays(dateStr, dayIndex);
    let diff;
    if (i === 0) diff = heights[1] - heights[0];
    else if (i === totalHours) diff = heights[totalHours] - heights[totalHours - 1];
    else diff = (heights[i + 1] - heights[i - 1]) / 2;
    hourly.push({
      index: i,
      dayIndex,
      date,
      hour: `${pad2(i % 24)}:00`,
      height: heights[i],
      trend: trendOfDiff(diff),
    });
  }

  // 连续 7 天全部高/低潮极值
  const extremes = [];
  const pushExtreme = (dayIndex, date, type, time, height) => {
    const minutes = parseHHMM(time);
    if (minutes == null) return;
    extremes.push({
      dayIndex,
      date,
      type,
      time,
      hourFloat: round(dayIndex * 24 + minutes / 60, 2),
      height: round(Number(height), 2),
    });
  };
  const allHarmonic = dayTides.every((t) => t.isHarmonic);
  if (allHarmonic) {
    const evs = scanExtremes(station, spanStart, spanStart + totalHours * 3600000 - 60000);
    for (const ev of evs) {
      const dayIndex = Math.floor((ev.ms - spanStart) / 86400000);
      if (dayIndex < 0 || dayIndex >= DAYS) continue;
      const p = beijingPartsFromMs(ev.ms);
      pushExtreme(
        dayIndex,
        dates[dayIndex],
        ev.type,
        `${pad2(p.hour)}:${pad2(p.minute)}`,
        shiftHarmonic(ev.height)
      );
    }
  } else {
    for (let d = 0; d < DAYS; d += 1) {
      if (dayTides[d].isHarmonic) {
        const dayStart = beijingMs(dates[d], 0);
        const evs = scanExtremes(station, dayStart, dayStart + 24 * 3600000 - 60000);
        for (const ev of evs) {
          const p = beijingPartsFromMs(ev.ms);
          pushExtreme(
            d,
            dates[d],
            ev.type,
            `${pad2(p.hour)}:${pad2(p.minute)}`,
            shiftHarmonic(ev.height)
          );
        }
      } else {
        for (const e of dayTides[d].inDayExtremes || []) {
          pushExtreme(d, dates[d], e.type, e.time, e.height);
        }
      }
    }
  }
  extremes.sort((a, b) => a.hourFloat - b.hourFloat || (a.type === b.type ? 0 : a.type === 'high' ? -1 : 1));
  const seen = new Set();
  const uniqExtremes = extremes.filter((e) => {
    const k = `${e.dayIndex}|${e.type}|${e.time}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const startIsToday = dateStr === today;
  const days = dates.map((d, idx) => {
    const localSun = calcSunTimes(station.lat, station.lng, d);
    const sun = idx === 0 ? { sunrise: weather.sunrise, sunset: weather.sunset } : localSun;
    const weekday = weekdayOfDate(d);
    return {
      dayIndex: idx,
      date: d,
      label: startIsToday && idx < 3 ? ['今天', '明天', '后天'][idx] : weekdayName(weekday),
      shortDate: `${d.slice(5, 7)}/${d.slice(8, 10)}`,
      weekday: weekdayName(weekday),
      sunrise: sun.sunrise || localSun.sunrise,
      sunset: sun.sunset || localSun.sunset,
      tideType: idx === 0 ? tide.tideType : dayTides[idx].tideType,
    };
  });

  return { days, hourly, extremes: uniqExtremes };
}

/** 计算单日 24 小时明细行（供 hourlyDetail 与 hourlyDetail7d 复用） */
function computeHourlyDetailRows({
  hourlyWeather,
  tideHourly,
  tideExtremes,
  fallbackWaterTempC = 15,
}) {
  const extremes = (tideExtremes || [])
    .map((e) => ({ ...e, minute: parseHHMM(e.time) }))
    .filter((e) => e.minute != null);
  const detail = [];
  let prevDoxygen = null;
  let prevWaterTemp = null;
  for (let h = 0; h < 24; h += 1) {
    const tw = hourlyWeather[h];
    const tideHour = tideHourly[h] || { height: 0, trend: 'slack' };
    const prevH = h > 0 ? tideHourly[h - 1]?.height : tideHourly[h]?.height;
    const nextH = h < 23 ? tideHourly[h + 1]?.height : tideHourly[h]?.height;
    const dt = h > 0 && h < 23 ? 2 : 1;
    const rate = (nextH - prevH) / dt;
    const pressurePrev = h > 0 ? hourlyWeather[h - 1].pressureHpa : hourlyWeather[0].pressureHpa;
    const pressureDelta = h === 0 ? 0 : round(tw.pressureHpa - pressurePrev, 1);
    const inHour = extremes.filter((e) => Math.floor(e.minute / 60) === h);
    let isExtreme = null;
    if (inHour.length) {
      const best = inHour
        .slice()
        .sort((a, b) => Math.abs(a.minute - (h * 60 + 30)) - Math.abs(b.minute - (h * 60 + 30)))[0];
      isExtreme = { type: best.type, time: best.time, height: best.height };
    }
    // v1.2：溶氧、体感、降水概率、温变与舒适度
    const feelsLike = round(numOr(tw.feelsLike, tw.temp), 1);
    const waterTempC = round(numOr(tw.waterTempC, fallbackWaterTempC ?? 15), 1);
    const doxygen = estimateDissolvedOxygen(waterTempC, tw.pressureHpa, tw.windSpeedMs, {
      hour: h,
      icon: tw.icon,
      condition: tw.condition,
    });
    const doxygenDelta = h === 0 || prevDoxygen == null ? 0 : round(doxygen - prevDoxygen, 1);
    const waterTempDelta = h === 0 || prevWaterTemp == null ? 0 : round(waterTempC - prevWaterTemp, 1);
    prevDoxygen = doxygen;
    prevWaterTemp = waterTempC;
    detail.push({
      hour: `${pad2(h)}:00`,
      temp: round(tw.temp, 1),
      feelsLike,
      humidity: Math.round(tw.humidity),
      condition: tw.condition,
      icon: tw.icon,
      pressureHpa: Math.round(tw.pressureHpa),
      pressureDelta,
      windDir: tw.windDir,
      windDirDeg: normalizeDeg(tw.windDirDeg),
      windSpeedMs: round(tw.windSpeedMs, 1),
      windSpeedKmh: round(tw.windSpeedMs * 3.6, 1),
      windGustMs: round(tw.windGustMs, 1),
      windGustKmh: round(tw.windGustMs * 3.6, 1),
      windScale: tw.windScale ?? windScaleFromMs(tw.windSpeedMs),
      precipitationMm: round(tw.precipitationMm, 1),
      precipProb: Math.round(Math.min(100, Math.max(0, numOr(tw.precipProb, 0)))),
      waveHeightM: round(tw.waveHeightM, 2),
      wavePeriodS: round(tw.wavePeriodS, 1),
      waveLabel: waveLabelOf(tw.waveHeightM),
      waterTempC,
      dissolvedOxygenMgL: doxygen,
      dissolvedOxygenDelta: doxygenDelta,
      waterTempDelta,
      tempComfort: tempComfortOf(feelsLike),
      tideHeight: round(tideHour.height, 2),
      tideRateMh: round(rate, 2),
      tideTrend: tideHour.trend,
      isExtreme,
    });
  }
  return detail;
}

export function buildHourlyDetail(data) {
  return computeHourlyDetailRows({
    hourlyWeather: data.hourlyWeather,
    tideHourly: data.tide?.hourly || [],
    tideExtremes: data.tide?.extremes || [],
    fallbackWaterTempC: data.marine?.waterTempC ?? 15,
  });
}

/**
 * v1.5：连续 7 天（168 小时）逐小时天气明细。
 * - 覆盖 [date, date+1, ..., date+6] 共 7 整天；
 * - 前 24 项与 hourlyDetail 完全一致；
 * - 优先复用本次已拉取的 Open-Meteo / 和风逐小时数据，超出预报范围时平滑回退内置季节规律模型；
 * - 潮汐取自 tide.multiDay，保证与 7 天潮汐曲线一致。
 */
export function buildHourlyDetail7d(data, ctx = {}) {
  const { station, dateStr, tide, marine } = data;
  const md = tide?.multiDay;
  if (!md || !Array.isArray(md.hourly)) return [];
  const today = data.nowParts?.dateStr || beijingNowParts().dateStr;
  const baseIsToday = dateStr === today;
  const { useQWeather = false, qweather = null, om = null } = ctx;
  const day0Rows = buildHourlyDetail(data);
  const fallbackWaterTempC = marine?.waterTempC ?? 15;
  const result = [];

  for (let d = 0; d < 7; d += 1) {
    const dDate = addDays(dateStr, d);
    const weekdayNum = weekdayOfDate(dDate);
    const weekdayStr = weekdayName(weekdayNum);
    const dayLabel = baseIsToday && d < 3 ? ['今天', '明天', '后天'][d] : weekdayStr;
    const shortDate = `${dDate.slice(5, 7)}/${dDate.slice(8, 10)}`;
    let rows;
    if (d === 0) {
      rows = day0Rows;
    } else {
      const month = Number(dDate.slice(5, 7));
      const dayHourly = buildHourlyWeatherList({
        useQWeather,
        qweather,
        om,
        dateStr: dDate,
        month,
        refHour: 12,
        offline: null,
        station,
        allowNowApprox: false,
      });
      const tideHourly = [];
      for (let h = 0; h < 24; h += 1) {
        const pt = md.hourly[d * 24 + h];
        tideHourly.push({
          hour: `${pad2(h)}:00`,
          height: pt?.height ?? 0,
          trend: pt?.trend ?? 'slack',
        });
      }
      const tideExtremes = (md.extremes || [])
        .filter((e) => e.dayIndex === d)
        .map((e) => ({ type: e.type, time: e.time, height: e.height }));
      rows = computeHourlyDetailRows({
        hourlyWeather: dayHourly,
        tideHourly,
        tideExtremes,
        fallbackWaterTempC,
      });
    }
    for (let h = 0; h < 24; h += 1) {
      result.push({
        index: d * 24 + h,
        dayIndex: d,
        date: dDate,
        dayLabel,
        shortDate,
        weekday: weekdayStr,
        ...rows[h],
      });
    }
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* v1.1：整月潮汐日历（/api/calendar）                                  */
/* ------------------------------------------------------------------ */

export function getCalendar({ station, month }) {
  const cacheKey = `calendar|${station.id}|${month}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const days = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const date = `${month}-${pad2(d)}`;
    const weekday = new Date(Date.UTC(year, mon - 1, d)).getUTCDay();
    const lunarDay = chineseLunarDay(lunarInfo(date).lunarDay);
    const summary = computeDayTideSummary(station, date);
    days.push({
      date,
      day: d,
      weekday,
      lunarDay,
      tideClass: summary.tideClass,
      tidalRange: summary.tidalRange,
      maxHigh: summary.maxHigh,
      minLow: summary.minLow,
    });
  }
  const result = {
    stationId: station.id,
    stationName: station.name,
    month,
    days,
  };
  cache.set(cacheKey, result);
  return result;
}
