/**
 * 北京时间、农历/月相、季节、日出日落与风级换算工具。
 * 所有对外日期均为北京时间（UTC+8）。
 */

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const SYNODIC_MONTH_DAYS = 29.530588853;
// 参考新月：2000-01-06 18:14 UTC
const NEW_MOON_REF_MS = Date.UTC(2000, 0, 6, 18, 14, 0);

export function pad2(n) {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

/** 当前北京时间的各字段 */
export function beijingNowParts() {
  const d = new Date(Date.now() + BEIJING_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    year,
    month,
    day,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

/** 今天（北京时间）YYYY-MM-DD */
export function todayBeijing() {
  return beijingNowParts().dateStr;
}

/** 当前北京时间 ISO 字符串，如 2026-12-25T15:00:00+08:00 */
export function nowBeijingISO() {
  const p = beijingNowParts();
  return `${p.dateStr}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}+08:00`;
}

/** 严格校验 YYYY-MM-DD 且为真实存在的日历日期 */
export function isValidDateStr(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 给定北京日期 + 时分，返回绝对毫秒时间戳 */
export function beijingMs(dateStr, hour = 0, minute = 0, second = 0) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d, hour - 8, minute, second);
}

/** 给定绝对毫秒时间戳，返回北京时间日期与小时分钟 */
export function beijingPartsFromMs(ms) {
  const d = new Date(ms + BEIJING_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

/** 以北京日期加减天数 */
export function addDays(dateStr, days) {
  const ms = beijingMs(dateStr, 12) + days * DAY_MS;
  return beijingPartsFromMs(ms).dateStr;
}

/** 负值安全取模 */
export function mod(a, n) {
  return ((a % n) + n) % n;
}

/** 季节：春 3-5，夏 6-8，秋 9-11，冬 12/1/2 */
export function getSeason(dateStr) {
  const month = Number(String(dateStr).slice(5, 7));
  if (month >= 3 && month <= 5) return '春季';
  if (month >= 6 && month <= 8) return '夏季';
  if (month >= 9 && month <= 11) return '秋季';
  return '冬季';
}

/** 月相名称（按农历日近似） */
export function moonPhaseName(lunarDay) {
  if (lunarDay <= 1 || lunarDay >= 30) return '新月';
  if (lunarDay <= 6) return '娥眉月';
  if (lunarDay <= 10) return '上弦月';
  if (lunarDay <= 14) return '盈凸月';
  if (lunarDay <= 17) return '满月';
  if (lunarDay <= 21) return '亏凸月';
  if (lunarDay <= 25) return '下弦月';
  return '残月';
}

/**
 * 农历日与月相/大潮系数（0=极小潮，1=极大潮）
 * 初一/十五前后潮水活跃（大潮）。
 */
function parseLunarMonthNumber(monthStr) {
  const s = String(monthStr || '').replace(/^闰/, '').trim();
  const map = {
    正月: 1, 一月: 1, 二月: 2, 三月: 3, 四月: 4, 五月: 5, 六月: 6,
    七月: 7, 八月: 8, 九月: 9, 十月: 10, 十一月: 11, 冬月: 11, 十二月: 12, 腊月: 12,
  };
  return map[s] || 1;
}

let lunarFormatterCache;
function getLunarFormatter() {
  if (lunarFormatterCache !== undefined) return lunarFormatterCache;
  try {
    const fmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'Asia/Shanghai',
    });
    const probe = fmt.formatToParts(new Date(Date.UTC(2026, 0, 1)));
    lunarFormatterCache = probe.some((p) => p.type === 'month') && probe.some((p) => p.type === 'day') ? fmt : null;
  } catch {
    lunarFormatterCache = null;
  }
  return lunarFormatterCache;
}

/**
 * 使用 ICU 中国农历（Intl chinese calendar）精确获取农历月日；
 * 运行环境不支持时返回 null，由朔望月模型兜底。
 */
export function intlLunarDate(dateStr, hour = 12) {
  const fmt = getLunarFormatter();
  if (!fmt) return null;
  try {
    const parts = fmt.formatToParts(new Date(beijingMs(dateStr, hour)));
    const monthStr = parts.find((p) => p.type === 'month')?.value;
    const dayStr = parts.find((p) => p.type === 'day')?.value;
    if (!monthStr || !dayStr) return null;
    const lunarDay = Number(dayStr);
    if (!Number.isFinite(lunarDay) || lunarDay < 1 || lunarDay > 30) return null;
    return {
      lunarMonth: parseLunarMonthNumber(monthStr),
      lunarMonthName: monthStr.replace(/^闰/, ''),
      lunarDay,
      leapMonth: monthStr.startsWith('闰'),
    };
  } catch {
    return null;
  }
}

export function lunarInfo(dateStr, hour = 12) {
  const intl = intlLunarDate(dateStr, hour);
  if (intl) {
    const lunarDay = intl.lunarDay;
    // 月龄近似：初一=0 天，正午加 0.5 天（误差 < 1 天，足够用于月相与大潮系数）
    const ageDays = Math.min(SYNODIC_MONTH_DAYS - 0.03, lunarDay - 1 + hour / 24);
    const springFactor = 0.5 + 0.5 * Math.cos((4 * Math.PI * ageDays) / SYNODIC_MONTH_DAYS);
    return {
      ageDays,
      lunarDay,
      lunarMonth: intl.lunarMonth,
      lunarMonthName: intl.lunarMonthName,
      leapMonth: intl.leapMonth,
      moonPhase: moonPhaseName(lunarDay),
      springFactor: Math.max(0, Math.min(1, springFactor)),
      isSpring: lunarDay <= 3 || (lunarDay >= 15 && lunarDay <= 18),
    };
  }
  const ms = beijingMs(dateStr, hour);
  const ageDays = mod((ms - NEW_MOON_REF_MS) / DAY_MS, SYNODIC_MONTH_DAYS);
  const lunationIndex = Math.floor((ms - NEW_MOON_REF_MS) / DAY_MS / SYNODIC_MONTH_DAYS);
  const lunarDay = Math.min(30, Math.floor(ageDays) + 1);
  const springFactor = 0.5 + 0.5 * Math.cos((4 * Math.PI * ageDays) / SYNODIC_MONTH_DAYS);
  return {
    ageDays,
    lunarDay,
    lunarMonth: mod(lunationIndex + 11, 12) + 1,
    lunarMonthName: chineseLunarMonth(mod(lunationIndex + 11, 12) + 1),
    leapMonth: false,
    moonPhase: moonPhaseName(lunarDay),
    springFactor: Math.max(0, Math.min(1, springFactor)),
    isSpring: lunarDay <= 3 || lunarDay >= 15 && lunarDay <= 18,
  };
}

/* ------------------------------------------------------------------ */
/* 农历中文、天文扩展信息（v1.1）                                       */
/* ------------------------------------------------------------------ */

const LUNAR_MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
const CHINESE_DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

/** 农历日（1-30）→ 中文（初一…三十） */
export function chineseLunarDay(day) {
  const d = Number(day);
  if (!Number.isFinite(d) || d < 1) return '初一';
  const n = Math.min(30, Math.floor(d));
  if (n <= 10) return `初${CHINESE_DIGITS[n]}`;
  if (n < 20) return `十${CHINESE_DIGITS[n - 10]}`;
  if (n === 20) return '二十';
  if (n < 30) return `廿${CHINESE_DIGITS[n - 20]}`;
  return '三十';
}

/** 农历月份序号（1=正月 … 12=腊月）→ 中文月名 */
export function chineseLunarMonth(monthNum) {
  const idx = mod(Math.floor(Number(monthNum) || 1) - 1, 12);
  return LUNAR_MONTH_NAMES[idx];
}

/** 星期中文（0=周日 … 6=周六） */
export function weekdayName(weekday) {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][mod(Number(weekday) || 0, 7)];
}

/** 北京日期对应的星期数字（0=周日 … 6=周六） */
export function weekdayOfDate(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// 参考近地点（用于月球距离近似，周期 27.55455 天）
const PERIGEE_REF_MS = Date.UTC(2000, 0, 9, 0, 0, 0);
const ANOMALISTIC_MONTH_DAYS = 27.55454988;

/**
 * 农历完整信息（v1.1）：农历月日、月龄、照明度、月地距离、大潮系数。
 * 简化天文模型：农历日按朔望月推算，月地距离按近点月推算，范围 36.3万~40.5万 km。
 */
export function lunarDateInfo(dateStr, hour = 12) {
  const ms = beijingMs(dateStr, hour);
  const info = lunarInfo(dateStr, hour);
  const ageDays = info.ageDays;
  const lunarDay = info.lunarDay;
  const lunarMonth = info.lunarMonth;
  const lunarMonthName = info.lunarMonthName;
  const lunarDayShort = chineseLunarDay(lunarDay);
  const illumination = (1 - Math.cos((2 * Math.PI * ageDays) / SYNODIC_MONTH_DAYS)) / 2;
  const anomaly = (2 * Math.PI * ((ms - PERIGEE_REF_MS) / DAY_MS)) / ANOMALISTIC_MONTH_DAYS;
  // 距离：363,500 ~ 405,300 km（近地点 ~363,500；远地点 ~405,300）
  const moonDistanceKm = Math.round(384400 + 20900 * Math.cos(anomaly));
  const springFactor = info.springFactor;
  return {
    ageDays,
    lunarMonth,
    lunarMonthName,
    lunarDay,
    lunarDayShort,
    lunarDate: `农历${info.leapMonth ? '闰' : ''}${lunarMonthName}${lunarDayShort}`,
    moonAgeDays: Math.round(ageDays * 10) / 10,
    moonIlluminationPct: Math.max(0, Math.min(100, Math.round(illumination * 100))),
    moonDistanceKm,
    moonPhase: info.moonPhase,
    springFactor: Math.max(0, Math.min(1, springFactor)),
  };
}

/**
 * 汇总 v1.1 天文信息（用于 weather.astronomy）。
 * 所有时刻格式统一为 HH:MM；日照/夜晚时长单位为分钟。
 */
export function buildAstronomy({ lat, lng, dateStr, sunrise, sunset }) {
  const info = lunarDateInfo(dateStr);
  const localSun = calcSunTimes(lat, lng, dateStr);
  let sr = parseHHMM(sunrise);
  let ss = parseHHMM(sunset);
  if (sr == null) sr = parseHHMM(localSun.sunrise) ?? 390;
  if (ss == null) ss = parseHHMM(localSun.sunset) ?? 1020;
  let daylightMinutes = ss - sr;
  if (daylightMinutes < 0) daylightMinutes += 1440;
  const nightMinutes = 1440 - daylightMinutes;
  const solarNoonMin = mod((sr + ss) / 2, 1440);
  const dawnMin = sr - 30;
  const duskMin = ss + 30;
  const frac = info.ageDays / SYNODIC_MONTH_DAYS;
  // 新月时月出≈日出、月落≈日落；满月时月出≈日落、月落≈日出
  const moonriseMin = mod(sr + frac * 1440, 1440);
  const moonsetMin = mod(ss + frac * 1440, 1440);
  return {
    lunarDate: info.lunarDate,
    lunarDayShort: info.lunarDayShort,
    moonAgeDays: info.moonAgeDays,
    moonIlluminationPct: info.moonIlluminationPct,
    moonDistanceKm: info.moonDistanceKm,
    moonrise: formatMinutes(moonriseMin),
    moonset: formatMinutes(moonsetMin),
    dawn: formatMinutes(dawnMin),
    sunrise: formatMinutes(sr),
    solarNoon: formatMinutes(solarNoonMin),
    sunset: formatMinutes(ss),
    dusk: formatMinutes(duskMin),
    daylightMinutes: Math.round(daylightMinutes),
    nightMinutes: Math.round(nightMinutes),
  };
}

/** 64 卦/八方位风向：角度 -> 中文风向 */
export function windDirLabel(deg) {
  if (deg == null || Number.isNaN(Number(deg))) return '东南风';
  const dirs = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
  const idx = Math.round(mod(Number(deg), 360) / 45) % 8;
  return dirs[idx];
}

/** 蒲福风级（风速 m/s） */
export function windScaleFromMs(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v)) return 0;
  const thresholds = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
  let scale = 0;
  for (const t of thresholds) {
    if (v >= t) scale += 1;
    else break;
  }
  return Math.min(scale, 12);
}

/** 数值限制 */
export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

export function round(v, digits = 1) {
  if (!Number.isFinite(Number(v))) return 0;
  const f = 10 ** digits;
  return Math.round(Number(v) * f) / f;
}

/** 分 -> HH:MM */
export function formatMinutes(totalMin) {
  const m = mod(Math.round(totalMin), 24 * 60);
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/**
 * 本地计算舟山（任意经纬度）日出日落（北京时间，HH:MM）。
 * 仅作为上游天文接口不可用时的可靠兜底。
 */
export function calcSunTimes(lat, lng, dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDay = Date.UTC(y, m - 1, d);
  const doy = Math.floor((utcDay - Date.UTC(y, 0, 0)) / DAY_MS);
  const B = (2 * Math.PI * (doy - 81)) / 364;
  const eqtimeMin = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const declRad = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
  const latRad = (lat * Math.PI) / 180;
  const cosHA = clamp(-Math.tan(latRad) * Math.tan(declRad), -1, 1);
  const haDeg = (Math.acos(cosHA) * 180) / Math.PI;
  const solarNoonHours = 12 + 8 - lng / 15 - eqtimeMin / 60;
  const sunriseMin = (solarNoonHours - haDeg / 15) * 60;
  const sunsetMin = (solarNoonHours + haDeg / 15) * 60;
  return {
    sunrise: formatMinutes(sunriseMin),
    sunset: formatMinutes(sunsetMin),
  };
}

/** 解析 HH:MM 为分钟数（失败返回 null） */
export function parseHHMM(str) {
  if (typeof str !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}
