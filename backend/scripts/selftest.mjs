/**
 * 后端接口契约与规则自测脚本（零依赖）
 * 运行：npm.cmd test 或 node scripts/selftest.mjs
 * 会启动真实 HTTP 服务（server.js 导出的 startServer，随机端口），实测全部 6 个接口并校验契约（含 v1.1 字段）。
 */
import assert from 'node:assert/strict';
import { startServer } from '../server.js';
import { getStation, STATIONS } from '../src/stations.js';
import { buildFishing } from '../src/fishingEngine.js';
import { generateHarmonicTide, buildOfflineWeather, buildTideFromExtremes } from '../src/providers/fallback.js';
import {
  parseMenusPorts,
  fetchZhoushanOfficial,
  resetOfficialCache,
} from '../src/providers/zhoushanOfficial.js';
import {
  estimateDissolvedOxygen,
  buildMultiDayTide,
  calibrateHarmonicTideWithOfficial,
} from '../src/dataService.js';
import { addDays, beijingNowParts, todayBeijing, isValidDateStr } from '../src/time.js';

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    failures.push({ name, err });
    console.log(`  FAIL  ${name}\n        ${String(err?.message || err).split('\n').join('\n        ')}`);
  }
}

function listen(server) {
  return new Promise((resolve, reject) => {
    if (server.listening) resolve(server.address().port);
    else {
      server.once('listening', () => resolve(server.address().port));
      server.once('error', reject);
    }
  });
}

function close(server) {
  return new Promise((resolve) => {
    server.close(() => resolve());
    setTimeout(resolve, 1500).unref?.();
  });
}

const KEYS = ['meta', 'tide', 'weather', 'marine', 'hourlyDetail', 'hourlyDetail7d', 'fishing', 'weekSummary', 'disclaimer'];
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const SOURCE_MODES = ['qweather', 'fallback-live', 'fallback-offline'];
const SPECIES_IDS = ['crucian-carp', 'carp', 'culter', 'black-bream', 'sea-bass', 'rockfish', 'hairtail', 'red-bream', 'croaker'];
const SPECIES_NAMES = ['鲫鱼', '鲤鱼', '翘嘴', '黑鲷', '海鲈鱼', '虎头鱼', '带鱼', '真鲷', '黄姑鱼'];
const SPECIES_CATEGORY = {
  'crucian-carp': '台钓',
  carp: '台钓',
  culter: '路亚',
  'black-bream': '海钓',
  'sea-bass': '海钓',
  rockfish: '海钓',
  hairtail: '海钓',
  'red-bream': '海钓',
  croaker: '海钓',
};
const SPECIES_METHODS = {
  'crucian-carp': ['台钓'],
  carp: ['台钓'],
  culter: ['台钓', '路亚'],
  'black-bream': ['海钓', '路亚'],
  'sea-bass': ['海钓', '路亚'],
  rockfish: ['海钓'],
  hairtail: ['海钓', '路亚'],
  'red-bream': ['海钓'],
  croaker: ['海钓'],
};
const RATING_LABELS = ['爆护', '有口', '一般', '偏弱', '谨慎'];
const TEMP_COMFORTS = ['很冷', '偏冷', '凉爽', '舒适', '偏热'];
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function assertGoldenWindowShape(w, label) {
  assert.ok(w && typeof w === 'object', `${label} goldenWindow 应为对象`);
  for (const k of ['start', 'end', 'peakScore', 'reason']) assert.ok(k in w, `${label} goldenWindow 缺少 ${k}`);
  assert.ok(HHMM_RE.test(w.start) && (HHMM_RE.test(w.end) || w.end === '24:00'), `${label} goldenWindow 时间格式非法`);
  assert.ok(w.peakScore >= 0 && w.peakScore <= 100);
  assert.ok(typeof w.reason === 'string' && w.reason.length > 0);
}

function speciesOf(fishing, id) {
  const sp = fishing.speciesForecast.find((s) => s.id === id);
  assert.ok(sp, `speciesForecast 缺少 ${id}`);
  return sp;
}

function assertDashboardShape(body, { stationId, date }) {
  for (const k of KEYS) assert.ok(k in body, `缺少顶层字段 ${k}`);
  assert.equal(body.meta.stationId, stationId);
  assert.equal(body.meta.date, date);
  assert.ok(SOURCE_MODES.includes(body.meta.sourceMode), `sourceMode 非法: ${body.meta.sourceMode}`);
  assert.equal(typeof body.meta.updatedAt, 'string');
  assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(body.meta.updatedAt), 'updatedAt 格式应为 +08:00 ISO');
  assert.ok(body.meta.sources.tide && body.meta.sources.weather);
  const off = body.meta.sources.official;
  for (const k of ['available', 'name', 'portName', 'realtimeWaterLevelCm', 'observedAt', 'note']) assert.ok(k in off, `official 缺少 ${k}`);
  assert.equal(typeof off.available, 'boolean');
  if (off.available) {
    assert.equal(off.name, '舟山引航站实测');
    assert.ok(typeof off.portName === 'string' && off.portName.length > 0, 'official.portName 应为港区名');
    assert.ok(Number.isInteger(off.realtimeWaterLevelCm) && off.realtimeWaterLevelCm > -200 && off.realtimeWaterLevelCm < 1200);
    assert.ok(typeof off.observedAt === 'string' && off.observedAt.length > 0, 'official.observedAt 应为观测时间');
    assert.ok(off.note.includes(off.portName) && off.note.includes('实时实测水位'), `official.note 格式异常: ${off.note}`);
  }

  const tide = body.tide;
  assert.equal(tide.unit, 'm');
  assert.ok(['rising', 'falling', 'slack'].includes(tide.trend));
  assert.equal(typeof tide.trendLabel, 'string');
  assert.equal(typeof tide.tideType, 'string');
  assert.equal(typeof tide.currentHeight, 'number');
  assert.equal(typeof tide.tidalRange, 'number');
  assert.ok(Array.isArray(tide.hourly) && tide.hourly.length === 24, 'tide.hourly 应为 24 条');
  assert.ok(Array.isArray(tide.extremes) && tide.extremes.length >= 2, 'tide.extremes 至少 2 条');
  for (const e of tide.extremes) {
    assert.ok(['high', 'low'].includes(e.type));
    assert.ok(/^\d{2}:\d{2}$/.test(e.time), `extreme.time 非法: ${e.time}`);
    assert.equal(typeof e.height, 'number');
  }
  for (const h of tide.hourly) {
    assert.ok(/^\d{2}:\d{2}$/.test(h.hour));
    assert.equal(typeof h.height, 'number');
    assert.ok(['rising', 'falling', 'slack'].includes(h.trend));
  }
  assert.ok(tide.nextEvent, '缺少 nextEvent');
  for (const k of ['type', 'label', 'time', 'height', 'countdownMinutes']) assert.ok(k in tide.nextEvent, `nextEvent 缺少 ${k}`);

  // v1.5 tide.multiDay：连续 7 天（169 点逐小时 + 7 天极值）
  const md = tide.multiDay;
  assert.ok(md && typeof md === 'object', 'tide.multiDay 缺失');
  assert.ok(Array.isArray(md.days) && md.days.length === 7, 'multiDay.days 应为 7 天');
  const baseIsToday = date === todayBeijing();
  for (let i = 0; i < 7; i += 1) {
    const day = md.days[i];
    for (const k of ['dayIndex', 'date', 'label', 'shortDate', 'weekday', 'sunrise', 'sunset', 'tideType']) {
      assert.ok(k in day, `multiDay.days[${i}] 缺少 ${k}`);
    }
    assert.equal(day.dayIndex, i);
    const expectDate = addDays(date, i);
    assert.equal(day.date, expectDate);
    assert.equal(day.shortDate, `${expectDate.slice(5, 7)}/${expectDate.slice(8, 10)}`);
    const wdNum = new Date(`${expectDate}T00:00:00Z`).getUTCDay();
    assert.equal(day.weekday, WEEKDAY_NAMES[wdNum], `multiDay.days[${i}].weekday 错误`);
    if (baseIsToday && i < 3) assert.equal(day.label, ['今天', '明天', '后天'][i]);
    else assert.equal(day.label, day.weekday);
    assert.ok(HHMM_RE.test(day.sunrise) && HHMM_RE.test(day.sunset));
    assert.ok(typeof day.tideType === 'string' && day.tideType.length > 0);
  }
  assert.ok(Array.isArray(md.hourly) && md.hourly.length === 169, 'multiDay.hourly 应为 169 点');
  for (let i = 0; i <= 168; i += 1) {
    const h = md.hourly[i];
    for (const k of ['index', 'dayIndex', 'date', 'hour', 'height', 'trend']) {
      assert.ok(k in h, `multiDay.hourly[${i}] 缺少 ${k}`);
    }
    assert.equal(h.index, i);
    assert.equal(h.dayIndex, Math.floor(i / 24));
    const expectDate = i < 168 ? md.days[Math.floor(i / 24)].date : addDays(date, 7);
    assert.equal(h.date, expectDate);
    assert.equal(h.hour, `${String(i % 24).padStart(2, '0')}:00`);
    assert.equal(typeof h.height, 'number');
    assert.ok(['rising', 'falling', 'slack'].includes(h.trend));
    if (i < 24) assert.equal(h.height, tide.hourly[i].height, 'multiDay 前 24 点应与 tide.hourly 一致');
    if (i > 0) assert.ok(Math.abs(h.height - md.hourly[i - 1].height) <= 1.2, `multiDay 相邻小时跳变过大 @${i}`);
  }
  for (const b of [24, 48, 72, 96, 120, 144, 168]) {
    const dMid = Math.abs(md.hourly[b].height - md.hourly[b - 1].height);
    const dPrev = Math.abs(md.hourly[b - 1].height - md.hourly[b - 2].height);
    const dNext =
      b < 168
        ? Math.abs(md.hourly[b + 1].height - md.hourly[b].height)
        : Math.max(
            dPrev,
            Math.abs(md.hourly[b - 2].height - md.hourly[b - 3].height),
            Math.abs(md.hourly[b - 3].height - md.hourly[b - 4].height)
          );
    assert.ok(
      dMid <= Math.max(dPrev, dNext) * 1.8 + 0.06,
      `跨午夜/尾端边界 ${b} 不平滑: mid=${dMid.toFixed(2)} prev=${dPrev.toFixed(2)} next=${dNext.toFixed(2)}`
    );
  }
  assert.ok(Array.isArray(md.extremes) && md.extremes.length >= 20, 'multiDay.extremes 应包含 7 天全部极值');
  const extByDay = {};
  for (let di = 0; di < 7; di += 1) extByDay[di] = { high: 0, low: 0 };
  let prevHf = -1;
  for (const e of md.extremes) {
    for (const k of ['dayIndex', 'date', 'type', 'time', 'hourFloat', 'height']) {
      assert.ok(k in e, `multiDay.extremes 缺少 ${k}`);
    }
    assert.ok(e.dayIndex >= 0 && e.dayIndex <= 6 && Number.isInteger(e.dayIndex));
    assert.equal(e.date, md.days[e.dayIndex].date);
    assert.ok(['high', 'low'].includes(e.type));
    assert.ok(HHMM_RE.test(e.time));
    assert.equal(typeof e.height, 'number');
    const [hh, mm] = e.time.split(':').map(Number);
    const expHf = Math.round((e.dayIndex * 24 + hh + mm / 60) * 100) / 100;
    assert.ok(Math.abs(e.hourFloat - expHf) <= 0.011, `hourFloat 计算错误: ${e.hourFloat} vs ${expHf}`);
    assert.ok(e.hourFloat < 168 + 0.011, `hourFloat 应覆盖 0..168: ${e.hourFloat}`);
    assert.ok(e.hourFloat > prevHf, 'multiDay.extremes 应按 hourFloat 严格递增');
    prevHf = e.hourFloat;
    extByDay[e.dayIndex][e.type] += 1;
  }
  for (const di of [0, 1, 2, 3, 4, 5, 6]) {
    assert.ok(extByDay[di].high >= 1 && extByDay[di].low >= 1, `第 ${di} 天极值应同时含高潮与低潮`);
  }

  const w = body.weather;
  for (const k of ['temp', 'feelsLike', 'condition', 'icon', 'windDir', 'windDirDeg', 'windSpeedMs', 'windGustMs', 'windScale', 'pressureHpa', 'pressureChange24h', 'humidity', 'precipitationMm', 'visibilityKm', 'sunrise', 'sunset', 'moonPhase', 'astronomy', 'rainNotice', 'warnings']) {
    assert.ok(k in w, `weather 缺少 ${k}`);
  }
  assert.ok(Array.isArray(w.warnings));
  // v1.2 weather.rainNotice
  assert.ok(typeof w.rainNotice === 'string' && w.rainNotice.startsWith('未来两小时'), `rainNotice 格式异常: ${w.rainNotice}`);
  assert.ok(/^\d{2}:\d{2}$/.test(w.sunrise) && /^\d{2}:\d{2}$/.test(w.sunset));
  // v1.1 weather.windDirDeg
  assert.equal(typeof w.windDirDeg, 'number', 'weather.windDirDeg 应为数字');
  assert.ok(Number.isFinite(w.windDirDeg) && w.windDirDeg >= 0 && w.windDirDeg <= 359, `windDirDeg 越界: ${w.windDirDeg}`);
  // v1.1 weather.astronomy
  const astro = w.astronomy;
  assert.ok(astro && typeof astro === 'object', 'weather.astronomy 缺失');
  for (const k of ['lunarDate', 'lunarDayShort', 'moonAgeDays', 'moonIlluminationPct', 'moonDistanceKm', 'moonrise', 'moonset', 'dawn', 'sunrise', 'solarNoon', 'sunset', 'dusk', 'daylightMinutes', 'nightMinutes']) {
    assert.ok(k in astro, `astronomy 缺少 ${k}`);
  }
  assert.ok(typeof astro.lunarDate === 'string' && astro.lunarDate.includes('农历'), 'lunarDate 应含农历');
  assert.ok(typeof astro.lunarDayShort === 'string' && astro.lunarDayShort.length >= 1);
  assert.ok(typeof astro.moonAgeDays === 'number' && astro.moonAgeDays >= 0 && astro.moonAgeDays < 30);
  assert.ok(Number.isInteger(astro.moonIlluminationPct) && astro.moonIlluminationPct >= 0 && astro.moonIlluminationPct <= 100);
  assert.ok(typeof astro.moonDistanceKm === 'number' && astro.moonDistanceKm > 350000 && astro.moonDistanceKm < 410000);
  for (const k of ['moonrise', 'moonset', 'dawn', 'sunrise', 'solarNoon', 'sunset', 'dusk']) {
    assert.ok(HHMM_RE.test(astro[k]), `astronomy.${k} 应为 HH:MM: ${astro[k]}`);
  }
  assert.equal(astro.sunrise, w.sunrise);
  assert.equal(astro.sunset, w.sunset);
  assert.ok(Number.isInteger(astro.daylightMinutes) && astro.daylightMinutes > 0);
  assert.ok(Number.isInteger(astro.nightMinutes) && astro.nightMinutes >= 0);
  assert.equal(astro.daylightMinutes + astro.nightMinutes, 1440, '日照+夜晚应等于 1440 分钟');

  const m = body.marine;
  for (const k of ['waveHeightM', 'wavePeriodS', 'waterTempC']) assert.equal(typeof m[k], 'number', `marine.${k} 应为数字`);

  // v1.1 hourlyDetail：24 条逐小时风浪与潮汐明细
  const hd = body.hourlyDetail;
  assert.ok(Array.isArray(hd) && hd.length === 24, 'hourlyDetail 应为 24 条');
  const EXTREME_KEYS = ['hour', 'temp', 'feelsLike', 'humidity', 'condition', 'icon', 'pressureHpa', 'pressureDelta', 'windDir', 'windDirDeg', 'windSpeedMs', 'windSpeedKmh', 'windGustMs', 'windGustKmh', 'windScale', 'precipitationMm', 'precipProb', 'waveHeightM', 'wavePeriodS', 'waveLabel', 'waterTempC', 'dissolvedOxygenMgL', 'dissolvedOxygenDelta', 'waterTempDelta', 'tempComfort', 'tideHeight', 'tideRateMh', 'tideTrend', 'isExtreme'];
  for (let i = 0; i < 24; i += 1) {
    const d = hd[i];
    for (const k of EXTREME_KEYS) assert.ok(k in d, `hourlyDetail[${i}] 缺少 ${k}`);
    assert.equal(d.hour, `${String(i).padStart(2, '0')}:00`);
    for (const k of ['temp', 'feelsLike', 'pressureDelta', 'windDirDeg', 'windSpeedMs', 'windSpeedKmh', 'windGustMs', 'windGustKmh', 'precipitationMm', 'precipProb', 'waveHeightM', 'wavePeriodS', 'waterTempC', 'dissolvedOxygenMgL', 'dissolvedOxygenDelta', 'waterTempDelta', 'tideHeight', 'tideRateMh']) {
      assert.equal(typeof d[k], 'number', `hourlyDetail[${i}].${k} 应为数字`);
    }
    // v1.2 新字段取值校验
    assert.ok(d.precipProb >= 0 && d.precipProb <= 100, `precipProb 越界: ${d.precipProb}`);
    assert.ok(d.dissolvedOxygenMgL >= 4.8 && d.dissolvedOxygenMgL <= 8.0, `v1.4 校准后溶氧量应在 4.8-8.0 mg/L: ${d.dissolvedOxygenMgL}`);
    assert.ok(TEMP_COMFORTS.includes(d.tempComfort), `tempComfort 非法: ${d.tempComfort}`);
    if (i === 0) {
      assert.equal(d.dissolvedOxygenDelta, 0, '00:00 溶氧变化应为 0');
      assert.equal(d.waterTempDelta, 0, '00:00 水温变化应为 0');
    }
    assert.ok(d.windDirDeg >= 0 && d.windDirDeg <= 359);
    assert.ok(Math.abs(d.windSpeedKmh - d.windSpeedMs * 3.6) <= 0.11, 'windSpeedKmh 换算不一致');
    assert.ok(Math.abs(d.windGustKmh - d.windGustMs * 3.6) <= 0.11, 'windGustKmh 换算不一致');
    assert.ok(Number.isInteger(d.humidity) && Number.isInteger(d.pressureHpa) && Number.isInteger(d.windScale));
    assert.equal(typeof d.condition, 'string');
    assert.equal(typeof d.icon, 'string');
    assert.equal(typeof d.windDir, 'string');
    assert.equal(typeof d.waveLabel, 'string');
    assert.ok(['rising', 'falling', 'slack'].includes(d.tideTrend), `tideTrend 非法: ${d.tideTrend}`);
    assert.equal(d.tideHeight, tide.hourly[i].height);
    if (d.isExtreme !== null) {
      assert.ok(d.isExtreme && typeof d.isExtreme === 'object', 'isExtreme 应为对象或 null');
      assert.ok(['high', 'low'].includes(d.isExtreme.type));
      assert.ok(HHMM_RE.test(d.isExtreme.time));
      assert.equal(typeof d.isExtreme.height, 'number');
      assert.equal(Math.floor(Number(d.isExtreme.time.slice(0, 2))), i, 'isExtreme 必须落在对应小时');
    }
  }
  const extremeInDetail = hd.filter((d) => d.isExtreme !== null);
  assert.ok(extremeInDetail.length >= 2, 'hourlyDetail 应包含潮汐极值点');
  for (const e of tide.extremes) {
    const hourIdx = Number(e.time.slice(0, 2));
    assert.ok(hd[hourIdx].isExtreme && hd[hourIdx].isExtreme.time === e.time, `极值 ${e.time} 未标注到对应小时`);
  }

  // v1.5 hourlyDetail7d：连续 7 天 168 小时明细，前 24 项与 hourlyDetail 完全对齐
  const hd7 = body.hourlyDetail7d;
  assert.ok(Array.isArray(hd7) && hd7.length === 168, 'hourlyDetail7d 应为 168 条');
  const EXTRA7_KEYS = ['index', 'dayIndex', 'date', 'dayLabel', 'shortDate', 'weekday'];
  const NUM_KEYS = ['temp', 'feelsLike', 'pressureDelta', 'windDirDeg', 'windSpeedMs', 'windSpeedKmh', 'windGustMs', 'windGustKmh', 'precipitationMm', 'precipProb', 'waveHeightM', 'wavePeriodS', 'waterTempC', 'dissolvedOxygenMgL', 'dissolvedOxygenDelta', 'waterTempDelta', 'tideHeight', 'tideRateMh'];
  for (let idx = 0; idx < 168; idx += 1) {
    const d = hd7[idx];
    for (const k of EXTREME_KEYS) assert.ok(k in d, `hourlyDetail7d[${idx}] 缺少 ${k}`);
    for (const k of EXTRA7_KEYS) assert.ok(k in d, `hourlyDetail7d[${idx}] 缺少 ${k}`);
    assert.equal(d.index, idx);
    const di = Math.floor(idx / 24);
    assert.equal(d.dayIndex, di, `hourlyDetail7d[${idx}].dayIndex 错误`);
    const expDate = addDays(date, di);
    assert.equal(d.date, expDate);
    assert.equal(d.shortDate, `${expDate.slice(5, 7)}/${expDate.slice(8, 10)}`);
    const wdNum = new Date(`${expDate}T00:00:00Z`).getUTCDay();
    assert.equal(d.weekday, WEEKDAY_NAMES[wdNum], `hourlyDetail7d[${idx}].weekday 错误`);
    const expLabel = baseIsToday && di < 3 ? ['今天', '明天', '后天'][di] : d.weekday;
    assert.equal(d.dayLabel, expLabel, `hourlyDetail7d[${idx}].dayLabel 错误`);
    assert.equal(d.hour, `${String(idx % 24).padStart(2, '0')}:00`);
    for (const k of NUM_KEYS) assert.equal(typeof d[k], 'number', `hourlyDetail7d[${idx}].${k} 应为数字`);
    assert.ok(Number.isFinite(d.temp) && Number.isFinite(d.tideHeight), `hourlyDetail7d[${idx}] 存在非有限数值`);
    assert.ok(d.precipProb >= 0 && d.precipProb <= 100);
    assert.ok(d.dissolvedOxygenMgL >= 4.8 && d.dissolvedOxygenMgL <= 8.0);
    assert.ok(TEMP_COMFORTS.includes(d.tempComfort));
    assert.ok(['rising', 'falling', 'slack'].includes(d.tideTrend));
    assert.ok(d.windDirDeg >= 0 && d.windDirDeg <= 359);
    assert.equal(typeof d.condition, 'string');
    assert.equal(typeof d.icon, 'string');
    assert.equal(typeof d.waveLabel, 'string');
    assert.equal(d.tideHeight, md.hourly[idx].height, `hourlyDetail7d[${idx}].tideHeight 应与 multiDay 一致`);
    if (idx % 24 === 0) {
      // 每日 00:00 变化量归零（与 hourlyDetail 字段定义一致）
      assert.equal(d.dissolvedOxygenDelta, 0);
      assert.equal(d.waterTempDelta, 0);
      assert.equal(d.pressureDelta, 0);
    }
    if (idx < 24) {
      for (const k of Object.keys(hd[idx])) {
        assert.deepEqual(d[k], hd[idx][k], `hourlyDetail7d[${idx}].${k} 应与 hourlyDetail 对齐`);
      }
    }
  }

  const f = body.fishing;
  for (const k of ['overallScore', 'overallLevel', 'overallLabel', 'safetyAlert', 'safetyReasons', 'season', 'goldenWindows', 'recommendedMethods', 'targetFish', 'summaryTips', 'hourly', 'speciesForecast', 'weekSummary']) {
    assert.ok(k in f, `fishing 缺少 ${k}`);
  }
  assert.ok(Number.isInteger(f.overallScore) && f.overallScore >= 0 && f.overallScore <= 100);
  assert.equal(typeof f.safetyAlert, 'boolean');
  assert.ok(Array.isArray(f.safetyReasons) && Array.isArray(f.goldenWindows));
  assert.ok(['春季', '夏季', '秋季', '冬季'].includes(f.season));
  assert.ok(Array.isArray(f.hourly) && f.hourly.length === 24, 'fishing.hourly 应为 24 条');
  for (const h of f.hourly) {
    for (const k of ['hour', 'score', 'level', 'tidePhase', 'tideHeight', 'windSpeedMs', 'windScale', 'waveHeightM', 'pressureHpa', 'safetyBlocked', 'reason']) {
      assert.ok(k in h, `hourly 缺少 ${k}`);
    }
    assert.ok(h.score >= 0 && h.score <= 100, `hourly.score 越界: ${h.score}`);
    assert.ok(['涨潮', '落潮', '平潮'].includes(h.tidePhase));
    assert.equal(typeof h.safetyBlocked, 'boolean');
    if (h.safetyBlocked) {
      assert.equal(h.level, 'danger');
      assert.ok(h.score <= 20, `安全阻塞小时分数应 ≤20，实际 ${h.score}`);
    }
  }
  for (const g of f.goldenWindows) {
    for (const k of ['start', 'end', 'peakScore', 'reason']) assert.ok(k in g, `goldenWindow 缺少 ${k}`);
    assert.ok(/^\d{2}:\d{2}$/.test(g.start) && /^\d{2}:\d{2}$/.test(g.end));
  }
  assert.equal(f.recommendedMethods.length, 5);
  for (const rm of f.recommendedMethods) {
    assert.ok(['岸钓', '矶钓', '路亚', '船钓', '赶海'].includes(rm.method));
    assert.ok(['推荐', '适宜', '一般', '不建议'].includes(rm.suitability), `suitability 非法: ${rm.suitability}`);
    assert.equal(typeof rm.tip, 'string');
  }
  assert.ok(f.targetFish.length > 0);
  for (const tf of f.targetFish) {
    for (const k of ['name', 'activity', 'bait', 'depth']) assert.ok(k in tf, `targetFish 缺少 ${k}`);
  }
  assert.ok(f.summaryTips.length > 0);
  // v1.2 speciesForecast：9 种鱼（鲫鱼置顶）+ 24 小时分鱼种评分 + 差异化安全约束
  assert.ok(Array.isArray(f.speciesForecast) && f.speciesForecast.length === 9, 'speciesForecast 应为 9 种鱼');
  assert.equal(f.speciesForecast[0].id, 'crucian-carp', '鲫鱼必须排第 1 位');
  const severeFreshWarning = (w.warnings || []).some((x) => /雷电|台风/.test(`${x.title || ''}${x.type || ''}${x.typeName || ''}`));
  const bjNowHour = beijingNowParts().hour;
  for (let i = 0; i < 9; i += 1) {
    const sp = f.speciesForecast[i];
    for (const k of ['id', 'name', 'image', 'category', 'methods', 'score', 'currentHourScore', 'dayAvgScore', 'peakScore', 'activity', 'ratingLabel', 'fishIcons', 'bait', 'depth', 'reason', 'hourlyScores', 'goldenWindows', 'factorBreakdown', 'algorithmNote']) {
      assert.ok(k in sp, `speciesForecast[${i}] 缺少 ${k}`);
    }
    assert.equal(sp.id, SPECIES_IDS[i]);
    assert.equal(sp.name, SPECIES_NAMES[i]);
    assert.equal(sp.image, `/images/fish/${sp.id}.png`);
    assert.equal(sp.category, SPECIES_CATEGORY[sp.id], `${sp.name} category 非法`);
    assert.deepEqual(sp.methods, SPECIES_METHODS[sp.id], `${sp.name} methods 非法`);
    assert.ok(Number.isInteger(sp.score) && sp.score >= 0 && sp.score <= 100, `species score 越界: ${sp.score}`);
    assert.ok(['高', '中', '低'].includes(sp.activity));
    assert.ok(RATING_LABELS.includes(sp.ratingLabel), `ratingLabel 非法: ${sp.ratingLabel}`);
    assert.ok([1, 2, 3].includes(sp.fishIcons) && Number.isInteger(sp.fishIcons), `fishIcons 非法: ${sp.fishIcons}`);
    const expectRating = sp.score >= 85 ? '爆护' : sp.score >= 68 ? '有口' : sp.score >= 52 ? '一般' : sp.score >= 38 ? '偏弱' : '谨慎';
    assert.equal(sp.ratingLabel, expectRating, `${sp.name} ratingLabel 与分数不一致`);
    const expectIcons = sp.score >= 78 ? 3 : sp.score >= 55 ? 2 : 1;
    assert.equal(sp.fishIcons, expectIcons, `${sp.name} fishIcons 与分数不一致`);
    assert.equal(typeof sp.bait, 'string');
    assert.equal(typeof sp.depth, 'string');
    assert.ok(typeof sp.reason === 'string' && sp.reason.length > 0);
    // v1.4 算法透明字段
    assert.ok(sp.factorBreakdown && typeof sp.factorBreakdown === 'object', `${sp.name} factorBreakdown 缺失`);
    for (const fk of ['pressure', 'temp', 'oxygen', 'tideFlow', 'solunar', 'wind']) {
      const fv = sp.factorBreakdown[fk];
      assert.ok(Number.isInteger(fv) && fv >= 0 && fv <= 100, `${sp.name} factorBreakdown.${fk} 应为 0-100 整数: ${fv}`);
    }
    assert.ok(typeof sp.algorithmNote === 'string' && sp.algorithmNote.length > 0, `${sp.name} algorithmNote 应为非空字符串`);
    assert.ok(Array.isArray(sp.goldenWindows), `${sp.name} goldenWindows 应为数组`);
    for (const gw of sp.goldenWindows) assertGoldenWindowShape(gw, sp.name);
    assert.ok(Array.isArray(sp.hourlyScores) && sp.hourlyScores.length === 24, `${sp.name} hourlyScores 应为 24 条`);
    // v1.5.1 顶部卡片与表格当前小时/均值/峰值对齐
    const sumScores = sp.hourlyScores.reduce((a, b) => a + b, 0);
    assert.equal(sp.dayAvgScore, Math.round(sumScores / 24), `${sp.name} dayAvgScore 应为 24h 均分`);
    assert.equal(sp.peakScore, Math.max(...sp.hourlyScores), `${sp.name} peakScore 应为 24h 最高分`);
    assert.ok(Number.isInteger(sp.dayAvgScore) && Number.isInteger(sp.peakScore));
    if (baseIsToday) {
      assert.equal(sp.currentHourScore, sp.hourlyScores[bjNowHour], `${sp.name} currentHourScore 应等于当前小时分`);
      assert.equal(sp.score, sp.currentHourScore, `${sp.name} 查看今天时 score 应严格等于 currentHourScore`);
    } else {
      assert.equal(sp.currentHourScore, null, `${sp.name} 非今天时 currentHourScore 应为 null`);
      const core = sp.hourlyScores.slice(6, 21);
      assert.equal(sp.score, Math.round(core.reduce((a, b) => a + b, 0) / core.length), `${sp.name} 非今天时 score 应为白天 06-20 时均分`);
    }
    const isSea = sp.category === '海钓';
    for (let h = 0; h < 24; h += 1) {
      const v = sp.hourlyScores[h];
      assert.ok(Number.isInteger(v) && v >= 0 && v <= 100, `${sp.name} hourlyScores[${h}] 越界: ${v}`);
      // v1.5.1：封顶小时按原始分平滑压缩至 8~20（海钓按小时独立判定，淡水仅极端阈值/预警）
      let blockedByRule;
      if (isSea) blockedByRule = f.hourly[h].safetyBlocked;
      else {
        blockedByRule =
          severeFreshWarning || hd[h].windSpeedMs >= 17.2 || hd[h].windGustMs >= 24.5;
      }
      if (blockedByRule) {
        assert.ok(v >= 8 && v <= 20, `${sp.name} 封顶小时分(${h})应在 8~20，实际 ${v}`);
      }
    }
  }
  // v1.1 weekSummary（v1.1 审查后顶层与 fishing 下同时暴露）
  assert.deepEqual(body.weekSummary, f.weekSummary, '顶层 weekSummary 应与 fishing.weekSummary 一致');
  // v1.1 weekSummary：从今天起 7 天概览
  assert.ok(Array.isArray(f.weekSummary) && f.weekSummary.length === 7, 'weekSummary 应为 7 天');
  const weekStart = todayBeijing();
  for (let i = 0; i < 7; i += 1) {
    const day = f.weekSummary[i];
    for (const k of ['date', 'label', 'weekday', 'shortDate', 'lunarDay', 'icon', 'condition', 'tideType', 'score']) {
      assert.ok(k in day, `weekSummary[${i}] 缺少 ${k}`);
    }
    const expectDate = addDays(weekStart, i);
    assert.equal(day.date, expectDate, `weekSummary[${i}].date 应为 ${expectDate}`);
    assert.equal(day.weekday, new Date(`${expectDate}T00:00:00Z`).getUTCDay());
    assert.equal(day.shortDate, `${expectDate.slice(5, 7)}/${expectDate.slice(8, 10)}`);
    assert.ok(typeof day.label === 'string' && day.label.length > 0);
    assert.ok(typeof day.lunarDay === 'string' && day.lunarDay.length > 0);
    assert.ok(['大潮', '中潮', '小潮'].includes(day.tideType), `weekSummary tideType 非法: ${day.tideType}`);
    assert.ok(Number.isInteger(day.score) && day.score >= 0 && day.score <= 100);
    assert.equal(typeof day.icon, 'string');
    assert.equal(typeof day.condition, 'string');
  }
  assert.equal(f.weekSummary[0].label, '今天');
  assert.equal(f.weekSummary[1].label, '明天');
  assert.equal(f.weekSummary[2].label, '后天');
  if (date === weekStart) assert.equal(f.weekSummary[0].score, f.overallScore);
  if (f.safetyAlert) {
    assert.equal(f.overallLevel, 'danger');
    assert.ok(f.overallScore <= 20, `safetyAlert 时 overallScore 应 ≤20，实际 ${f.overallScore}`);
    assert.ok(f.safetyReasons.length > 0);
  }
  assert.ok(body.disclaimer.includes('仅供参考'));
}

function makeSyntheticData(overrides = {}) {
  const station = getStation('dinghai');
  const dateStr = '2026-12-25';
  const off = buildOfflineWeather(station, dateStr);
  const tide = generateHarmonicTide(station, dateStr, { refHour: 12, refMinute: 0, isToday: false });
  const hourlyWeather = off.hourly.map((h) => ({ ...h }));
  const data = {
    station,
    dateStr,
    isToday: false,
    refHour: 12,
    refMinute: 0,
    tide,
    weather: { ...off.weather, warnings: [] },
    marine: { ...off.marine },
    hourlyWeather,
  };
  overrides(data);
  return data;
}

async function main() {
  const server = startServer({ port: 0 });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  console.log(`[selftest] server started on ${base}`);
  const dateToday = todayBeijing();
  const dateTomorrow = addDays(dateToday, 1);

  try {
    /* ---------- CORS ---------- */
    await test('OPTIONS 预检返回 204 并允许 X-QWeather-Key / X-QWeather-Host', async () => {
      const res = await fetch(`${base}/api/dashboard`, { method: 'OPTIONS' });
      assert.equal(res.status, 204);
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      const allowHeaders = res.headers.get('access-control-allow-headers') || '';
      assert.ok(allowHeaders.includes('X-QWeather-Key'));
      assert.ok(allowHeaders.includes('X-QWeather-Host'));
      assert.ok((res.headers.get('access-control-allow-methods') || '').includes('POST'));
    });

    /* ---------- 1. health ---------- */
    await test('GET /api/health 返回 HTTP 200 且字段符合契约', async () => {
      const res = await fetch(`${base}/api/health`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      assert.ok((res.headers.get('content-type') || '').includes('application/json'));
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.service, 'zhoushan-tide-api');
      assert.equal(typeof body.hasServerQWeatherKey, 'boolean');
      assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(body.timestamp), 'timestamp 应为 +08:00 ISO');
    });

    /* ---------- 2. stations ---------- */
    await test('GET /api/stations 返回舟山 7 大站点且坐标严格一致', async () => {
      const res = await fetch(`${base}/api/stations`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.ok(Array.isArray(body.stations));
      assert.equal(body.stations.length, 7);
      // v1.1：岱山高亭置顶，站点顺序固定
      assert.deepEqual(
        body.stations.map((s) => s.id),
        ['daishan', 'dinghai', 'shenjiamen', 'shengsi', 'zhujiajian', 'dongji', 'yangshan'],
        '站点顺序应为 岱山→定海→沈家门→嵊泗→朱家尖→东极→洋山'
      );
      assert.equal(body.stations[0].name, '岱山高亭');
      const expected = {
        dinghai: [30.008, 122.106, '定海', '舟山本岛'],
        shenjiamen: [29.946, 122.301, '沈家门', '普陀'],
        daishan: [30.244, 122.204, '岱山高亭', '岱山'],
        shengsi: [30.727, 122.457, '嵊泗泗礁', '嵊泗'],
        zhujiajian: [29.882, 122.415, '朱家尖', '普陀东沙'],
        dongji: [30.193, 122.685, '东极庙子湖', '东极列岛'],
        yangshan: [30.625, 122.065, '洋山港', '小洋山'],
      };
      for (const st of body.stations) {
        assert.ok(expected[st.id], `未知站点 ${st.id}`);
        const [lat, lng, name, area] = expected[st.id];
        assert.equal(st.lat, lat);
        assert.equal(st.lng, lng);
        assert.equal(st.name, name);
        assert.equal(st.area, area);
        for (const k of ['id', 'name', 'area', 'lat', 'lng']) {
          assert.equal(typeof st[k], k === 'lat' || k === 'lng' ? 'number' : 'string', `station.${k} 类型错误`);
        }
      }
    });

    /* ---------- 4. presets ---------- */
    await test('GET /api/spots/presets 返回 10-12 个舟山经典钓点且坐标合理', async () => {
      const res = await fetch(`${base}/api/spots/presets`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.ok(Array.isArray(body.spots));
      assert.ok(body.spots.length >= 10 && body.spots.length <= 12, `预置钓点数量应为 10-12，实际 ${body.spots.length}`);
      const stationIds = new Set(STATIONS.map((s) => s.id));
      const ids = new Set();
      for (const sp of body.spots) {
        for (const k of ['id', 'name', 'stationId', 'lat', 'lng', 'terrain', 'methods', 'fishSpecies', 'notes', 'isPreset']) {
          assert.ok(k in sp, `钓点缺少 ${k}`);
        }
        assert.ok(!ids.has(sp.id), `钓点 id 重复: ${sp.id}`);
        ids.add(sp.id);
        assert.ok(stationIds.has(sp.stationId), `stationId 非法: ${sp.stationId}`);
        assert.equal(sp.isPreset, true);
        assert.ok(sp.lat >= 29.7 && sp.lat <= 30.85, `${sp.name} 纬度不在舟山群岛范围: ${sp.lat}`);
        assert.ok(sp.lng >= 121.95 && sp.lng <= 122.85, `${sp.name} 经度不在舟山群岛范围: ${sp.lng}`);
        assert.ok(Array.isArray(sp.methods) && sp.methods.length > 0);
        assert.ok(Array.isArray(sp.fishSpecies) && sp.fishSpecies.length > 0);
      }
      const st = new Set(body.spots.map((s) => s.stationId));
      for (const id of stationIds) assert.ok(st.has(id), `站点 ${id} 未覆盖预置钓点`);
    });

    /* ---------- 3. dashboard ---------- */
    await test('GET /api/dashboard（默认参数 → 岱山高亭今天）返回 200 且完整符合契约', async () => {
      const res = await fetch(`${base}/api/dashboard`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assertDashboardShape(body, { stationId: 'daishan', date: dateToday });
      assert.equal(body.meta.stationName, '岱山高亭');
    });

    await test('GET /api/dashboard 指定站点与明天日期返回 200', async () => {
      const res = await fetch(`${base}/api/dashboard?station=zhujiajian&date=${dateTomorrow}`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assertDashboardShape(body, { stationId: 'zhujiajian', date: dateTomorrow });
      assert.equal(body.meta.stationName, '朱家尖');
    });

    await test('v1.5 7天数据：hourlyDetail7d(168) 与 tide.multiDay(7天/169点) 覆盖 date..date+6', async () => {
      const baseDate = '2026-12-26';
      const res = await fetch(`${base}/api/dashboard?station=daishan&date=${baseDate}`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assertDashboardShape(body, { stationId: 'daishan', date: baseDate });
      assert.equal(body.hourlyDetail7d.length, 168);
      assert.equal(body.hourlyDetail7d[0].date, baseDate);
      assert.equal(body.hourlyDetail7d[167].date, addDays(baseDate, 6));
      assert.equal(body.hourlyDetail7d[167].hour, '23:00');
      assert.equal(body.tide.multiDay.days.length, 7);
      assert.equal(body.tide.multiDay.days[6].date, addDays(baseDate, 6));
      assert.equal(body.tide.multiDay.hourly.length, 169);
      assert.equal(body.tide.multiDay.hourly[168].date, addDays(baseDate, 7));
      assert.equal(body.tide.multiDay.hourly[168].index, 168);
    });

    await test('GET /api/dashboard 全部 7 个站点均返回 200', async () => {
      for (const st of STATIONS) {
        const res = await fetch(`${base}/api/dashboard?station=${st.id}&date=${dateToday}`);
        assert.equal(res.status, 200, `站点 ${st.id} 未返回 200`);
        const body = await res.json();
        assertDashboardShape(body, { stationId: st.id, date: dateToday });
      }
    });

    await test('GET /api/dashboard 非法站点/日期返回 400 JSON', async () => {
      const r1 = await fetch(`${base}/api/dashboard?station=not-exist`);
      assert.equal(r1.status, 400);
      const j1 = await r1.json();
      assert.ok(j1.error);
      const r2 = await fetch(`${base}/api/dashboard?station=dinghai&date=2026-13-40`);
      assert.equal(r2.status, 400);
      const j2 = await r2.json();
      assert.ok(j2.error);
    });

    await test('15 分钟缓存：相同 station+date 第二次请求命中缓存（updatedAt 不变）', async () => {
      const r1 = await fetch(`${base}/api/dashboard?station=daishan&date=${dateToday}`);
      const b1 = await r1.json();
      await new Promise((r) => setTimeout(r, 30));
      const r2 = await fetch(`${base}/api/dashboard?station=daishan&date=${dateToday}`);
      const b2 = await r2.json();
      assert.equal(b1.meta.updatedAt, b2.meta.updatedAt, '缓存未生效（updatedAt 发生变化）');
    });

    /* ---------- 6. calendar（v1.1 新增） ---------- */
    await test('GET /api/calendar（默认参数 → 岱山高亭当月）返回 200 且字段符合契约', async () => {
      const res = await fetch(`${base}/api/calendar`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      const body = await res.json();
      assert.equal(body.stationId, 'daishan');
      assert.equal(body.stationName, '岱山高亭');
      assert.equal(body.month, dateToday.slice(0, 7));
      const [y, m] = body.month.split('-').map(Number);
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      assert.ok(Array.isArray(body.days) && body.days.length === daysInMonth, `当月天数应为 ${daysInMonth}`);
      for (let i = 0; i < body.days.length; i += 1) {
        const d = body.days[i];
        for (const k of ['date', 'day', 'weekday', 'lunarDay', 'tideClass', 'tidalRange', 'maxHigh', 'minLow']) {
          assert.ok(k in d, `calendar.days[${i}] 缺少 ${k}`);
        }
        const dayNum = i + 1;
        assert.equal(d.day, dayNum);
        assert.equal(d.date, `${body.month}-${String(dayNum).padStart(2, '0')}`);
        assert.equal(d.weekday, new Date(Date.UTC(y, m - 1, dayNum)).getUTCDay());
        assert.ok(typeof d.lunarDay === 'string' && d.lunarDay.length > 0);
        assert.ok(['大潮', '中潮', '小潮'].includes(d.tideClass), `tideClass 非法: ${d.tideClass}`);
        assert.equal(typeof d.tidalRange, 'number');
        assert.equal(typeof d.maxHigh, 'number');
        assert.equal(typeof d.minLow, 'number');
        assert.ok(d.tidalRange > 0.2 && d.tidalRange < 6, `tidalRange 异常: ${d.tidalRange}`);
        assert.ok(d.maxHigh > d.minLow);
        assert.ok(Math.abs(d.tidalRange - (d.maxHigh - d.minLow)) <= 0.02, 'tidalRange 应等于 maxHigh-minLow');
        const expectClass = d.tidalRange >= 2.7 ? '大潮' : d.tidalRange >= 1.9 ? '中潮' : '小潮';
        assert.equal(d.tideClass, expectClass, 'tideClass 应与 tidalRange 阈值一致');
      }
    });

    await test('GET /api/calendar 指定站点与月份（2026-12）返回 31 天且分类分布合理', async () => {
      const t0 = performance.now();
      const res = await fetch(`${base}/api/calendar?station=dinghai&month=2026-12`);
      const elapsed = performance.now() - t0;
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.stationId, 'dinghai');
      assert.equal(body.stationName, '定海');
      assert.equal(body.month, '2026-12');
      assert.equal(body.days.length, 31);
      assert.equal(body.days[0].date, '2026-12-01');
      assert.equal(body.days[0].weekday, 2, '2026-12-01 应为周二');
      assert.equal(body.days[30].date, '2026-12-31');
      assert.equal(body.days[30].weekday, 4, '2026-12-31 应为周四');
      const classes = new Set(body.days.map((d) => d.tideClass));
      assert.ok(classes.size >= 2, '整月应包含多种潮汐等级');
      for (const c of classes) assert.ok(['大潮', '中潮', '小潮'].includes(c));
      // 响应性能（首次计算含整月调和潮汐 + 农历）
      assert.ok(elapsed < 50, `首次 /api/calendar 响应应 <50ms，实际 ${elapsed.toFixed(1)}ms`);
      // 缓存命中应更快且内容一致
      const t1 = performance.now();
      const res2 = await fetch(`${base}/api/calendar?station=dinghai&month=2026-12`);
      const elapsed2 = performance.now() - t1;
      const body2 = await res2.json();
      assert.deepEqual(body2, body, '缓存返回内容应一致');
      assert.ok(elapsed2 < 50, `缓存 /api/calendar 响应应 <50ms，实际 ${elapsed2.toFixed(1)}ms`);
    });

    await test('GET /api/calendar 非法月份/站点返回 400 JSON', async () => {
      for (const bad of ['2026-13', 'abc', '2026-00', '2026-1', '1800-01']) {
        const r = await fetch(`${base}/api/calendar?station=daishan&month=${encodeURIComponent(bad)}`);
        assert.equal(r.status, 400, `非法月份 ${bad} 应返回 400`);
        const j = await r.json();
        assert.ok(j.error);
      }
      const r2 = await fetch(`${base}/api/calendar?station=not-exist`);
      assert.equal(r2.status, 400);
      const j2 = await r2.json();
      assert.ok(j2.error);
      const r3 = await fetch(`${base}/api/calendar`, { method: 'POST' });
      assert.equal(r3.status, 405);
    });

    /* ---------- 5. advice/spot ---------- */
    await test('POST /api/advice/spot（指定 stationId）返回 200 且结构符合契约', async () => {
      const res = await fetch(`${base}/api/advice/spot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '我的秘密礁石点',
          lat: 29.91,
          lng: 122.38,
          stationId: 'zhujiajian',
          methods: ['矶钓', '路亚'],
          fishSpecies: ['黑鲷', '海鲈鱼'],
          date: dateToday,
        }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.spotName, '我的秘密礁石点');
      assert.equal(body.matchedStation.id, 'zhujiajian');
      assert.equal(body.matchedStation.name, '朱家尖');
      assert.equal(typeof body.matchedStation.distanceKm, 'number');
      assert.equal(body.date, dateToday);
      assert.ok(['春季', '夏季', '秋季', '冬季'].includes(body.season));
      assert.ok(Number.isInteger(body.score) && body.score >= 0 && body.score <= 100);
      assert.ok(['excellent', 'good', 'fair', 'poor', 'bad', 'danger'].includes(body.level));
      assert.equal(typeof body.safetyAlert, 'boolean');
      assert.ok(Array.isArray(body.safetyReasons));
      assert.ok(Array.isArray(body.goldenWindows));
      assert.ok(Array.isArray(body.methodAdvice) && body.methodAdvice.length === 2);
      assert.equal(body.methodAdvice[0].method, '矶钓');
      for (const ma of body.methodAdvice) {
        for (const k of ['method', 'verdict', 'detail']) assert.ok(k in ma, `methodAdvice 缺少 ${k}`);
      }
      assert.ok(Array.isArray(body.speciesAdvice) && body.speciesAdvice.length === 2);
      for (const sa of body.speciesAdvice) {
        for (const k of ['fish', 'seasonMatch', 'tip']) assert.ok(k in sa, `speciesAdvice 缺少 ${k}`);
      }
      assert.ok(Array.isArray(body.hourly) && body.hourly.length === 24);
      for (const h of body.hourly) {
        for (const k of ['hour', 'score', 'level', 'tidePhase', 'tideHeight', 'windSpeedMs', 'windScale', 'waveHeightM', 'pressureHpa', 'safetyBlocked', 'reason']) {
          assert.ok(k in h, `advice.hourly 缺少 ${k}`);
        }
      }
      assert.ok(Array.isArray(body.tips) && body.tips.length > 0);
      if (body.safetyAlert) {
        assert.equal(body.level, 'danger');
        assert.ok(body.score <= 20);
      }
    });

    await test('POST /api/advice/spot（未传 stationId）自动匹配最近站点', async () => {
      const res = await fetch(`${base}/api/advice/spot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '自动匹配测试', lat: 29.878, lng: 122.417, methods: ['岸钓'], fishSpecies: ['鲈鱼'], date: dateToday }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.matchedStation.id, 'zhujiajian');
      assert.ok(body.matchedStation.distanceKm < 5, `最近站点距离过大: ${body.matchedStation.distanceKm}`);
      assert.equal(body.spotName, '自动匹配测试');
      assert.equal(body.methodAdvice.length, 1);
      assert.equal(body.speciesAdvice.length, 1);
    });

    await test('POST /api/advice/spot 非法入参返回 400 JSON（非 500）', async () => {
      const r1 = await fetch(`${base}/api/advice/spot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'bad', lat: 'abc', lng: 122.3 }),
      });
      assert.equal(r1.status, 400);
      const j1 = await r1.json();
      assert.ok(j1.error);
      const r2 = await fetch(`${base}/api/advice/spot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{bad json',
      });
      assert.equal(r2.status, 400);
      const r3 = await fetch(`${base}/api/advice/spot`, { method: 'POST', body: JSON.stringify({ name: 'x', lat: 29.9, lng: 122.3, date: 'bad-date' }) });
      assert.equal(r3.status, 400);
    });

    await test('未知路由返回 404、错误方法返回 405', async () => {
      const r404 = await fetch(`${base}/api/unknown`);
      assert.equal(r404.status, 404);
      const r405 = await fetch(`${base}/api/advice/spot`);
      assert.equal(r405.status, 405);
    });

    await test('GET /api/dashboard 带自定义 X-QWeather-Key/Host 请求头也可正常容错（假 Key 自动降级）', async () => {
      const res = await fetch(`${base}/api/dashboard?station=dinghai&date=${dateToday}`, {
        headers: { 'X-QWeather-Key': 'invalid-test-key', 'X-QWeather-Host': 'devapi.qweather.com' },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.ok(SOURCE_MODES.includes(body.meta.sourceMode));
      assert.ok(body.meta.sourceMode.startsWith('fallback'), '假 Key 应优雅降级到 fallback 模式');
    });

    /* ---------- 安全红线与打分引擎单测 ---------- */
    await test('安全红线：阵风 >= 13.9 m/s 强制 danger 且分数封顶 <= 20', async () => {
      const data = makeSyntheticData((d) => {
        d.hourlyWeather[11].windGustMs = 14.5;
      });
      const f = buildFishing(data);
      assert.equal(f.safetyAlert, true);
      assert.equal(f.overallLevel, 'danger');
      assert.ok(f.overallScore <= 20);
      assert.equal(f.hourly[11].safetyBlocked, true);
      assert.equal(f.hourly[11].level, 'danger');
      assert.ok(f.hourly[11].score <= 20);
      assert.ok(f.safetyReasons.some((r) => r.includes('阵风')));
      assert.equal(f.goldenWindows.length, 0);
      assert.ok(f.recommendedMethods.every((m) => m.suitability === '不建议'));
      // v1.5.1：海钓仅第 11 小时（自身触发阵风红线）封顶 8~20，不连坐其他安全小时；淡水鱼常规阵风仅平滑扣分
      const seaSpecies = f.speciesForecast.filter((sp) => sp.category === '海钓');
      assert.equal(seaSpecies.length, 6);
      for (const sp of seaSpecies) {
        assert.ok(sp.hourlyScores[11] >= 8 && sp.hourlyScores[11] <= 20, `${sp.name} 阵风红线小时应封顶 8~20`);
        assert.ok(sp.hourlyScores.some((v) => v > 20), `${sp.name} 非封顶小时不应被连坐封顶`);
      }
      for (const id of ['crucian-carp', 'carp', 'culter']) {
        const sp = speciesOf(f, id);
        assert.ok(sp.score > 20, `${sp.name} 淡水鱼不应被普通海钓红线封顶: ${sp.score}`);
        assert.ok(sp.hourlyScores.every((v) => v > 20), `${sp.name} 淡水鱼常规阵风不应出现 20 硬封顶`);
      }
    });

    await test('安全红线：平均风速 >= 10.8 m/s 强制 danger', async () => {
      const data = makeSyntheticData((d) => {
        d.hourlyWeather[9].windSpeedMs = 11.2;
        d.hourlyWeather[9].windScale = 6;
      });
      const f = buildFishing(data);
      assert.equal(f.safetyAlert, true);
      assert.equal(f.hourly[9].safetyBlocked, true);
      assert.ok(f.hourly[9].score <= 20);
      assert.ok(f.safetyReasons.some((r) => r.includes('平均风速')));
    });

    await test('安全红线：浪高 >= 2.0 m 强制 danger', async () => {
      const data = makeSyntheticData((d) => {
        d.hourlyWeather[14].waveHeightM = 2.3;
      });
      const f = buildFishing(data);
      assert.equal(f.safetyAlert, true);
      assert.equal(f.hourly[14].safetyBlocked, true);
      assert.ok(f.hourly[14].score <= 20);
      assert.ok(f.safetyReasons.some((r) => r.includes('浪高')));
    });

    await test('安全红线：存在气象预警强制全部小时 danger', async () => {
      const data = makeSyntheticData((d) => {
        d.weather.warnings = [{ title: '大风黄色预警', type: '大风', level: '黄色', text: 'test' }];
      });
      const f = buildFishing(data);
      assert.equal(f.safetyAlert, true);
      assert.ok(f.hourly.every((h) => h.safetyBlocked && h.level === 'danger' && h.score <= 20));
      assert.ok(f.safetyReasons.some((r) => r.includes('气象预警')));
    });

    await test('安全红线：能见度 < 1.0 km 强制 danger', async () => {
      const data = makeSyntheticData((d) => {
        d.hourlyWeather[6].visibilityKm = 0.6;
      });
      const f = buildFishing(data);
      assert.equal(f.safetyAlert, true);
      assert.equal(f.hourly[6].safetyBlocked, true);
      assert.ok(f.hourly[6].score <= 20);
      assert.ok(f.safetyReasons.some((r) => r.includes('能见度')));
    });

    await test('v1.2 差异化安全：浪高 >= 2.0m 时海钓鱼种 ≤20，淡水鱼不被海浪封顶', async () => {
      const data = makeSyntheticData((d) => {
        d.hourlyWeather[14].waveHeightM = 2.3;
      });
      const f = buildFishing(data);
      assert.equal(f.safetyAlert, true);
      const sea = f.speciesForecast.filter((s) => s.category === '海钓');
      const fresh = f.speciesForecast.filter((s) => s.category !== '海钓');
      assert.equal(sea.length, 6);
      assert.equal(fresh.length, 3);
      for (const s of sea) {
        assert.ok(s.hourlyScores[14] >= 8 && s.hourlyScores[14] <= 20, `${s.name} 浪高红线小时应封顶 8~20`);
        assert.ok(s.hourlyScores.some((v, i) => i !== 14 && v > 20), `${s.name} 非封顶小时不应被连坐封顶`);
      }
      for (const sp of fresh) {
        assert.ok(sp.score > 20, `${sp.name} 淡水鱼不应被海浪红线封顶: ${sp.score}`);
        assert.ok(sp.hourlyScores.some((v) => v > 20), `${sp.name} 逐小时分不应全部被海浪封顶`);
      }
    });

    await test('v1.5.1 淡水鱼极端阈值（阵风>=24.5 或 平均风>=17.2）：仅对应小时封顶 8~20，其余保留曲线', async () => {
      const data1 = makeSyntheticData((d) => {
        d.hourlyWeather[10].windGustMs = 26.0;
      });
      const f1 = buildFishing(data1);
      for (const id of ['crucian-carp', 'carp', 'culter']) {
        const sp = speciesOf(f1, id);
        assert.ok(sp.hourlyScores[10] >= 8 && sp.hourlyScores[10] <= 20, `${sp.name} 阵风 26m/s 时该小时应封顶 8~20`);
        assert.ok(sp.hourlyScores.every((v, i) => i === 10 || v > 20), `${sp.name} 其他小时应保留真实分数`);
        assert.ok(sp.score > 20, `${sp.name} 单小时极端阵风不应压低全天总分`);
      }
      const data2 = makeSyntheticData((d) => {
        d.hourlyWeather[8].windSpeedMs = 17.5;
        d.hourlyWeather[8].windGustMs = 22;
        d.hourlyWeather[8].windScale = 8;
      });
      const f2 = buildFishing(data2);
      for (const id of ['crucian-carp', 'carp', 'culter']) {
        const sp = speciesOf(f2, id);
        assert.ok(sp.hourlyScores[8] >= 8 && sp.hourlyScores[8] <= 20, `${sp.name} 平均风 17.5m/s 时该小时应封顶 8~20`);
        assert.ok(sp.hourlyScores.some((v, i) => i !== 8 && v > 20), `${sp.name} 其他小时应保留真实分数`);
      }
    });

    await test('v1.5.1 淡水鱼雷电预警：全部小时平滑封顶 8~20 且黄金时段为空', async () => {
      const data = makeSyntheticData((d) => {
        d.weather.warnings = [{ title: '雷电黄色预警', type: '雷电', level: '黄色', text: 'test' }];
      });
      const f = buildFishing(data);
      for (const id of ['crucian-carp', 'carp', 'culter']) {
        const sp = speciesOf(f, id);
        assert.ok(sp.hourlyScores.every((v) => v >= 8 && v <= 20), `${sp.name} 雷电预警应平滑封顶 8~20`);
        assert.ok(sp.score <= 20);
        assert.equal(sp.ratingLabel, '谨慎');
        assert.equal(sp.goldenWindows.length, 0);
      }
    });

    await test('v1.5.1 淡水鱼常规大风平滑扣分：5-7 级风/阵风 14-22m/s 无 20 悬崖且梯度连续', async () => {
      const data = makeSyntheticData((d) => {
        d.hourlyWeather.forEach((h, i) => {
          h.windSpeedMs = 7.2 + (i % 8) * 0.45;
          h.windGustMs = 13.5 + (i % 8) * 1.1;
          h.windScale = 5;
        });
      });
      const f = buildFishing(data);
      for (const id of ['crucian-carp', 'carp', 'culter']) {
        const sp = speciesOf(f, id);
        assert.ok(sp.hourlyScores.every((v) => v > 20), `${sp.name} 常规大风不应出现 20 硬封顶`);
        assert.ok(new Set(sp.hourlyScores).size >= 6, `${sp.name} 逐小时应有清晰梯度变化`);
        assert.ok(Math.max(...sp.hourlyScores) - Math.min(...sp.hourlyScores) >= 8, `${sp.name} 梯度跨度不足`);
        for (let h = 1; h < 24; h += 1) {
          assert.ok(Math.abs(sp.hourlyScores[h] - sp.hourlyScores[h - 1]) <= 15, `${sp.name} 相邻小时分值跳变过大`);
        }
      }
    });

    await test('v1.5.1 海钓全天安全封顶：8~20 平滑映射保留小时区分度（非一排死板 20）', async () => {
      const data = makeSyntheticData((d) => {
        d.hourlyWeather.forEach((h) => {
          h.waveHeightM = 2.6;
        });
      });
      const f = buildFishing(data);
      assert.equal(f.safetyAlert, true);
      for (const sp of f.speciesForecast.filter((s) => s.category === '海钓')) {
        assert.ok(sp.hourlyScores.every((v) => v >= 8 && v <= 20), `${sp.name} 全天封顶应严格在 8~20`);
        assert.ok(new Set(sp.hourlyScores).size >= 2, `${sp.name} 封顶后仍应保留小时区分度`);
        assert.ok(sp.score <= 20, `${sp.name} 全天封顶总分应 <=20`);
        assert.equal(sp.goldenWindows.length, 0);
      }
      for (const id of ['crucian-carp', 'carp', 'culter']) {
        assert.ok(speciesOf(f, id).hourlyScores.every((v) => v > 20), '淡水鱼不应被海浪封顶');
      }
    });

    await test('v1.5.1 顶部卡片与表格对齐：今天取当前小时分，非今天取白天 06-20 时均分', async () => {
      const now = beijingNowParts();
      const dataToday = makeSyntheticData((d) => {
        d.dateStr = now.dateStr;
      });
      const fToday = buildFishing(dataToday);
      for (const sp of fToday.speciesForecast) {
        assert.equal(sp.currentHourScore, sp.hourlyScores[now.hour], `${sp.name} currentHourScore 应为当前小时分`);
        assert.equal(sp.score, sp.currentHourScore, `${sp.name} 今天 score 应等于当前小时分`);
        assert.equal(sp.dayAvgScore, Math.round(sp.hourlyScores.reduce((a, b) => a + b, 0) / 24));
        assert.equal(sp.peakScore, Math.max(...sp.hourlyScores));
        assert.equal(sp.ratingLabel, sp.score >= 85 ? '爆护' : sp.score >= 68 ? '有口' : sp.score >= 52 ? '一般' : sp.score >= 38 ? '偏弱' : '谨慎');
        assert.equal(sp.fishIcons, sp.score >= 78 ? 3 : sp.score >= 55 ? 2 : 1);
      }
      const otherDate = addDays(todayBeijing(), 3);
      const dataOther = makeSyntheticData((d) => {
        d.dateStr = otherDate;
      });
      const fOther = buildFishing(dataOther);
      for (const sp of fOther.speciesForecast) {
        assert.equal(sp.currentHourScore, null, `${sp.name} 非今天时 currentHourScore 应为 null`);
        const core = sp.hourlyScores.slice(6, 21);
        assert.equal(sp.score, Math.round(core.reduce((a, b) => a + b, 0) / core.length));
        assert.equal(sp.dayAvgScore, Math.round(sp.hourlyScores.reduce((a, b) => a + b, 0) / 24));
        assert.equal(sp.peakScore, Math.max(...sp.hourlyScores));
      }
    });

    await test('v1.2 9 鱼种差异化：综合分/逐小时曲线/黄金时段/评级图标明显不同', async () => {
      const data = makeSyntheticData(() => {});
      const f = buildFishing(data);
      assert.equal(f.speciesForecast.length, 9);
      assert.deepEqual(f.speciesForecast.map((s) => s.id), SPECIES_IDS);
      const scores = f.speciesForecast.map((s) => s.score);
      assert.ok(new Set(scores).size >= 4, `综合分差异不足: ${scores.join(',')}`);
      assert.ok(Math.max(...scores) - Math.min(...scores) >= 6, `综合分跨度不足: ${scores.join(',')}`);
      const sigs = new Set(f.speciesForecast.map((s) => s.hourlyScores.join(',')));
      assert.ok(sigs.size >= 7, `逐小时曲线应明显不同，仅 ${sigs.size} 种不同`);
      const cr = speciesOf(f, 'crucian-carp');
      const sea = speciesOf(f, 'black-bream');
      const hair = speciesOf(f, 'hairtail');
      let diffHours = 0;
      for (let h = 0; h < 24; h += 1) {
        if (cr.hourlyScores[h] !== sea.hourlyScores[h]) diffHours += 1;
      }
      assert.ok(diffHours >= 12, `鲫鱼与黑鲷逐小时差异小时数不足: ${diffHours}`);
      const afternoonAvg = [12, 13, 14, 15].reduce((a, h) => a + cr.hourlyScores[h], 0) / 4;
      const nightAvg = [21, 22, 23, 0, 1, 2, 3].reduce((a, h) => a + cr.hourlyScores[h], 0) / 7;
      assert.ok(afternoonAvg > nightAvg + 3, `鲫鱼午后窗口应优于夜间: 午后 ${afternoonAvg}, 夜间 ${nightAvg}`);
      const hNight = [20, 21, 22, 23].reduce((a, h) => a + hair.hourlyScores[h], 0) / 4;
      const hMorning = [9, 10, 11, 12].reduce((a, h) => a + hair.hourlyScores[h], 0) / 4;
      assert.ok(hNight > hMorning + 3, `带鱼夜钓应优于上午: 夜 ${hNight}, 上午 ${hMorning}`);
      assert.ok(cr.goldenWindows.length >= 1, '鲫鱼应至少有一个黄金时段');
      for (const sp of f.speciesForecast) {
        assert.ok(RATING_LABELS.includes(sp.ratingLabel));
        assert.ok([1, 2, 3].includes(sp.fishIcons));
        for (const gw of sp.goldenWindows) assertGoldenWindowShape(gw, sp.name);
      }
    });

    await test('v1.4 舟山引航站 MENUS 解析：港区映射/最近站点匹配/无参数兼容/异常降级', async () => {
      const sampleHtml = `<!doctype html><html><script>var OTHER=1;\nvar MENUS=${JSON.stringify({
        '2': ['马迹山', 0, 1, 30.129, 122.166],
        '27': ['高亭港区', 1, 1, 30.237833, 122.195983, 1, '1.13', 1, '2026-12-26 18:55'],
        '28': ['定海港区', 1, 1, 30.00616, 122.0551, 1, '1.08', 1, '2026-12-26 18:55'],
        '30': ['沈家门港区', 1, 1, 29.943017, 122.316733, 1, '1.70', 1, '2026-12-26 18:55'],
        '34': ['洋山港区', 1, 1, 30.5998, 122.103767, 1, '0.46', 0, '2026-12-26 18:55'],
        '99': ['无效站', 1, 1, 30.1, 122.2, 1, '', 1, '2026-12-26 18:55'],
      })};var NEXT=1;</script></html>`;
      const ports = parseMenusPorts(sampleHtml);
      assert.ok(Array.isArray(ports));
      assert.equal(ports.length, 4, '应仅保留 4 个有效实测港区（过滤无效条目）');
      const realFetch = globalThis.fetch;
      try {
        globalThis.fetch = async () => new Response(sampleHtml, { status: 200 });
        resetOfficialCache();
        const qu = await fetchZhoushanOfficial();
        assert.equal(qu.available, true);
        assert.equal(qu.name, '舟山引航站实测');
        assert.equal(qu.portName, '高亭港区');
        assert.equal(qu.realtimeWaterLevelCm, 113);
        assert.equal(qu.observedAt, '2026-12-26 18:55');
        assert.equal(qu.note, '已接入高亭港区实时实测水位 1.13m（18:55）');
        const ding = await fetchZhoushanOfficial({ station: getStation('dinghai') });
        assert.equal(ding.portName, '定海港区');
        assert.equal(ding.realtimeWaterLevelCm, 108);
        const shen = await fetchZhoushanOfficial(getStation('shenjiamen'));
        assert.equal(shen.portName, '沈家门港区');
        assert.equal(shen.realtimeWaterLevelCm, 170);
        const yang = await fetchZhoushanOfficial({ stationId: 'yangshan' });
        assert.equal(yang.portName, '洋山港区');
        assert.equal(yang.realtimeWaterLevelCm, 46);
        const zjj = await fetchZhoushanOfficial({ station: getStation('zhujiajian') });
        assert.equal(zjj.available, true);
        assert.ok(['沈家门港区', '定海港区'].includes(zjj.portName), `朱家尖应匹配最近港区，实际 ${zjj.portName}`);
        const forced = await fetchZhoushanOfficial({ station: getStation('daishan'), force: true });
        assert.equal(forced.portName, '高亭港区');

        // 网络异常优雅降级
        globalThis.fetch = async () => {
          throw new Error('network down');
        };
        resetOfficialCache();
        const down = await fetchZhoushanOfficial({ station: getStation('daishan') });
        assert.equal(down.available, false);
        assert.equal(down.realtimeWaterLevelCm, null);
        assert.ok(down.note.includes('暂未连通'));
      } finally {
        globalThis.fetch = realFetch;
        resetOfficialCache();
      }
    });

    await test('v1.4 物理溶氧校准：冬季 5-12°C 溶氧 5.0-8.0 mg/L，晴天午后光合作用高于夜间', async () => {
      for (const t of [5, 8, 10, 12]) {
        for (const wind of [0, 2, 6, 10]) {
          for (const h of [2, 13]) {
            for (const p of [1005, 1013.25, 1025]) {
              const v = estimateDissolvedOxygen(t, p, wind, { hour: h, icon: 'sunny', condition: '晴' });
              assert.ok(v >= 5.0 && v <= 8.0, `T=${t} wind=${wind} h=${h} p=${p} 溶氧越界: ${v}`);
            }
          }
        }
      }
      const night = estimateDissolvedOxygen(12, 1013.25, 2, { hour: 2, icon: 'sunny', condition: '晴' });
      const noon = estimateDissolvedOxygen(12, 1013.25, 2, { hour: 13, icon: 'sunny', condition: '晴' });
      assert.ok(noon > night, `晴天午后光合作用应提升溶氧: 午 ${noon} 夜 ${night}`);
      const summer = estimateDissolvedOxygen(28, 1013.25, 2, { hour: 2, icon: 'overcast', condition: '阴' });
      assert.ok(summer >= 4.8 && summer <= 8.0 && summer < 7, `夏季低氧环境溶氧应合理偏低: ${summer}`);
    });

    await test('v1.4 科学算法：气压 3h 趋势/适口水温曲线/日温差/Solunar 因子生效且输出因子拆解', async () => {
      // (a) 气压 3h 趋势：锋前微降 -1.2 hPa/3h 优于骤降 -3 hPa/3h
      const mkPressure = (slopePerHour) =>
        makeSyntheticData((d) => {
          d.hourlyWeather.forEach((h, i) => {
            h.pressureHpa = 1016 - slopePerHour * i;
          });
          d.weather.pressureHpa = 1016;
          d.weather.pressureChange24h = 0;
        });
      const pMild = speciesOf(buildFishing(mkPressure(0.4)), 'black-bream').factorBreakdown.pressure;
      const pPlunge = speciesOf(buildFishing(mkPressure(1.0)), 'black-bream').factorBreakdown.pressure;
      assert.ok(pMild > pPlunge + 8, `气压缓降应优于骤降: 缓降 ${pMild} 骤降 ${pPlunge}`);

      // (b) 适口水温曲线：10°C 时鲫鱼(8-25)温度分显著高于带鱼(16-27)
      const cold = makeSyntheticData((d) => {
        d.hourlyWeather.forEach((h) => {
          h.waterTempC = 10;
        });
        d.marine.waterTempC = 10;
      });
      const fCold = buildFishing(cold);
      const tempCrucian = speciesOf(fCold, 'crucian-carp').factorBreakdown.temp;
      const tempHairtail = speciesOf(fCold, 'hairtail').factorBreakdown.temp;
      assert.ok(tempCrucian > tempHairtail + 25, `10°C 时鲫鱼适口水温分应远高于带鱼: 鲫鱼 ${tempCrucian} 带鱼 ${tempHairtail}`);

      // (c) 日温差惩罚：温度平稳（跨度 4°C）优于剧烈变温（跨度 14°C）
      const mkSpan = (span) =>
        makeSyntheticData((d) => {
          d.hourlyWeather.forEach((h, i) => {
            h.temp = 10 + (span * Math.abs(i - 12)) / 12;
          });
        });
      const tStable = speciesOf(buildFishing(mkSpan(4)), 'crucian-carp').factorBreakdown.temp;
      const tWide = speciesOf(buildFishing(mkSpan(14)), 'crucian-carp').factorBreakdown.temp;
      assert.ok(tStable > tWide, `小日温差应优于大日温差: 稳 ${tStable} 宽 ${tWide}`);

      // (d) 9 种鱼均输出 6 维因子与算法说明
      const f = buildFishing(makeSyntheticData(() => {}));
      for (const sp of f.speciesForecast) {
        assert.deepEqual(Object.keys(sp.factorBreakdown).sort(), ['oxygen', 'pressure', 'solunar', 'temp', 'tideFlow', 'wind']);
        assert.ok(sp.algorithmNote.length > 0);
        assert.ok(sp.factorBreakdown.solunar >= 0 && sp.factorBreakdown.solunar <= 100);
      }
      assert.equal(speciesOf(f, 'crucian-carp').factorBreakdown.tideFlow, 70, '淡水鱼潮流因子应为中性 70');
      assert.ok(speciesOf(f, 'black-bream').factorBreakdown.tideFlow !== 70, '海钓鱼种潮流因子应随潮汐变化');
    });

    await test('v1.5 multiDay：7 天 169 点逐小时连续平滑、7 天极值完整、耗时 <10ms，混合和风/调和无缝', async () => {
      const station = getStation('daishan');
      const date = '2026-12-26';
      const baseTide = generateHarmonicTide(station, date, { isToday: false, refHour: 12, refMinute: 0 });
      const t0 = performance.now();
      let md;
      for (let i = 0; i < 10; i += 1) {
        md = buildMultiDayTide({
          station,
          dateStr: date,
          today: date,
          tide: baseTide,
          tideFromQWeather: false,
          useQWeather: false,
          qweather: null,
          weather: { sunrise: '06:45', sunset: '17:00' },
        });
      }
      const avgMs = (performance.now() - t0) / 10;
      assert.ok(avgMs < 10, `multiDay 纯调和计算平均耗时 ${avgMs.toFixed(2)}ms 应 <10ms`);
      assert.equal(md.hourly.length, 169);
      assert.equal(md.days.length, 7);
      assert.deepEqual(md.days.map((d) => d.label).slice(0, 3), ['今天', '明天', '后天']);
      assert.ok(md.days.slice(3).every((d) => d.label === d.weekday && d.weekday.startsWith('周')));
      assert.equal(md.days[0].weekday, '周六');
      assert.equal(md.hourly[168].dayIndex, 7);
      assert.equal(md.hourly[168].hour, '00:00');
      assert.equal(md.hourly[168].date, addDays(date, 7));
      for (let i = 0; i < 24; i += 1) assert.equal(md.hourly[i].height, baseTide.hourly[i].height);
      for (let i = 1; i < 169; i += 1) {
        assert.ok(Math.abs(md.hourly[i].height - md.hourly[i - 1].height) < 1.0, `相邻点跳变过大 @${i}`);
      }
      assert.deepEqual([...new Set(md.extremes.map((e) => e.dayIndex))].sort(), [0, 1, 2, 3, 4, 5, 6]);
      for (let i = 1; i < md.extremes.length; i += 1) {
        assert.ok(md.extremes[i].hourFloat >= md.extremes[i - 1].hourFloat);
      }
      assert.ok(md.extremes[md.extremes.length - 1].hourFloat < 168.01);
      // 非“今天”起始日期使用周几或短日期作为 label
      const mdOther = buildMultiDayTide({
        station,
        dateStr: date,
        today: '2026-12-25',
        tide: baseTide,
        tideFromQWeather: false,
        useQWeather: false,
        qweather: null,
        weather: { sunrise: '06:45', sunset: '17:00' },
      });
      assert.ok(mdOther.days.every((d) => typeof d.label === 'string' && d.label.length > 0));
      assert.ok(!mdOther.days.some((d) => d.label === '今天'));

      // 混合数据源：仅当日有和风潮汐，后 2 天用调和补齐，午夜边界需平滑
      // 用北京时间直接构造极值：00:30 高、06:40 低、12:50 高、18:55 低
      const at = (hh, mm) => Date.UTC(2026, 11, 26, hh - 8, mm, 0);
      const rawExtremes = [
        { ms: at(0, 30), type: 'high', height: 3.5 },
        { ms: at(6, 40), type: 'low', height: 0.6 },
        { ms: at(12, 50), type: 'high', height: 3.7 },
        { ms: at(18, 55), type: 'low', height: 0.7 },
      ];
      const qTide = buildTideFromExtremes(station, date, rawExtremes, { isToday: false, refHour: 12, refMinute: 0 });
      assert.ok(qTide, '和风极值构造当日潮汐失败');
      const mdMix = buildMultiDayTide({
        station,
        dateStr: date,
        today: date,
        tide: qTide,
        tideFromQWeather: true,
        useQWeather: true,
        qweather: { tideExtremes: rawExtremes },
        weather: { sunrise: '06:45', sunset: '17:00' },
      });
      assert.equal(mdMix.hourly.length, 169);
      assert.equal(mdMix.days.length, 7);
      for (let i = 0; i < 24; i += 1) assert.equal(mdMix.hourly[i].height, qTide.hourly[i].height);
      for (const b of [24, 48, 72, 96, 120, 144]) {
        const dMid = Math.abs(mdMix.hourly[b].height - mdMix.hourly[b - 1].height);
        const dPrev = Math.abs(mdMix.hourly[b - 1].height - mdMix.hourly[b - 2].height);
        const dNext = Math.abs(mdMix.hourly[b + 1].height - mdMix.hourly[b].height);
        assert.ok(
          dMid <= Math.max(dPrev, dNext) * 1.8 + 0.06,
          `混合数据源午夜 ${b} 不平滑: mid=${dMid.toFixed(2)} prev=${dPrev.toFixed(2)} next=${dNext.toFixed(2)}`
        );
      }
    });

    await test('正常条件下 24 小时评分、黄金时段与四季鱼种/钓法合理', async () => {
      const data = makeSyntheticData(() => {});
      const f = buildFishing(data);
      assert.equal(f.season, '冬季');
      assert.equal(f.safetyAlert, false);
      assert.equal(f.goldenWindows.length >= 1 && f.goldenWindows.length <= 3, true, '应有 1-3 个黄金时段');
      for (const w of f.goldenWindows) {
        assert.ok(w.peakScore >= 55 && w.peakScore <= 100);
        assert.ok(w.reason.length > 0);
      }
      assert.ok(f.targetFish.some((t) => t.name === '黑鲷'));
      assert.ok(f.hourly.every((h) => h.score >= 0 && h.score <= 100));
      assert.ok(f.overallScore >= 0 && f.overallScore <= 100);
      // v1.2 speciesForecast / weekSummary 在合成数据下也能完整生成
      assert.equal(f.speciesForecast.length, 9);
      assert.deepEqual(f.speciesForecast.map((s) => s.id), SPECIES_IDS);
      for (const sp of f.speciesForecast) {
        assert.equal(sp.hourlyScores.length, 24);
        assert.ok(sp.hourlyScores.every((v) => Number.isInteger(v) && v >= 0 && v <= 100));
        assert.ok(sp.score >= 0 && sp.score <= 100);
        assert.ok(Array.isArray(sp.goldenWindows));
        assert.ok(sp.goldenWindows.every((w) => w && typeof w === 'object'));
      }
      assert.equal(f.weekSummary.length, 7);
      for (const day of f.weekSummary) {
        assert.ok(['大潮', '中潮', '小潮'].includes(day.tideType));
        assert.ok(day.score >= 0 && day.score <= 100);
      }
    });

    await test('调和潮汐模型：中文日期/站点潮时差生效且 24 小时逐时数据完整', async () => {
      const dinghai = generateHarmonicTide(getStation('dinghai'), '2026-12-25', { isToday: false });
      const shengsi = generateHarmonicTide(getStation('shengsi'), '2026-12-25', { isToday: false });
      assert.equal(dinghai.hourly.length, 24);
      assert.equal(dinghai.extremes.length, 4, '当日应生成 2 高 2 低共 4 个极值');
      assert.equal(dinghai.extremes.filter((e) => e.type === 'high').length, 2);
      assert.equal(dinghai.extremes.filter((e) => e.type === 'low').length, 2);
      assert.notDeepEqual(dinghai.hourly.map((h) => h.height), shengsi.hourly.map((h) => h.height));
      assert.ok(dinghai.currentHeight >= 0 && dinghai.currentHeight <= 6);
      assert.ok(dinghai.tidalRange > 0 && dinghai.tidalRange < 6);
      assert.ok(isValidDateStr('2026-12-25'));
    });

    await test('实测基准校准：引航站实测水位自动对齐主潮位/极值/7天曲线且保持潮差不变', async () => {
      const st = getStation('daishan');
      const rawTide = generateHarmonicTide(st, '2026-12-29', { refHour: 13, refMinute: 30, isToday: false });
      const beforeHeight = rawTide.currentHeight;
      const beforeRange = rawTide.tidalRange;
      const beforeNext = rawTide.nextEvent.height;
      const nowMs = Date.UTC(2026, 11, 29, 5, 30, 0); // 2026-12-29 13:30 +08:00
      const targetCm = Math.round((beforeHeight + 0.83) * 100);
      const offsetM = calibrateHarmonicTideWithOfficial({
        tide: rawTide,
        station: st,
        official: {
          available: true,
          portName: '高亭港区',
          realtimeWaterLevelCm: targetCm,
          observedAt: '2026-12-29 13:30',
        },
        todayDateStr: '2026-12-29',
        nowMs,
      });
      assert.equal(rawTide.calibration.applied, true);
      assert.ok(Math.abs(offsetM - 0.83) <= 0.02, `offsetM 应接近 0.83，实际 ${offsetM}`);
      assert.ok(Math.abs(rawTide.currentHeight - targetCm / 100) <= 0.02, '校准后主潮位应与实测对齐');
      assert.equal(rawTide.tidalRange, beforeRange, '基准平移不应改变潮差');
      assert.ok(Math.abs(rawTide.nextEvent.height - (beforeNext + offsetM)) <= 0.02);
      const md = buildMultiDayTide({
        station: st,
        dateStr: '2026-12-29',
        today: '2026-12-29',
        tide: rawTide,
        datumOffsetM: offsetM,
      });
      assert.equal(md.hourly[0].height, rawTide.hourly[0].height);
      assert.equal(md.hourly[23].height, rawTide.hourly[23].height);
    });
  } finally {
    await close(server);
  }

  console.log(`\n[selftest] 通过 ${passed} 项，失败 ${failed} 项`);
  if (failed > 0) {
    console.error('[selftest] 存在失败项');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[selftest] 运行异常:', err);
  process.exit(1);
});
