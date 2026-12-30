import type {
  AstronomyData,
  CalendarDayItem,
  CalendarResponse,
  DashboardResponse,
  GoldenWindow,
  HourlyDetail7dItem,
  HourlyDetailExtreme,
  HourlyDetailPoint,
  SpeciesFactorBreakdown,
  SpeciesForecastItem,
  SpeciesRatingLabel,
  Station,
  TideClass,
  TideMultiDayData,
  TideMultiDayDay,
  TideMultiDayExtreme,
  TideMultiDayHourlyPoint,
  WeekSummaryItem,
} from '../types/api';
import {
  DEFAULT_STATIONS,
  SPECIES_IMAGE_MAP,
  SPECIES_ORDER,
  STATION_TIME_OFFSETS_MIN,
  addDaysToDateString,
  getBeijingDateString,
  getBeijingNowParts,
} from './constants';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function formatHM(totalMinutes: number): string {
  const m = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function parseTimeToMinutes(timeStr: string, fallbackMin: number): number {
  const [hh, mm] = (timeStr || '').split(':').map(Number);
  if (Number.isNaN(hh)) return fallbackMin;
  return hh * 60 + (Number.isNaN(mm) ? 0 : mm);
}

const LUNAR_DAYS = [
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];

const WEEKDAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/**
 * Accurate synodic moon age (0 .. 29.53 days) anchored at 2000-01-06 18:14 UTC new moon.
 */
export function computeMoonAgeDays(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const ts = Date.UTC(y || 2026, (m || 1) - 1, d || 1, 4, 0, 0);
  const synodic = 29.53058867;
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14, 0);
  const diffDays = (ts - knownNewMoon) / 86_400_000;
  const age = ((diffDays % synodic) + synodic) % synodic;
  return round1(age);
}

export function getLunarInfo(dateStr: string): {
  lunarDate: string;
  lunarDayShort: string;
  lunarDayNumber: number;
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 4, 0, 0));

  try {
    const fmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      month: 'long',
      day: 'numeric',
      timeZone: 'Asia/Shanghai',
    });
    const parts = fmt.formatToParts(dt);
    const monthPart = parts.find((p) => p.type === 'month')?.value ?? '';
    const dayRaw = parts.find((p) => p.type === 'day')?.value ?? '';
    const dayNum = parseInt(dayRaw.replace(/\D/g, ''), 10);
    if (Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= 30) {
      const dayShort = LUNAR_DAYS[dayNum - 1];
      const cleanMonth = monthPart.includes('月') ? monthPart : `${monthPart}月`;
      return {
        lunarDate: `${cleanMonth}${dayShort}`,
        lunarDayShort: dayNum === 1 ? cleanMonth : dayShort,
        lunarDayNumber: dayNum,
      };
    }
  } catch {
    // Fallback to synodic calculation below
  }

  const age = computeMoonAgeDays(dateStr);
  const dayNum = clamp(Math.floor(age) + 1, 1, 30);
  const dayShort = LUNAR_DAYS[dayNum - 1];
  return {
    lunarDate: `农历${dayShort}`,
    lunarDayShort: dayShort,
    lunarDayNumber: dayNum,
  };
}

export function moonPhaseNameFromAge(ageDays: number): string {
  if (ageDays < 1.5 || ageDays >= 28.2) return '新月';
  if (ageDays < 6.4) return '蛾眉月';
  if (ageDays < 8.4) return '上弦月';
  if (ageDays < 13.5) return '盈凸月';
  if (ageDays < 16.0) return '满月';
  if (ageDays < 21.0) return '亏凸月';
  if (ageDays < 23.2) return '下弦月';
  return '残月';
}

export function windDirToDegrees(dir: string): number {
  const s = (dir || '').trim();
  const map: Array<[string, number]> = [
    ['东北偏北', 22],
    ['东北偏东', 67],
    ['东南偏东', 112],
    ['东南偏南', 157],
    ['西南偏南', 202],
    ['西南偏西', 247],
    ['西北偏西', 292],
    ['西北偏北', 337],
    ['东北', 45],
    ['东南', 135],
    ['西南', 225],
    ['西北', 315],
    ['北', 0],
    ['东', 90],
    ['南', 180],
    ['西', 270],
  ];
  for (const [key, deg] of map) {
    if (s.includes(key)) return deg;
  }
  return 45;
}

export function waveLabelFromHeight(m: number): string {
  if (m < 0.3) return '微浪';
  if (m < 0.8) return '轻浪';
  if (m < 1.25) return '轻中浪';
  if (m < 2.0) return '中浪';
  if (m < 2.5) return '大浪';
  return '巨浪';
}

export function getTempComfort(tempC: number): string {
  if (tempC < 8) return '很冷';
  if (tempC < 13) return '偏冷';
  if (tempC < 19) return '凉爽';
  if (tempC <= 26) return '舒适';
  return '偏热';
}

/**
 * Physical dissolved oxygen estimation (SPEC v1.4 §11.2):
 * DO_sat(T) = 14.62 - 0.3898*T + 0.006969*T^2 - 0.00005897*T^3
 * multiplied by realistic natural saturation ratio (0.58 ~ 0.86) modulated by
 * wind aeration, atmospheric pressure, and daytime photosynthesis.
 */
export function estimateDissolvedOxygen(
  waterTempC: number,
  pressureHpa: number,
  windSpeedMs: number,
  hour: number
): number {
  const t = clamp(waterTempC, 0, 35);
  const doSat = 14.62 - 0.3898 * t + 0.006969 * t * t - 0.00005897 * t * t * t;
  const windFactor = Math.min(0.09, windSpeedMs * 0.011);
  const pressureFactor = clamp((pressureHpa - 1013) * 0.002, -0.04, 0.04);
  const photoFactor = Math.sin(((hour - 8) / 24) * Math.PI * 2) * 0.055;
  const satRatio = clamp(0.66 + windFactor + pressureFactor + photoFactor, 0.58, 0.86);
  return round2(clamp(doSat * satRatio, 3.2, 8.8));
}

export function scoreToSpeciesRating(score: number, blocked = false): {
  ratingLabel: SpeciesRatingLabel;
  fishIcons: 1 | 2 | 3;
  activity: string;
} {
  if (blocked || score <= 37) {
    return { ratingLabel: '谨慎', fishIcons: 1, activity: '谨慎' };
  }
  if (score >= 80) {
    return { ratingLabel: '爆护', fishIcons: 3, activity: '极高' };
  }
  if (score >= 68) {
    return { ratingLabel: '有口', fishIcons: score >= 78 ? 3 : 2, activity: '高' };
  }
  if (score >= 52) {
    return { ratingLabel: '一般', fishIcons: 2, activity: '中' };
  }
  return { ratingLabel: '偏弱', fishIcons: 1, activity: '偏弱' };
}

export function ensureAstronomy(dashboard: DashboardResponse): AstronomyData {
  if (dashboard.weather.astronomy && dashboard.weather.astronomy.sunrise) {
    return dashboard.weather.astronomy;
  }

  const dateStr = dashboard.meta.date;
  const lunar = getLunarInfo(dateStr);
  const age = computeMoonAgeDays(dateStr);
  const synodic = 29.53058867;
  const illuminationPct = Math.round(((1 - Math.cos((2 * Math.PI * age) / synodic)) / 2) * 100);

  const [y, m, d] = dateStr.split('-').map(Number);
  const ts = Date.UTC(y || 2026, (m || 1) - 1, d || 1, 4, 0, 0);
  const perigeeRef = Date.UTC(2000, 0, 20, 10, 0, 0);
  const anomPhase = (((ts - perigeeRef) / 86_400_000) % 27.55455) / 27.55455;
  const moonDistanceKm = Math.round(384400 - 21000 * Math.cos(2 * Math.PI * anomPhase));

  const sunriseMin = parseTimeToMinutes(dashboard.weather.sunrise, 6 * 60 + 30);
  const sunsetMin = parseTimeToMinutes(dashboard.weather.sunset, 17 * 60 + 30);
  const daylightMinutes = Math.max(60, sunsetMin - sunriseMin);
  const nightMinutes = Math.max(60, 1440 - daylightMinutes);
  const solarNoonMin = Math.round((sunriseMin + sunsetMin) / 2);
  const dawnMin = sunriseMin - 26;
  const duskMin = sunsetMin + 26;

  const moonriseMin = (sunriseMin + age * 49.5) % 1440;
  const moonsetMin = (moonriseMin + 730) % 1440;

  return {
    lunarDate: lunar.lunarDate,
    lunarDayShort: lunar.lunarDayShort,
    moonAgeDays: age,
    moonIlluminationPct: illuminationPct,
    moonDistanceKm,
    moonrise: formatHM(moonriseMin),
    moonset: formatHM(moonsetMin),
    dawn: formatHM(dawnMin),
    sunrise: formatHM(sunriseMin),
    solarNoon: formatHM(solarNoonMin),
    sunset: formatHM(sunsetMin),
    dusk: formatHM(duskMin),
    daylightMinutes,
    nightMinutes,
  };
}

export interface EnrichedHourlyDetailPoint extends HourlyDetailPoint {
  feelsLike: number;
  precipProb: number;
  dissolvedOxygenMgL: number;
  dissolvedOxygenDelta: number;
  waterTempDelta: number;
  tempComfort: string;
}

export function ensureHourlyDetail(dashboard: DashboardResponse): EnrichedHourlyDetailPoint[] {
  if (Array.isArray(dashboard.hourlyDetail) && dashboard.hourlyDetail.length >= 24) {
    const out: EnrichedHourlyDetailPoint[] = [];
    for (let h = 0; h < 24; h++) {
      const raw = dashboard.hourlyDetail[h];
      const temp = raw.temp;
      const feelsLike =
        typeof raw.feelsLike === 'number'
          ? raw.feelsLike
          : round1(temp - Math.min(3.5, raw.windSpeedMs * 0.25));
      const precipProb =
        typeof raw.precipProb === 'number'
          ? raw.precipProb
          : raw.precipitationMm > 0
            ? clamp(Math.round(45 + raw.precipitationMm * 15), 40, 95)
            : raw.icon.includes('rain') || raw.condition.includes('雨')
              ? 65
              : raw.icon.includes('overcast') || raw.condition.includes('阴')
                ? 25
                : raw.icon.includes('cloud') || raw.condition.includes('云')
                  ? 15
                  : 5;
      const waterTempC = raw.waterTempC;
      const prevWt = h > 0 ? out[h - 1].waterTempC : waterTempC;
      const waterTempDelta =
        typeof raw.waterTempDelta === 'number'
          ? raw.waterTempDelta
          : h === 0
            ? 0
            : round1(waterTempC - prevWt);
      const dissolvedOxygenMgL =
        typeof raw.dissolvedOxygenMgL === 'number'
          ? raw.dissolvedOxygenMgL
          : estimateDissolvedOxygen(waterTempC, raw.pressureHpa, raw.windSpeedMs, h);
      const prevDo = h > 0 ? out[h - 1].dissolvedOxygenMgL : dissolvedOxygenMgL;
      const dissolvedOxygenDelta =
        typeof raw.dissolvedOxygenDelta === 'number'
          ? raw.dissolvedOxygenDelta
          : h === 0
            ? 0
            : round2(dissolvedOxygenMgL - prevDo);

      out.push({
        ...raw,
        feelsLike,
        precipProb,
        waterTempDelta,
        dissolvedOxygenMgL,
        dissolvedOxygenDelta,
        tempComfort: raw.tempComfort || getTempComfort(temp),
      });
    }
    return out;
  }

  const baseWindDeg = dashboard.weather.windDirDeg ?? windDirToDegrees(dashboard.weather.windDir);
  const tideHourly = dashboard.tide.hourly ?? [];
  const fishHourly = dashboard.fishing.hourly ?? [];
  const extremes = dashboard.tide.extremes ?? [];

  const extremeByHour = new Map<number, HourlyDetailExtreme>();
  for (const ex of extremes) {
    const hh = parseInt((ex.time || '').slice(0, 2), 10);
    if (Number.isFinite(hh) && hh >= 0 && hh < 24) {
      extremeByHour.set(hh, { type: ex.type, time: ex.time, height: ex.height });
    }
  }

  const rows: EnrichedHourlyDetailPoint[] = [];
  for (let h = 0; h < 24; h++) {
    const hourStr = `${String(h).padStart(2, '0')}:00`;
    const tidePt = tideHourly[h];
    const prevTidePt = tideHourly[Math.max(0, h - 1)];
    const nextTidePt = tideHourly[Math.min(tideHourly.length - 1, h + 1)];
    const fishPt = fishHourly[h];

    const tideHeight = tidePt?.height ?? fishPt?.tideHeight ?? dashboard.tide.currentHeight;
    let tideRateMh = 0;
    if (nextTidePt && tidePt && h < 23) {
      tideRateMh = round2(nextTidePt.height - tidePt.height);
    } else if (prevTidePt && tidePt) {
      tideRateMh = round2(tidePt.height - prevTidePt.height);
    }

    const diurnal = Math.sin(((h - 8) / 24) * Math.PI * 2);
    const temp = round1(dashboard.weather.temp + diurnal * 2.4);
    const windSpeedMs = round1(fishPt?.windSpeedMs ?? dashboard.weather.windSpeedMs);
    const windGustMs = round1(
      Math.max(windSpeedMs * 1.38, dashboard.weather.windGustMs * (0.9 + (h % 3) * 0.06))
    );
    const feelsLike = round1(temp - Math.min(3.5, windSpeedMs * 0.28));
    const humidity = Math.round(clamp(dashboard.weather.humidity - diurnal * 9, 35, 98));
    const pressureHpa = Math.round(
      fishPt?.pressureHpa ?? dashboard.weather.pressureHpa + Math.cos((h / 24) * Math.PI * 2) * 1.4
    );
    const prevPressure = h > 0 ? rows[h - 1].pressureHpa : pressureHpa;
    const pressureDelta = round1(pressureHpa - prevPressure);

    const windSpeedKmh = round1(windSpeedMs * 3.6);
    const windGustKmh = round1(windGustMs * 3.6);
    const windScale = fishPt?.windScale ?? dashboard.weather.windScale;
    const windDirDeg = (baseWindDeg + ((h % 5) - 2) * 6 + 360) % 360;

    const waveHeightM = round1(fishPt?.waveHeightM ?? dashboard.marine.waveHeightM);
    const wavePeriodS = round1(dashboard.marine.wavePeriodS + ((h % 3) - 1) * 0.2);

    const waterTempC = round1(dashboard.marine.waterTempC + diurnal * 0.45);
    const prevWt = h > 0 ? rows[h - 1].waterTempC : waterTempC;
    const waterTempDelta = h === 0 ? 0 : round1(waterTempC - prevWt);

    const dissolvedOxygenMgL = estimateDissolvedOxygen(waterTempC, pressureHpa, windSpeedMs, h);
    const prevDo = h > 0 ? rows[h - 1].dissolvedOxygenMgL : dissolvedOxygenMgL;
    const dissolvedOxygenDelta = h === 0 ? 0 : round2(dissolvedOxygenMgL - prevDo);

    const precipMm = dashboard.weather.precipitationMm;
    const precipProb =
      precipMm > 0
        ? clamp(Math.round(50 + precipMm * 15), 40, 95)
        : dashboard.weather.icon.includes('rain')
          ? 60
          : dashboard.weather.icon.includes('overcast')
            ? 25
            : 10;

    rows.push({
      hour: hourStr,
      temp,
      feelsLike,
      humidity,
      condition: dashboard.weather.condition.replace(/（离线参考）/, ''),
      icon: dashboard.weather.icon || 'cloudy',
      pressureHpa,
      pressureDelta,
      windDir: dashboard.weather.windDir,
      windDirDeg,
      windSpeedMs,
      windSpeedKmh,
      windGustMs,
      windGustKmh,
      windScale,
      precipitationMm: precipMm,
      precipProb,
      waveHeightM,
      wavePeriodS,
      waveLabel: waveLabelFromHeight(waveHeightM),
      waterTempC,
      waterTempDelta,
      dissolvedOxygenMgL,
      dissolvedOxygenDelta,
      tempComfort: getTempComfort(temp),
      tideHeight: round2(tideHeight),
      tideRateMh,
      tideTrend:
        tidePt?.trend ?? (tideRateMh > 0.04 ? 'rising' : tideRateMh < -0.04 ? 'falling' : 'slack'),
      isExtreme: extremeByHour.get(h) ?? null,
    });
  }

  return rows;
}

export function ensureRainNotice(dashboard: DashboardResponse): string {
  if (dashboard.weather.rainNotice && dashboard.weather.rainNotice.trim()) {
    return dashboard.weather.rainNotice.trim();
  }
  const detail = ensureHourlyDetail(dashboard);
  const nowH = getBeijingNowParts().hour;
  const next2 = [detail[nowH], detail[(nowH + 1) % 24], detail[(nowH + 2) % 24]].filter(Boolean);
  const maxPrecip = Math.max(dashboard.weather.precipitationMm, ...next2.map((r) => r.precipitationMm));
  const maxProb = Math.max(...next2.map((r) => r.precipProb));

  if (maxPrecip >= 1.5 || maxProb >= 70) {
    return '未来两小时预计有明显降水，建议携带雨具并注意防滑';
  }
  if (maxPrecip > 0 || maxProb >= 40) {
    return '未来两小时局部可能有零星小雨，外出作钓建议备好雨衣';
  }
  return '未来两小时不会下雨，放心出门吧';
}

function buildGoldenWindowsFromScores(scores: number[], reason: string): GoldenWindow[] {
  const indexed = scores.map((score, hour) => ({ hour, score }));
  const sorted = [...indexed].sort((a, b) => b.score - a.score);
  const top1 = sorted[0]?.hour ?? 7;
  const top2 =
    sorted.find((x) => Math.abs(x.hour - top1) >= 5 && x.score >= 62)?.hour ?? null;

  const peaks = top2 !== null ? [top1, top2].sort((a, b) => a - b) : [top1];
  return peaks.map((peakH) => {
    const startH = Math.max(0, peakH - 1);
    const endH = Math.min(23, peakH + 1);
    return {
      start: `${String(startH).padStart(2, '0')}:00`,
      end: `${String(endH).padStart(2, '0')}:00`,
      peakScore: scores[peakH] ?? 75,
      reason,
    };
  });
}

interface BuiltinSpeciesProfile {
  id: string;
  name: string;
  image: string;
  category: '台钓' | '路亚' | '海钓';
  methods: string[];
  isFreshwater: boolean;
  bait: string;
  depth: string;
  scoreHour: (ctx: {
    hour: number;
    temp: number;
    waterTemp: number;
    pressureHpa: number;
    pressureDelta: number;
    windSpeedMs: number;
    windGustMs: number;
    waveHeightM: number;
    dissolvedOxygen: number;
    tidePhase: string;
    nearTideExtreme: boolean;
    season: string;
    tidalRange: number;
    baseFishingScore: number;
  }) => number;
  reasonBuilder: (season: string, tideType: string, waterTemp: number, temp: number) => string;
}

const BUILTIN_9_SPECIES: BuiltinSpeciesProfile[] = [
  {
    id: 'crucian-carp',
    name: '鲫鱼',
    image: '/images/fish/crucian-carp.png',
    category: '台钓',
    methods: ['台钓'],
    isFreshwater: true,
    bait: '红虫 / 蚯蚓 / 腥香拉饵 / 酒米打窝',
    depth: '近岸背风向阳浅滩 1.2–2.5m',
    scoreHour: (c) => {
      let s = 72;
      // Cold-tolerant! In cool weather (<15°C), sunny midday/early afternoon warming shines
      if (c.temp < 15) {
        if (c.hour >= 10 && c.hour <= 15) s += 14;
        else if (c.hour >= 8 && c.hour <= 16) s += 7;
        else if (c.hour <= 5 || c.hour >= 20) s -= 12;
      } else {
        // Warm weather: dawn & dusk peak
        if ((c.hour >= 6 && c.hour <= 9) || (c.hour >= 16 && c.hour <= 19)) s += 13;
        else if (c.hour >= 12 && c.hour <= 14) s -= 6;
      }
      // Loves stable/slightly high pressure
      if (c.pressureHpa >= 1010 && c.pressureHpa <= 1028) s += 6;
      if (c.pressureDelta < -1.5) s -= 8;
      // Gentle breeze good for float; strong wind harder
      if (c.windSpeedMs <= 4.5) s += 4;
      else if (c.windSpeedMs >= 8.5) s -= 14;
      if (c.dissolvedOxygen >= 6.5) s += 4;
      return s;
    },
    reasonBuilder: (season, _tideType, wt, temp) =>
      `${season}鲫鱼耐低温表现稳健（气温 ${temp.toFixed(1)}°C，水温 ${wt.toFixed(1)}°C），优先选背风向阳草边或深浅交界处，细线小钩配红虫/腥香拉饵轻口抓顿。`,
  },
  {
    id: 'carp',
    name: '鲤鱼',
    image: '/images/fish/carp.png',
    category: '台钓',
    methods: ['台钓'],
    isFreshwater: true,
    bait: '螺鲤 / 发酵嫩玉米 / 甜薯搓饵',
    depth: '深水坎位与缓坡底层 2.5–4.5m',
    scoreHour: (c) => {
      let s = 64;
      // Carp prefers warmer water (15–26°C)
      if (c.waterTemp >= 16 && c.waterTemp <= 26) s += 12;
      else if (c.waterTemp < 12) s -= 10;
      // Classic morning & late afternoon carp feeding
      if ((c.hour >= 6 && c.hour <= 10) || (c.hour >= 15 && c.hour <= 19)) s += 12;
      else if (c.hour >= 0 && c.hour <= 4) s -= 8;
      if (c.pressureHpa >= 1008 && c.pressureHpa <= 1024) s += 5;
      if (c.dissolvedOxygen >= 6.0) s += 4;
      if (c.windSpeedMs >= 9.0) s -= 12;
      return s;
    },
    reasonBuilder: (season, _tideType, wt) =>
      `鲤鱼喜暖好静、偏好深水缓坡（当前水温 ${wt.toFixed(1)}°C），${season}建议早晚黄金窗口守深坎大窝，搓大饵守底耐心等黑漂。`,
  },
  {
    id: 'culter',
    name: '翘嘴',
    image: '/images/fish/culter.png',
    category: '路亚',
    methods: ['台钓', '路亚'],
    isFreshwater: true,
    bait: '亮片 / VIB / 米诺 / 泥鳅浮钓',
    depth: '开阔水面中上层 0.5–3m',
    scoreHour: (c) => {
      let s = 66;
      // Strong dawn, dusk & early night predator peak
      if ((c.hour >= 5 && c.hour <= 8) || (c.hour >= 17 && c.hour <= 21)) s += 17;
      else if (c.hour >= 11 && c.hour <= 15) s -= 12;
      // Loves light ripple wind (2–5 m/s) breaking surface glare
      if (c.windSpeedMs >= 2.0 && c.windSpeedMs <= 5.8) s += 7;
      else if (c.windSpeedMs > 9.5) s -= 14;
      if (c.dissolvedOxygen >= 6.2) s += 5;
      if (c.waterTemp < 11) s -= 7;
      return s;
    },
    reasonBuilder: (season, _tideType, wt) =>
      `翘嘴属中上层掠食鱼，晨昏与入夜窗口捕食最凶猛（水温 ${wt.toFixed(1)}°C），${season}微风起皱时用 7–15g 亮片或米诺远投匀收效果突出。`,
  },
  {
    id: 'black-bream',
    name: '黑鲷',
    image: '/images/fish/black-bream.png',
    category: '海钓',
    methods: ['海钓', '路亚'],
    isFreshwater: false,
    bait: '南极虾 / 活青虾 / 红虫 / 牡蛎肉',
    depth: '近礁底层与防波堤脚 3–10m',
    scoreHour: (c) => {
      let s = c.baseFishingScore + 4;
      if (c.tidePhase === '涨潮') s += 8;
      if (c.nearTideExtreme) s += 6;
      if ((c.hour >= 5 && c.hour <= 8) || (c.hour >= 16 && c.hour <= 19)) s += 5;
      if (['秋季', '冬季', '春季'].includes(c.season)) s += 4;
      return s;
    },
    reasonBuilder: (season, tideType, wt) =>
      `${season}舟山黑鲷贴礁觅食积极（水温 ${wt.toFixed(1)}°C，${tideType}），涨潮初流至满潮前后用南极虾持续小量打窝搜底最易连口。`,
  },
  {
    id: 'sea-bass',
    name: '海鲈鱼',
    image: '/images/fish/sea-bass.png',
    category: '海钓',
    methods: ['海钓', '路亚'],
    isFreshwater: false,
    bait: '活虾 / 软虫铅头钩 / 米诺 / 铁板',
    depth: '急流礁边、桥墩中下层',
    scoreHour: (c) => {
      let s = c.baseFishingScore + 1;
      if (c.nearTideExtreme) s += 8;
      if ((c.hour >= 5 && c.hour <= 8) || (c.hour >= 17 && c.hour <= 20)) s += 9;
      if (c.tidalRange >= 2.2) s += 4;
      if (c.hour >= 11 && c.hour <= 14) s -= 6;
      return s;
    },
    reasonBuilder: (season, tideType, wt) =>
      `海鲈鱼偏好流水交汇与弱光窗口（${tideType}，水温 ${wt.toFixed(1)}°C），${season}晨昏沿流缝、防波堤角及桥墩慢抽软虫或漂活虾胜率高。`,
  },
  {
    id: 'rockfish',
    name: '虎头鱼',
    image: '/images/fish/rockfish.png',
    category: '海钓',
    methods: ['海钓'],
    isFreshwater: false,
    bait: '虾肉 / 沙蚕 / 鱼肉条',
    depth: '礁石缝隙贴底 2–8m',
    scoreHour: (c) => {
      let s = c.baseFishingScore + 3;
      // Steady reef dweller; likes calmer/slack or moderate flow
      if (c.tidePhase === '转流' || c.nearTideExtreme) s += 5;
      if (c.waveHeightM <= 1.0) s += 5;
      if (c.hour >= 7 && c.hour <= 17) s += 3;
      return s;
    },
    reasonBuilder: (season, tideType) =>
      `虎头鱼耐温稳口、全年可钓，${season}${tideType}缓流及平潮期在防波堤乱石缝直落探底中鱼率最稳。`,
  },
  {
    id: 'hairtail',
    name: '带鱼',
    image: '/images/fish/hairtail.png',
    category: '海钓',
    methods: ['海钓', '路亚'],
    isFreshwater: false,
    bait: '秋刀鱼条 / 夜光铁板 / 串钩鱼肉',
    depth: '码头深水灯光带中上层 4–12m',
    scoreHour: (c) => {
      let s = c.baseFishingScore - 4;
      // Strongly nocturnal / dusk-to-midnight
      if (c.hour >= 18 || c.hour <= 4) s += 18;
      else if (c.hour >= 9 && c.hour <= 16) s -= 15;
      if (['秋季', '冬季'].includes(c.season)) s += 7;
      if (c.tidePhase === '涨潮') s += 4;
      return s;
    },
    reasonBuilder: (season, tideType, wt) =>
      `带鱼昼沉夜浮、趋光成群（${season}水温 ${wt.toFixed(1)}°C，${tideType}），傍晚 18:00 后至午夜在深水码头灯光带作钓窗口最佳。`,
  },
  {
    id: 'red-bream',
    name: '真鲷',
    image: '/images/fish/red-bream.png',
    category: '海钓',
    methods: ['海钓'],
    isFreshwater: false,
    bait: '大南极虾 / 活沙虾 / 慢摇铁板',
    depth: '外海深礁斜坡 8–20m',
    scoreHour: (c) => {
      let s = c.baseFishingScore - 3;
      if (c.tidePhase === '涨潮' || c.nearTideExtreme) s += 8;
      if (['春季', '秋季'].includes(c.season)) s += 8;
      if (c.waterTemp >= 15 && c.waterTemp <= 23) s += 6;
      if (c.waveHeightM > 1.2) s -= 6;
      return s;
    },
    reasonBuilder: (season, tideType, wt) =>
      `真鲷偏爱水质清澈的外海深礁与活水转流（水温 ${wt.toFixed(1)}°C，${tideType}），${season}把握涨七分至退三分流水深场守口。`,
  },
  {
    id: 'croaker',
    name: '黄姑鱼',
    image: '/images/fish/croaker.png',
    category: '海钓',
    methods: ['海钓'],
    isFreshwater: false,
    bait: '青虫 / 红虫 / 沙蚕 / 虾仁',
    depth: '沙泥混底缓流区 4–12m',
    scoreHour: (c) => {
      let s = c.baseFishingScore - 2;
      if (c.tidePhase === '涨潮') s += 9;
      if (['夏季', '秋季', '春季'].includes(c.season)) s += 6;
      if (c.waterTemp >= 16) s += 5;
      if (c.hour >= 16 && c.hour <= 22) s += 5;
      return s;
    },
    reasonBuilder: (season, tideType, wt) =>
      `黄姑鱼成群巡游于沙泥混底海湾（${season}水温 ${wt.toFixed(1)}°C，${tideType}），涨潮漫滩阶段远投串钩配青虫最易连杆。`,
  },
];

function isFreshwaterExtremeBlocked(dashboard: DashboardResponse): boolean {
  const warnings = (dashboard.weather.warnings ?? [])
    .map((w) => (typeof w === 'string' ? w : `${w.title ?? ''}${w.typeName ?? ''}${w.text ?? ''}`))
    .join(' ');
  const severeWarning = warnings.includes('台风') || warnings.includes('雷电') || warnings.includes('雷暴');
  const extremeSustained = dashboard.weather.windSpeedMs >= 17.2; // >= 8级持续大风
  const extremeGust = dashboard.weather.windGustMs >= 24.5; // >= 10级极端狂风
  return severeWarning || extremeSustained || extremeGust;
}

export interface EnrichedSpeciesForecastItem extends SpeciesForecastItem {
  methods: string[];
  currentHourScore: number | null;
  dayAvgScore: number;
  peakScore: number;
  ratingLabel: SpeciesRatingLabel;
  fishIcons: 1 | 2 | 3;
  goldenWindows: GoldenWindow[];
  factorBreakdown: SpeciesFactorBreakdown;
  algorithmNote: string;
}

function normalizeFactorValue(val: unknown, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return clamp(Math.round(fallback), 0, 100);
  // Handle 0-1 normalized ratios gracefully if ever returned
  if (num > 0 && num <= 1) return clamp(Math.round(num * 100), 0, 100);
  return clamp(Math.round(num), 0, 100);
}

function deriveFactorBreakdown(
  prof: BuiltinSpeciesProfile,
  dashboard: DashboardResponse,
  detail: EnrichedHourlyDetailPoint[],
  score: number,
  blocked: boolean
): { factorBreakdown: SpeciesFactorBreakdown; algorithmNote: string } {
  const w = dashboard.weather;
  const m = dashboard.marine;
  const astro = ensureAstronomy(dashboard);
  const avgDo =
    detail.length > 0
      ? detail.reduce((sum, d) => sum + d.dissolvedOxygenMgL, 0) / detail.length
      : 6.4;
  const temps = detail.map((d) => d.temp);
  const tempRange = temps.length ? Math.max(...temps) - Math.min(...temps) : 5;

  // 1. Pressure trend score
  let pressure = 74;
  if (w.pressureHpa >= 1008 && w.pressureHpa <= 1026) pressure += 10;
  if (w.pressureChange24h >= -1.5 && w.pressureChange24h <= 3) pressure += 8;
  else if (w.pressureChange24h < -3.5) pressure -= 22;

  // 2. Water temp & diurnal swing score (species-aware)
  let temp = 72;
  if (prof.id === 'crucian-carp') {
    temp = m.waterTempC >= 8 && m.waterTempC <= 24 ? 86 : 66;
  } else if (prof.id === 'carp') {
    temp = m.waterTempC >= 15 && m.waterTempC <= 26 ? 85 : m.waterTempC < 12 ? 54 : 70;
  } else if (prof.id === 'black-bream' || prof.id === 'rockfish') {
    temp = m.waterTempC >= 11 && m.waterTempC <= 25 ? 84 : 64;
  } else if (prof.id === 'hairtail') {
    temp = m.waterTempC >= 12 && m.waterTempC <= 24 ? 82 : 62;
  } else {
    temp = m.waterTempC >= 14 && m.waterTempC <= 26 ? 83 : 62;
  }
  if (tempRange <= 5) temp += 6;
  else if (tempRange > 10) temp -= 12;

  // 3. Dissolved oxygen score
  let oxygen = avgDo >= 5.5 && avgDo <= 8.2 ? 86 : avgDo >= 4.5 ? 72 : 48;

  // 4. Tide flow & turn-peak score
  let tideFlow = 70;
  if (prof.isFreshwater) {
    // Freshwater fish mildly affected by tidal/lunar flow
    tideFlow = 72 + (dashboard.tide.tidalRange >= 2.2 ? 6 : 2);
  } else {
    tideFlow =
      dashboard.tide.tidalRange >= 2.6
        ? 88
        : dashboard.tide.tidalRange >= 2.0
          ? 78
          : 62;
    if (prof.id === 'sea-bass' || prof.id === 'black-bream') tideFlow += 4;
  }

  // 5. Solunar lunar/solar cycle score
  const age = astro.moonAgeDays;
  const nearSpringMoon = age <= 2.5 || age >= 27.0 || Math.abs(age - 14.8) <= 2.5;
  let solunar = nearSpringMoon ? 86 : 74;
  if (prof.id === 'hairtail' || prof.id === 'culter') solunar += 5;

  // 6. Wind & safety score
  let wind =
    w.windScale <= 3 ? 88 : w.windScale === 4 ? 76 : w.windScale === 5 ? 58 : 26;
  if (prof.id === 'culter' && w.windScale >= 2 && w.windScale <= 3) wind = 92;
  if (blocked) {
    wind = Math.min(20, wind);
  }

  const fb: SpeciesFactorBreakdown = {
    pressure: clamp(Math.round(pressure), 12, 98),
    temp: clamp(Math.round(temp), 15, 98),
    oxygen: clamp(Math.round(oxygen), 20, 98),
    tideFlow: clamp(Math.round(tideFlow), 18, 98),
    solunar: clamp(Math.round(solunar), 25, 98),
    wind: clamp(Math.round(wind), 10, 98),
  };

  const labels: Array<[keyof SpeciesFactorBreakdown, string]> = [
    ['pressure', '气压趋势'],
    ['temp', '水温温差'],
    ['oxygen', '溶氧量'],
    ['tideFlow', '潮流转流'],
    ['solunar', 'Solunar日月'],
    ['wind', '风力海况'],
  ];
  const sorted = [...labels].sort((a, b) => fb[b[0]] - fb[a[0]]);
  const top1 = sorted[0][1];
  const top2 = sorted[1][1];
  const low1 = sorted[sorted.length - 1][1];

  const algorithmNote = blocked
    ? `当前触发安全风浪红线，综合评分封顶 ${score} 分，首要风险来自「${low1}」，暂不建议冒险作钓。`
    : `${prof.name}模型综合 ${score} 分：主要加分项为「${top1}」与「${top2}」（溶氧均约 ${avgDo.toFixed(1)} mg/L），相对制约因子为「${low1}」。`;

  return { factorBreakdown: fb, algorithmNote };
}

export function ensureSpeciesForecast(dashboard: DashboardResponse): EnrichedSpeciesForecastItem[] {
  const detail = ensureHourlyDetail(dashboard);
  const baseHourly = dashboard.fishing.hourly ?? [];
  const extremes = dashboard.tide.extremes ?? [];
  const season = dashboard.fishing.season || '冬季';
  const tideType = dashboard.tide.tideType || '活汛';
  const waterTemp = dashboard.marine.waterTempC ?? 14;
  const temp = dashboard.weather.temp ?? 12;
  const seaSafetyAlert = Boolean(dashboard.fishing.safetyAlert);
  const freshwaterBlocked = isFreshwaterExtremeBlocked(dashboard);

  const backendById = new Map<string, SpeciesForecastItem>();
  if (Array.isArray(dashboard.fishing.speciesForecast)) {
    for (const item of dashboard.fishing.speciesForecast) {
      if (item && item.id) backendById.set(item.id, item);
    }
  }

  const nowParts = getBeijingNowParts();
  const isTodayDate = dashboard.meta.date === nowParts.dateStr;
  const nowHour = nowParts.hour;

  const results: EnrichedSpeciesForecastItem[] = BUILTIN_9_SPECIES.map((prof) => {
    const fromBackend = backendById.get(prof.id);
    const blocked = prof.isFreshwater ? freshwaterBlocked : seaSafetyAlert;

    if (fromBackend) {
      const hourlyScores =
        Array.isArray(fromBackend.hourlyScores) && fromBackend.hourlyScores.length === 24
          ? fromBackend.hourlyScores.map((s) => clamp(Math.round(s), 5, 98))
          : Array.from({ length: 24 }, (_, idx) => {
              const base = baseHourly[idx]?.score ?? fromBackend.score;
              return clamp(Math.round(base), 5, 98);
            });
      const dayAvgScore =
        typeof fromBackend.dayAvgScore === 'number'
          ? Math.round(fromBackend.dayAvgScore)
          : Math.round(hourlyScores.reduce((acc, v) => acc + v, 0) / hourlyScores.length);
      const peakScore =
        typeof fromBackend.peakScore === 'number'
          ? Math.round(fromBackend.peakScore)
          : Math.max(...hourlyScores);
      const currentHourScore = isTodayDate
        ? typeof fromBackend.currentHourScore === 'number'
          ? Math.round(fromBackend.currentHourScore)
          : (hourlyScores[nowHour] ?? Math.round(fromBackend.score))
        : null;
      const score = isTodayDate
        ? (currentHourScore ?? Math.round(fromBackend.score))
        : Math.round(fromBackend.score);
      const rating = scoreToSpeciesRating(score, score <= 20);
      const mappedImg =
        SPECIES_IMAGE_MAP[fromBackend.id] ??
        SPECIES_IMAGE_MAP[fromBackend.name] ??
        prof.image;
      const derivedFactors = deriveFactorBreakdown(prof, dashboard, detail, score, blocked);
      const rawFb = fromBackend.factorBreakdown;
      const factorBreakdown: SpeciesFactorBreakdown = rawFb
        ? {
            pressure: normalizeFactorValue(rawFb.pressure, derivedFactors.factorBreakdown.pressure),
            temp: normalizeFactorValue(rawFb.temp, derivedFactors.factorBreakdown.temp),
            oxygen: normalizeFactorValue(rawFb.oxygen, derivedFactors.factorBreakdown.oxygen),
            tideFlow: normalizeFactorValue(rawFb.tideFlow, derivedFactors.factorBreakdown.tideFlow),
            solunar: normalizeFactorValue(rawFb.solunar, derivedFactors.factorBreakdown.solunar),
            wind: normalizeFactorValue(rawFb.wind, derivedFactors.factorBreakdown.wind),
          }
        : derivedFactors.factorBreakdown;

      return {
        ...fromBackend,
        image: mappedImg.startsWith('/') ? mappedImg : `/${mappedImg}`,
        category: fromBackend.category || prof.category,
        methods:
          Array.isArray(fromBackend.methods) && fromBackend.methods.length > 0
            ? fromBackend.methods
            : prof.methods,
        score,
        currentHourScore,
        dayAvgScore,
        peakScore,
        activity: fromBackend.activity || rating.activity,
        ratingLabel: rating.ratingLabel,
        fishIcons: rating.fishIcons,
        goldenWindows:
          Array.isArray(fromBackend.goldenWindows) && fromBackend.goldenWindows.length > 0
            ? fromBackend.goldenWindows
            : buildGoldenWindowsFromScores(hourlyScores, fromBackend.reason || prof.bait),
        factorBreakdown,
        algorithmNote: fromBackend.algorithmNote?.trim() || derivedFactors.algorithmNote,
        hourlyScores,
      };
    }

    // Derive differentiated 24h scores cleanly (SPEC v1.5.1 smooth safety mapping 8..20, no flat 20 cliff!)
    const hourlyScores: number[] = [];
    for (let h = 0; h < 24; h++) {
      const dPt = detail[h];
      const fPt = baseHourly[h];
      const nearTideExtreme = extremes.some((e) => {
        const [eh, em] = e.time.split(':').map(Number);
        return Math.abs(eh * 60 + em - h * 60) <= 90;
      });
      const rawScore = clamp(
        prof.scoreHour({
          hour: h,
          temp: dPt?.temp ?? temp,
          waterTemp: dPt?.waterTempC ?? waterTemp,
          pressureHpa: dPt?.pressureHpa ?? dashboard.weather.pressureHpa,
          pressureDelta: dPt?.pressureDelta ?? 0,
          windSpeedMs: dPt?.windSpeedMs ?? dashboard.weather.windSpeedMs,
          windGustMs: dPt?.windGustMs ?? dashboard.weather.windGustMs,
          waveHeightM: dPt?.waveHeightM ?? dashboard.marine.waveHeightM,
          dissolvedOxygen: dPt?.dissolvedOxygenMgL ?? 6.8,
          tidePhase:
            fPt?.tidePhase ??
            (dPt?.tideTrend === 'rising' ? '涨潮' : dPt?.tideTrend === 'falling' ? '落潮' : '转流'),
          nearTideExtreme,
          season,
          tidalRange: dashboard.tide.tidalRange,
          baseFishingScore: fPt?.score ?? dashboard.fishing.overallScore,
        }),
        15,
        96
      );

      // Per-hour safety evaluation (freshwater only extreme wind/typhoon; sea per-hour wind/wave)
      const hourBlocked = prof.isFreshwater
        ? freshwaterBlocked ||
          (dPt?.windSpeedMs ?? 0) >= 17.2 ||
          (dPt?.windGustMs ?? 0) >= 24.5
        : Boolean(fPt?.safetyBlocked) ||
          (dPt?.windSpeedMs ?? 0) >= 10.8 ||
          (dPt?.windGustMs ?? 0) >= 13.9 ||
          (dPt?.waveHeightM ?? 0) >= 2.0;

      // Smooth proportional mapping into 8..20 when blocked so hourly variation stays visible
      const finalScore = hourBlocked
        ? clamp(Math.round(8 + (rawScore / 100) * 12), 8, 20)
        : clamp(Math.round(rawScore), 24, 96);
      hourlyScores.push(finalScore);
    }

    const dayAvgScore = Math.round(
      hourlyScores.reduce((acc, v) => acc + v, 0) / hourlyScores.length
    );
    const peakScore = Math.max(...hourlyScores);
    const daytimeSlice = hourlyScores.slice(6, 21);
    const daytimeAvg = Math.round(
      daytimeSlice.reduce((acc, v) => acc + v, 0) / Math.max(1, daytimeSlice.length)
    );
    const currentHourScore = isTodayDate ? (hourlyScores[nowHour] ?? dayAvgScore) : null;
    const score = isTodayDate ? (currentHourScore ?? dayAvgScore) : daytimeAvg;
    const rating = scoreToSpeciesRating(score, score <= 20);
    const reason = prof.reasonBuilder(season, tideType, waterTemp, temp);
    const derivedFactors = deriveFactorBreakdown(prof, dashboard, detail, score, score <= 20);

    return {
      id: prof.id,
      name: prof.name,
      image: prof.image,
      category: prof.category,
      methods: prof.methods,
      score,
      currentHourScore,
      dayAvgScore,
      peakScore,
      activity: rating.activity,
      ratingLabel: rating.ratingLabel,
      fishIcons: rating.fishIcons,
      bait: prof.bait,
      depth: prof.depth,
      reason,
      goldenWindows: buildGoldenWindowsFromScores(hourlyScores, reason),
      factorBreakdown: derivedFactors.factorBreakdown,
      algorithmNote: derivedFactors.algorithmNote,
      hourlyScores,
    };
  });

  // Ensure canonical v1.2 order (crucian-carp #1)
  const rank = new Map(SPECIES_ORDER.map((id, i) => [id, i]));
  return results.sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
}

function estimateDayTideStats(
  stationId: string,
  dateStr: string
): { tideClass: TideClass; tideType: string; tidalRange: number; maxHigh: number; minLow: number } {
  const offsetMin = STATION_TIME_OFFSETS_MIN[stationId] ?? 0;
  const [y, m, d] = dateStr.split('-').map(Number);
  const epochDays = Math.floor(Date.UTC(y || 2026, (m || 1) - 1, d || 1) / 86_400_000);
  const age = computeMoonAgeDays(dateStr);
  const lunarCycle = age / 29.53058867;
  const springLag = (lunarCycle - 1.5 / 29.53058867) * Math.PI * 4;
  const springFactor = 0.7 + 0.3 * Math.cos(springLag);
  const amplitude = 1.52 * springFactor;
  const meanLevel = 2.28;
  const phaseShiftMin = ((epochDays * 48) % 745) + offsetMin;

  let maxH = -Infinity;
  let minH = Infinity;
  for (let min = 0; min < 1440; min += 20) {
    const t = min - phaseShiftMin;
    const h =
      meanLevel +
      amplitude * Math.cos((2 * Math.PI * t) / 745.2) +
      0.22 * Math.cos((2 * Math.PI * (t - 180)) / 1436);
    if (h > maxH) maxH = h;
    if (h < minH) minH = h;
  }

  const maxHigh = round2(Math.max(2.1, maxH));
  const minLow = round2(Math.max(0.25, minH));
  const tidalRange = round2(maxHigh - minLow);

  const tideClass: TideClass = tidalRange >= 2.75 ? '大潮' : tidalRange >= 2.1 ? '中潮' : '小潮';
  const tideType =
    tideClass === '大潮' ? '活汛·大潮' : tideClass === '中潮' ? '活汛·中潮' : '死汛·小潮';

  return { tideClass, tideType, tidalRange, maxHigh, minLow };
}

export function buildDerivedWeekSummary(
  stationId: string,
  anchorDate: string,
  baseDashboard?: DashboardResponse | null,
  daysCount = 15
): WeekSummaryItem[] {
  const today = getBeijingDateString(0);
  const tomorrow = getBeijingDateString(1);
  const dayAfter = getBeijingDateString(2);
  const icons = ['sunny', 'cloudy', 'cloudy', 'overcast', 'sunny', 'rain', 'cloudy'];
  const conds: Record<string, string> = {
    sunny: '晴',
    cloudy: '多云',
    overcast: '阴',
    rain: '小雨',
  };

  const items: WeekSummaryItem[] = [];
  for (let i = 0; i < daysCount; i++) {
    const date = addDaysToDateString(anchorDate, i);
    const [y, m, d] = date.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 4, 0, 0));
    const wd = WEEKDAYS_CN[dt.getUTCDay()];
    const lunar = getLunarInfo(date);
    const tideStats = estimateDayTideStats(stationId, date);

    const isSameAsDash = baseDashboard && baseDashboard.meta.date === date;
    const hash = (y * 13 + m * 31 + d * 17) % icons.length;
    const icon = isSameAsDash ? baseDashboard.weather.icon : icons[hash];
    const condition = isSameAsDash
      ? baseDashboard.weather.condition.replace(/（离线参考）/, '')
      : conds[icon] ?? '多云';

    const baseScore =
      tideStats.tideClass === '大潮' ? 76 : tideStats.tideClass === '中潮' ? 70 : 61;
    const weatherAdj = icon === 'rain' ? -10 : icon === 'sunny' ? 4 : 0;
    const score = isSameAsDash
      ? baseDashboard.fishing.overallScore
      : clamp(baseScore + weatherAdj + ((d % 5) - 2) * 2, 42, 86);

    const label =
      date === today ? '今天' : date === tomorrow ? '明天' : date === dayAfter ? '后天' : wd;

    items.push({
      date,
      label,
      weekday: wd,
      shortDate: `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`,
      lunarDay: lunar.lunarDayShort,
      icon,
      condition,
      tideType: isSameAsDash ? baseDashboard.tide.tideType : tideStats.tideType,
      score,
    });
  }

  return items;
}

export interface EnrichedHourlyDetail7dItem extends EnrichedHourlyDetailPoint {
  index: number;
  dayIndex: number;
  date: string;
  dayLabel: string;
  shortDate: string;
  weekday: string;
}

function getDateMetaLabels(dateStr: string): {
  label: string;
  shortDate: string;
  weekday: string;
} {
  const todayStr = getBeijingDateString(0);
  const tomorrowStr = getBeijingDateString(1);
  const afterTomorrowStr = getBeijingDateString(2);
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 4, 0, 0));
  const weekday = WEEKDAYS_CN[dt.getUTCDay()];
  const label =
    dateStr === todayStr
      ? '今天'
      : dateStr === tomorrowStr
        ? '明天'
        : dateStr === afterTomorrowStr
          ? '后天'
          : weekday;
  return { label, shortDate: `${m}/${d}`, weekday };
}

function enrichSingleHourlyDetail(
  raw: HourlyDetailPoint,
  hourOfDay: number,
  prev?: EnrichedHourlyDetailPoint
): EnrichedHourlyDetailPoint {
  const temp = raw.temp;
  const feelsLike =
    typeof raw.feelsLike === 'number'
      ? raw.feelsLike
      : round1(temp - Math.min(3.5, raw.windSpeedMs * 0.25));
  const precipProb =
    typeof raw.precipProb === 'number'
      ? raw.precipProb
      : raw.precipitationMm > 0
        ? clamp(Math.round(45 + raw.precipitationMm * 15), 40, 95)
        : raw.icon.includes('rain') || raw.condition.includes('雨')
          ? 65
          : raw.icon.includes('overcast') || raw.condition.includes('阴')
            ? 25
            : raw.icon.includes('cloud') || raw.condition.includes('云')
              ? 15
              : 5;
  const waterTempC = raw.waterTempC;
  const prevWt = prev ? prev.waterTempC : waterTempC;
  const waterTempDelta =
    typeof raw.waterTempDelta === 'number'
      ? raw.waterTempDelta
      : prev
        ? round1(waterTempC - prevWt)
        : 0;
  const dissolvedOxygenMgL =
    typeof raw.dissolvedOxygenMgL === 'number'
      ? raw.dissolvedOxygenMgL
      : estimateDissolvedOxygen(waterTempC, raw.pressureHpa, raw.windSpeedMs, hourOfDay);
  const prevDo = prev ? prev.dissolvedOxygenMgL : dissolvedOxygenMgL;
  const dissolvedOxygenDelta =
    typeof raw.dissolvedOxygenDelta === 'number'
      ? raw.dissolvedOxygenDelta
      : prev
        ? round2(dissolvedOxygenMgL - prevDo)
        : 0;

  return {
    ...raw,
    feelsLike,
    precipProb,
    waterTempDelta,
    dissolvedOxygenMgL,
    dissolvedOxygenDelta,
    tempComfort: raw.tempComfort || getTempComfort(temp),
  };
}

/**
 * Returns continuous 7-day (168-hour) hourly weather detail.
 * Prefers backend `dashboard.hourlyDetail7d`; gracefully derives 168h if backend is v1.0-v1.4 or offline.
 */
export function ensureHourlyDetail7d(dashboard: DashboardResponse): EnrichedHourlyDetail7dItem[] {
  const baseDate = dashboard.meta.date;
  const backend7d = dashboard.hourlyDetail7d;

  if (Array.isArray(backend7d) && backend7d.length >= 168) {
    const out: EnrichedHourlyDetail7dItem[] = [];
    for (let idx = 0; idx < 168; idx++) {
      const raw: HourlyDetail7dItem = backend7d[idx];
      const dayIndex = typeof raw.dayIndex === 'number' ? raw.dayIndex : Math.floor(idx / 24);
      const date = raw.date || addDaysToDateString(baseDate, dayIndex);
      const meta = getDateMetaLabels(date);
      const enriched = enrichSingleHourlyDetail(raw, idx % 24, out[idx - 1]);
      out.push({
        ...enriched,
        index: typeof raw.index === 'number' ? raw.index : idx,
        dayIndex,
        date,
        dayLabel: raw.dayLabel || meta.label,
        shortDate: raw.shortDate || meta.shortDate,
        weekday: raw.weekday || meta.weekday,
      });
    }
    return out;
  }

  // Fallback derivation: use Day 0 real 24h verbatim, smoothly extend Days 1..6 using weekSummary & diurnal curves
  const day0 = ensureHourlyDetail(dashboard);
  const weekSummary =
    Array.isArray(dashboard.weekSummary) && dashboard.weekSummary.length >= 7
      ? dashboard.weekSummary
      : buildDerivedWeekSummary(dashboard.meta.stationId, baseDate, dashboard);

  const out: EnrichedHourlyDetail7dItem[] = [];
  for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
    const date = addDaysToDateString(baseDate, dayIndex);
    const meta = getDateMetaLabels(date);
    const sumItem = weekSummary.find((w) => w.date === date) ?? weekSummary[dayIndex];

    // Gentle synoptic variation per day for Days 1..6
    const tempDrift = dayIndex === 0 ? 0 : Math.sin(dayIndex * 1.15) * 1.8;
    const pressureDrift = dayIndex === 0 ? 0 : Math.cos(dayIndex * 0.9) * 3.0;
    const windMult = dayIndex === 0 ? 1 : clamp(0.86 + Math.sin(dayIndex * 1.4) * 0.24, 0.65, 1.3);
    const waveMult = dayIndex === 0 ? 1 : clamp(0.9 + Math.cos(dayIndex * 1.25) * 0.22, 0.7, 1.35);
    const dayIcon = dayIndex === 0 ? undefined : sumItem?.icon;
    const dayCond = dayIndex === 0 ? undefined : sumItem?.condition;
    const isRainDay = Boolean(dayIcon?.includes('rain') || dayCond?.includes('雨'));

    for (let h = 0; h < 24; h++) {
      const idx = dayIndex * 24 + h;
      const src = day0[h];
      if (dayIndex === 0) {
        out.push({
          ...src,
          index: idx,
          dayIndex: 0,
          date,
          dayLabel: meta.label,
          shortDate: meta.shortDate,
          weekday: meta.weekday,
        });
        continue;
      }

      const prev = out[idx - 1];
      const temp = round1(src.temp + tempDrift);
      const windSpeedMs = round1(Math.max(1.2, src.windSpeedMs * windMult));
      const windGustMs = round1(Math.max(windSpeedMs * 1.35, src.windGustMs * windMult));
      const windSpeedKmh = round1(windSpeedMs * 3.6);
      const windGustKmh = round1(windGustMs * 3.6);
      const windScale = clamp(Math.round(src.windScale * windMult), 1, 8);
      const pressureHpa = Math.round(src.pressureHpa + pressureDrift);
      const pressureDelta = prev ? round1(pressureHpa - prev.pressureHpa) : 0;
      const waveHeightM = round1(Math.max(0.2, src.waveHeightM * waveMult));
      const waterTempC = round1(src.waterTempC + tempDrift * 0.25);
      const precipitationMm = isRainDay && h >= 10 && h <= 18 ? round1(0.4 + (h % 3) * 0.4) : 0;
      const precipProb = isRainDay ? (precipitationMm > 0 ? 70 : 45) : dayIcon === 'overcast' ? 25 : 10;
      const humidity = Math.round(clamp(src.humidity + (isRainDay ? 12 : -tempDrift * 2), 38, 96));

      const rawDerived: HourlyDetailPoint = {
        ...src,
        temp,
        feelsLike: round1(temp - Math.min(3.5, windSpeedMs * 0.28)),
        humidity,
        condition: (dayCond || src.condition).replace(/（离线参考）/, ''),
        icon: dayIcon || src.icon,
        pressureHpa,
        pressureDelta,
        windSpeedMs,
        windSpeedKmh,
        windGustMs,
        windGustKmh,
        windScale,
        precipitationMm,
        precipProb,
        waveHeightM,
        waveLabel: waveLabelFromHeight(waveHeightM),
        waterTempC,
        tempComfort: getTempComfort(temp),
        isExtreme: null,
      };
      const enriched = enrichSingleHourlyDetail(rawDerived, h, prev);
      out.push({
        ...enriched,
        index: idx,
        dayIndex,
        date,
        dayLabel: meta.label,
        shortDate: meta.shortDate,
        weekday: meta.weekday,
      });
    }
  }
  return out;
}

/**
 * Returns continuous 7-day (168h, 169 hourly anchor points) seamless tide data.
 * Prefers backend 7-day `tide.multiDay`; seamlessly extends 3-day or 24h data to 7 days (169 pts) if needed.
 */
export function ensureTideMultiDay(dashboard: DashboardResponse): TideMultiDayData {
  const existing = dashboard.tide.multiDay;
  if (
    existing &&
    Array.isArray(existing.days) &&
    existing.days.length >= 7 &&
    Array.isArray(existing.hourly) &&
    existing.hourly.length >= 169
  ) {
    return {
      ...existing,
      days: existing.days.slice(0, 7).map((d, idx) => {
        const meta = getDateMetaLabels(d.date);
        return {
          ...d,
          dayIndex: typeof d.dayIndex === 'number' ? d.dayIndex : idx,
          label: d.label || meta.label,
          shortDate: d.shortDate || meta.shortDate,
          weekday: d.weekday || meta.weekday,
        };
      }),
      hourly: existing.hourly.slice(0, 169),
      extremes: [...existing.extremes].sort((a, b) => a.hourFloat - b.hourFloat),
    };
  }

  const baseDate = dashboard.meta.date;
  const stationId = dashboard.meta.stationId;
  const astro = ensureAstronomy(dashboard);

  // Preserve any existing real multiDay hourly points (e.g. 73 pts from v1.4.1) or Day 0's 24h
  const seedHourly: TideMultiDayHourlyPoint[] =
    existing && Array.isArray(existing.hourly) && existing.hourly.length >= 24
      ? existing.hourly.slice(0, Math.min(169, existing.hourly.length))
      : dashboard.tide.hourly.slice(0, 24).map((p, idx) => ({
          index: idx,
          dayIndex: 0,
          date: baseDate,
          hour: p.hour,
          height: p.height,
          trend: p.trend,
        }));

  const seedCount = seedHourly.length; // e.g., 24 or 73
  const lastSeedIdx = Math.max(0, seedCount - 1);
  const seedHeights = seedHourly.map((p) => p.height);

  const days: TideMultiDayDay[] = Array.from({ length: 7 }, (_, dayIndex) => {
    const existingDay = existing?.days?.[dayIndex];
    const date = existingDay?.date || addDaysToDateString(baseDate, dayIndex);
    const meta = getDateMetaLabels(date);
    const stats = estimateDayTideStats(stationId, date);
    return {
      dayIndex,
      date,
      label: existingDay?.label || meta.label,
      shortDate: existingDay?.shortDate || meta.shortDate,
      weekday: existingDay?.weekday || meta.weekday,
      sunrise: existingDay?.sunrise || astro.sunrise,
      sunset: existingDay?.sunset || astro.sunset,
      tideType: existingDay?.tideType || (dayIndex === 0 ? dashboard.tide.tideType : stats.tideType),
    };
  });

  const offsetMin = STATION_TIME_OFFSETS_MIN[stationId] ?? 0;
  const [y0, m0, d0] = baseDate.split('-').map(Number);
  const baseEpochDays = Math.floor(Date.UTC(y0 || 2026, (m0 || 1) - 1, d0 || 1) / 86_400_000);
  const phaseShiftMin = ((baseEpochDays * 48) % 745) + offsetMin;

  const sampleMin = Math.min(...seedHeights.slice(0, 24));
  const sampleMax = Math.max(...seedHeights.slice(0, 24));
  const meanLevel = (sampleMin + sampleMax) / 2;
  const baseAmp = Math.max(0.55, (sampleMax - sampleMin) / 2);

  const rawHarmonicAtMin = (totalMin: number): number => {
    const dayShift = Math.floor(totalMin / 1440);
    const dateForDay = addDaysToDateString(baseDate, dayShift);
    const age = computeMoonAgeDays(dateForDay);
    const lunarCycle = age / 29.53058867;
    const springFactor = 0.85 + 0.18 * Math.cos((lunarCycle - 1.5 / 29.53058867) * Math.PI * 4);
    const t = totalMin - phaseShiftMin;
    const m2 = baseAmp * springFactor * Math.cos((2 * Math.PI * t) / 745.2);
    const k1 = 0.16 * baseAmp * Math.cos((2 * Math.PI * (t - 180)) / 1436);
    return Math.max(0.15, meanLevel + m2 + k1);
  };

  // Phase-match harmonic curve against existing seed points
  let bestDeltaMin = 0;
  let bestErr = Infinity;
  const fitStart = Math.max(0, lastSeedIdx - 23);
  for (let dm = 0; dm < 745; dm += 15) {
    let err = 0;
    for (let h = fitStart; h <= lastSeedIdx; h += 2) {
      const pred = rawHarmonicAtMin(h * 60 + dm);
      const diff = pred - seedHeights[h];
      err += diff * diff;
    }
    if (err < bestErr) {
      bestErr = err;
      bestDeltaMin = dm;
    }
  }

  const residualAtBoundary = seedHeights[lastSeedIdx] - rawHarmonicAtMin(lastSeedIdx * 60 + bestDeltaMin);

  const continuousHeightAtMin = (totalMin: number): number => {
    if (totalMin <= lastSeedIdx * 60) {
      const hf = totalMin / 60;
      const i = Math.min(Math.max(0, lastSeedIdx - 1), Math.floor(hf));
      const frac = hf - i;
      const hA = seedHeights[i] ?? meanLevel;
      const hB = seedHeights[Math.min(lastSeedIdx, i + 1)] ?? hA;
      return round2(hA * (1 - frac) + hB * frac);
    }
    const hrsPastBoundary = (totalMin - lastSeedIdx * 60) / 60;
    const blend = Math.exp(-hrsPastBoundary / 2.2);
    return Math.max(
      0.15,
      round2(rawHarmonicAtMin(totalMin + bestDeltaMin) + residualAtBoundary * blend)
    );
  };

  // Build full 169 hourly anchor points (index 0..168; index 168 is Day 8 00:00 smooth boundary)
  const hourly: TideMultiDayHourlyPoint[] = [];
  for (let idx = 0; idx <= 168; idx++) {
    const dayIndex = Math.min(7, Math.floor(idx / 24));
    const date = addDaysToDateString(baseDate, dayIndex);
    const hourOfDay = idx % 24;
    if (idx < seedCount) {
      hourly.push({
        ...seedHourly[idx],
        index: idx,
        dayIndex,
        date,
        hour: `${String(hourOfDay).padStart(2, '0')}:00`,
      });
      continue;
    }
    const hVal = continuousHeightAtMin(idx * 60);
    const hNext = continuousHeightAtMin(idx * 60 + 20);
    const diff = hNext - hVal;
    const trend = Math.abs(diff) < 0.04 ? 'slack' : diff > 0 ? 'rising' : 'falling';
    hourly.push({
      index: idx,
      dayIndex,
      date,
      hour: `${String(hourOfDay).padStart(2, '0')}:00`,
      height: hVal,
      trend,
    });
  }

  // Extremes: preserve existing seed extremes + scan remaining hours up to 168h at 10-min steps
  const extremes: TideMultiDayExtreme[] =
    existing && Array.isArray(existing.extremes) && existing.extremes.length > 0
      ? [...existing.extremes].sort((a, b) => a.hourFloat - b.hourFloat)
      : dashboard.tide.extremes.map((ex) => {
          const mins = parseTimeToMinutes(ex.time, 0);
          return {
            dayIndex: 0,
            date: baseDate,
            type: ex.type,
            time: ex.time,
            hourFloat: round2(mins / 60),
            height: ex.height,
          };
        });

  const scanStartMin = Math.max(24 * 60 + 10, Math.floor(lastSeedIdx / 24) * 1440 + 10);
  const startScanAfter =
    extremes.length > 0
      ? Math.max(scanStartMin, Math.round(extremes[extremes.length - 1].hourFloat * 60) + 180)
      : scanStartMin;

  for (let m = startScanAfter; m <= 168 * 60 - 10; m += 10) {
    const prev = continuousHeightAtMin(m - 10);
    const curr = continuousHeightAtMin(m);
    const next = continuousHeightAtMin(m + 10);
    const isHigh = curr >= prev && curr > next;
    const isLow = curr <= prev && curr < next;
    if (isHigh || isLow) {
      const dayIndex = Math.min(6, Math.floor(m / 1440));
      const minInDay = m % 1440;
      const last = extremes[extremes.length - 1];
      if (last && Math.abs(m / 60 - last.hourFloat) < 3.0) {
        continue;
      }
      extremes.push({
        dayIndex,
        date: addDaysToDateString(baseDate, dayIndex),
        type: isHigh ? 'high' : 'low',
        time: formatHM(minInDay),
        hourFloat: round2(m / 60),
        height: curr,
      });
    }
  }

  return { days, hourly, extremes };
}

export function buildOfflineCalendar(
  stationId: string,
  month: string,
  stations: Station[] = DEFAULT_STATIONS
): CalendarResponse {
  const station = stations.find((s) => s.id === stationId) ?? DEFAULT_STATIONS[0];
  const [yRaw, mRaw] = month.split('-').map(Number);
  const year = yRaw || 2026;
  const mon = clamp(mRaw || 12, 1, 12);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();

  const days: CalendarDayItem[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${year}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const weekday = new Date(Date.UTC(year, mon - 1, d, 4, 0, 0)).getUTCDay();
    const lunar = getLunarInfo(date);
    const tideStats = estimateDayTideStats(station.id, date);

    days.push({
      date,
      day: d,
      weekday,
      lunarDay: lunar.lunarDayShort,
      tideClass: tideStats.tideClass,
      tidalRange: tideStats.tidalRange,
      maxHigh: tideStats.maxHigh,
      minLow: tideStats.minLow,
    });
  }

  return {
    stationId: station.id,
    stationName: station.name,
    month: `${year}-${String(mon).padStart(2, '0')}`,
    days,
  };
}
