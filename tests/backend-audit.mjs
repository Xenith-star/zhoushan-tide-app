#!/usr/bin/env node
/**
 * 舟山潮汐渔情后端自动化验收脚本 (零外部依赖 · 纯 Node ESM)
 *
 * 覆盖内容：
 *  1. docs/SPEC.md 第 5 节全部 5 个 REST API 契约字段校验
 *  2. 舟山 7 大站点全量可用性 + 24 小时逐小时数组结构 + goldenWindows 校验
 *  3. POST /api/advice/spot 省略 stationId 自动匹配最近舟山站点 + 季节/钓法/鱼种建议
 *  4. 安全红线单元测试（直接导入 backend/src/fishingEngine.js 验证 5 类硬约束 + 安全基准）
 *  5. 非法参数 / 畸形 JSON / 未知路由容错（返回优雅错误码且服务不崩溃）
 *  6. CORS 响应头与预检（含 X-QWeather-Key、X-QWeather-Host 允许）
 *
 * 用法：
 *  node tests/backend-audit.mjs
 *  API_BASE_URL=http://127.0.0.1:3001 node tests/backend-audit.mjs
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(ROOT_DIR, 'backend');
const SERVER_ENTRY = path.join(BACKEND_DIR, 'server.js');
const ENGINE_ENTRY = path.join(BACKEND_DIR, 'src', 'fishingEngine.js');
const CACHE_ENTRY = path.join(BACKEND_DIR, 'src', 'cache.js');
const DATA_SERVICE_ENTRY = path.join(BACKEND_DIR, 'src', 'dataService.js');
const FALLBACK_ENTRY = path.join(BACKEND_DIR, 'src', 'providers', 'fallback.js');
const HTTP_ENTRY = path.join(BACKEND_DIR, 'src', 'http.js');
const OFFICIAL_ENTRY = path.join(BACKEND_DIR, 'src', 'providers', 'zhoushanOfficial.js');
const SERVERLESS_ENTRY = path.join(BACKEND_DIR, 'api', '[...route].js');

const EXPECTED_STATIONS = [
  { id: 'daishan', name: '岱山高亭', lat: 30.244, lng: 122.204 },
  { id: 'dinghai', name: '定海', lat: 30.008, lng: 122.106 },
  { id: 'shenjiamen', name: '沈家门', lat: 29.946, lng: 122.301 },
  { id: 'shengsi', name: '嵊泗泗礁', lat: 30.727, lng: 122.457 },
  { id: 'zhujiajian', name: '朱家尖', lat: 29.882, lng: 122.415 },
  { id: 'dongji', name: '东极庙子湖', lat: 30.193, lng: 122.685 },
  { id: 'yangshan', name: '洋山港', lat: 30.625, lng: 122.065 },
];

const EXPECTED_SPECIES = [
  { id: 'crucian-carp', name: '鲫鱼', category: '台钓', image: '/images/fish/crucian-carp.png' },
  { id: 'carp', name: '鲤鱼', category: '台钓', image: '/images/fish/carp.png' },
  { id: 'culter', name: '翘嘴', category: '路亚', image: '/images/fish/culter.png' },
  { id: 'black-bream', name: '黑鲷', category: '海钓', image: '/images/fish/black-bream.png' },
  { id: 'sea-bass', name: '海鲈鱼', category: '海钓', image: '/images/fish/sea-bass.png' },
  { id: 'rockfish', name: '虎头鱼', category: '海钓', image: '/images/fish/rockfish.png' },
  { id: 'hairtail', name: '带鱼', category: '海钓', image: '/images/fish/hairtail.png' },
  { id: 'red-bream', name: '真鲷', category: '海钓', image: '/images/fish/red-bream.png' },
  { id: 'croaker', name: '黄姑鱼', category: '海钓', image: '/images/fish/croaker.png' },
];

const MARINE_SPECIES_IDS = new Set(['black-bream', 'sea-bass', 'rockfish', 'hairtail', 'red-bream', 'croaker']);
const VALID_RATING_LABELS = new Set(['爆护', '有口', '一般', '偏弱', '谨慎']);
const VALID_FISH_ICONS = new Set([1, 2, 3]);
const VALID_TIDE_CLASSES = new Set(['大潮', '中潮', '小潮']);
const FACTOR_BREAKDOWN_KEYS = ['pressure', 'temp', 'oxygen', 'tideFlow', 'solunar', 'wind'];

const EXPECTED_STATION_IDS = EXPECTED_STATIONS.map((s) => s.id);
const VALID_SOURCE_MODES = new Set(['qweather', 'fallback-live', 'fallback-offline']);
const VALID_LEVELS = new Set(['excellent', 'good', 'fair', 'poor', 'bad', 'danger']);

const results = [];

async function runCase(name, fn) {
  const start = Date.now();
  try {
    await fn();
    const ms = Date.now() - start;
    results.push({ name, ok: true, ms });
    console.log(`  [PASS] ${name} (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - start;
    const message = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, ms, error: message });
    console.error(`  [FAIL] ${name} (${ms}ms)\n         ${message}`);
  }
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function assertHHMM(v, label) {
  assert.match(String(v), /^\d{2}:\d{2}$/, `${label} 应为 HH:MM 格式，实际为 ${JSON.stringify(v)}`);
}

function assertDateYYYYMMDD(v, label) {
  assert.match(String(v), /^\d{4}-\d{2}-\d{2}$/, `${label} 应为 YYYY-MM-DD 格式，实际为 ${JSON.stringify(v)}`);
}

function assertGoldenWindows(windows, label) {
  assert.ok(Array.isArray(windows), `${label} 必须为数组`);
  for (let i = 0; i < windows.length; i += 1) {
    const w = windows[i];
    assert.ok(w && typeof w === 'object', `${label}[${i}] 必须为对象`);
    assertHHMM(w.start, `${label}[${i}].start`);
    assertHHMM(w.end, `${label}[${i}].end`);
    assert.ok(
      isFiniteNumber(w.peakScore) && w.peakScore >= 0 && w.peakScore <= 100,
      `${label}[${i}].peakScore 应为 0-100 数值，实际为 ${JSON.stringify(w.peakScore)}`
    );
    assert.ok(isNonEmptyString(w.reason), `${label}[${i}].reason 不能为空`);
  }
}

function assertFishingHourly(hourly, label) {
  assert.ok(Array.isArray(hourly), `${label} 必须为数组`);
  assert.equal(hourly.length, 24, `${label} 长度必须精确为 24，实际为 ${hourly.length}`);
  for (let i = 0; i < 24; i += 1) {
    const h = hourly[i];
    assert.ok(h && typeof h === 'object', `${label}[${i}] 必须为对象`);
    assertHHMM(h.hour, `${label}[${i}].hour`);
    assert.ok(
      isFiniteNumber(h.score) && h.score >= 0 && h.score <= 100,
      `${label}[${i}].score 应为 0-100，实际为 ${JSON.stringify(h.score)}`
    );
    assert.ok(
      isNonEmptyString(h.level) && VALID_LEVELS.has(h.level),
      `${label}[${i}].level 非法: ${JSON.stringify(h.level)}`
    );
    assert.ok(isNonEmptyString(h.tidePhase), `${label}[${i}].tidePhase 不能为空`);
    assert.ok(isFiniteNumber(h.tideHeight), `${label}[${i}].tideHeight 必须为数字`);
    assert.ok(isFiniteNumber(h.windSpeedMs), `${label}[${i}].windSpeedMs 必须为数字`);
    assert.ok(isFiniteNumber(h.windScale), `${label}[${i}].windScale 必须为数字`);
    assert.ok(isFiniteNumber(h.waveHeightM), `${label}[${i}].waveHeightM 必须为数字`);
    assert.ok(isFiniteNumber(h.pressureHpa), `${label}[${i}].pressureHpa 必须为数字`);
    assert.equal(typeof h.safetyBlocked, 'boolean', `${label}[${i}].safetyBlocked 必须为 boolean`);
    assert.ok(isNonEmptyString(h.reason), `${label}[${i}].reason 不能为空`);
    if (h.safetyBlocked) {
      assert.equal(h.level, 'danger', `${label}[${i}] safetyBlocked=true 时 level 必须为 danger`);
      assert.ok(h.score <= 20, `${label}[${i}] safetyBlocked=true 时 score 必须 <= 20，实际为 ${h.score}`);
    }
  }
}

function assertDashboardContract(data, expectedStationId, expectedDate) {
  assert.ok(data && typeof data === 'object', 'dashboard 响应必须为对象');

  // meta
  assert.ok(data.meta && typeof data.meta === 'object', 'meta 缺失');
  assert.equal(data.meta.stationId, expectedStationId, `meta.stationId 应为 ${expectedStationId}`);
  assert.ok(isNonEmptyString(data.meta.stationName), 'meta.stationName 不能为空');
  assertDateYYYYMMDD(data.meta.date, 'meta.date');
  if (expectedDate) {
    assert.equal(data.meta.date, expectedDate, `meta.date 应为 ${expectedDate}`);
  }
  assert.ok(isNonEmptyString(data.meta.updatedAt) && !Number.isNaN(Date.parse(data.meta.updatedAt)), 'meta.updatedAt 应为合法时间字符串');
  assert.ok(VALID_SOURCE_MODES.has(data.meta.sourceMode), `meta.sourceMode 非法: ${JSON.stringify(data.meta.sourceMode)}`);
  assert.ok(data.meta.sources && typeof data.meta.sources === 'object', 'meta.sources 缺失');
  assert.ok(isNonEmptyString(data.meta.sources.tide), 'meta.sources.tide 不能为空');
  assert.ok(isNonEmptyString(data.meta.sources.weather), 'meta.sources.weather 不能为空');
  assert.ok(data.meta.sources.official && typeof data.meta.sources.official === 'object', 'meta.sources.official 缺失');
  assert.equal(typeof data.meta.sources.official.available, 'boolean', 'meta.sources.official.available 必须为 boolean');
  assert.ok(
    isNonEmptyString(data.meta.sources.official.name) || isNonEmptyString(data.meta.sources.official.source),
    'meta.sources.official.name/source 不能为空'
  );
  assert.ok(typeof data.meta.sources.official.note === 'string', 'meta.sources.official.note 必须为字符串');

  // tide
  assert.ok(data.tide && typeof data.tide === 'object', 'tide 缺失');
  assert.ok(isFiniteNumber(data.tide.currentHeight), 'tide.currentHeight 必须为数字');
  assert.equal(data.tide.unit, 'm', 'tide.unit 必须为 m');
  assert.ok(isNonEmptyString(data.tide.trend), 'tide.trend 不能为空');
  assert.ok(isNonEmptyString(data.tide.trendLabel), 'tide.trendLabel 不能为空');
  assert.ok(isNonEmptyString(data.tide.tideType), 'tide.tideType 不能为空');
  assert.ok(isFiniteNumber(data.tide.tidalRange) && data.tide.tidalRange >= 0, 'tide.tidalRange 必须为非负数');
  assert.ok(data.tide.nextEvent && typeof data.tide.nextEvent === 'object', 'tide.nextEvent 缺失');
  assert.ok(['high', 'low'].includes(data.tide.nextEvent.type), `tide.nextEvent.type 非法: ${data.tide.nextEvent.type}`);
  assert.ok(isNonEmptyString(data.tide.nextEvent.label), 'tide.nextEvent.label 不能为空');
  assertHHMM(data.tide.nextEvent.time, 'tide.nextEvent.time');
  assert.ok(isFiniteNumber(data.tide.nextEvent.height), 'tide.nextEvent.height 必须为数字');
  assert.ok(isFiniteNumber(data.tide.nextEvent.countdownMinutes) && data.tide.nextEvent.countdownMinutes >= 0, 'tide.nextEvent.countdownMinutes 必须为非负数');
  assert.ok(Array.isArray(data.tide.extremes) && data.tide.extremes.length >= 2, 'tide.extremes 至少包含 2 个极值点');
  for (const ex of data.tide.extremes) {
    assert.ok(['high', 'low'].includes(ex.type), `tide.extremes[].type 非法: ${ex.type}`);
    assertHHMM(ex.time, 'tide.extremes[].time');
    assert.ok(isFiniteNumber(ex.height), 'tide.extremes[].height 必须为数字');
  }
  assert.ok(Array.isArray(data.tide.hourly) && data.tide.hourly.length === 24, `tide.hourly 长度必须为 24，实际为 ${data.tide.hourly?.length}`);
  for (const th of data.tide.hourly) {
    assertHHMM(th.hour, 'tide.hourly[].hour');
    assert.ok(isFiniteNumber(th.height), 'tide.hourly[].height 必须为数字');
    assert.ok(isNonEmptyString(th.trend), 'tide.hourly[].trend 不能为空');
  }

  // weather
  const w = data.weather;
  assert.ok(w && typeof w === 'object', 'weather 缺失');
  for (const numField of ['temp', 'feelsLike', 'windSpeedMs', 'windGustMs', 'windScale', 'pressureHpa', 'pressureChange24h', 'humidity', 'precipitationMm', 'visibilityKm']) {
    assert.ok(isFiniteNumber(w[numField]), `weather.${numField} 必须为数字，实际为 ${JSON.stringify(w[numField])}`);
  }
  for (const strField of ['condition', 'icon', 'windDir', 'sunrise', 'sunset', 'moonPhase']) {
    assert.ok(isNonEmptyString(w[strField]), `weather.${strField} 不能为空`);
  }
  assert.ok(Array.isArray(w.warnings), 'weather.warnings 必须为数组');

  // marine
  const m = data.marine;
  assert.ok(m && typeof m === 'object', 'marine 缺失');
  for (const numField of ['waveHeightM', 'wavePeriodS', 'waterTempC']) {
    assert.ok(isFiniteNumber(m[numField]), `marine.${numField} 必须为数字，实际为 ${JSON.stringify(m[numField])}`);
  }

  // fishing
  const f = data.fishing;
  assert.ok(f && typeof f === 'object', 'fishing 缺失');
  assert.ok(isFiniteNumber(f.overallScore) && f.overallScore >= 0 && f.overallScore <= 100, 'fishing.overallScore 应在 0-100');
  assert.ok(isNonEmptyString(f.overallLevel) && VALID_LEVELS.has(f.overallLevel), `fishing.overallLevel 非法: ${f.overallLevel}`);
  assert.ok(isNonEmptyString(f.overallLabel), 'fishing.overallLabel 不能为空');
  assert.equal(typeof f.safetyAlert, 'boolean', 'fishing.safetyAlert 必须为 boolean');
  assert.ok(Array.isArray(f.safetyReasons), 'fishing.safetyReasons 必须为数组');
  assert.ok(isNonEmptyString(f.season), 'fishing.season 不能为空');
  assertGoldenWindows(f.goldenWindows, 'fishing.goldenWindows');
  assert.ok(Array.isArray(f.recommendedMethods) && f.recommendedMethods.length > 0, 'fishing.recommendedMethods 不能为空数组');
  for (const rm of f.recommendedMethods) {
    assert.ok(isNonEmptyString(rm.method) && isNonEmptyString(rm.suitability) && isNonEmptyString(rm.tip), 'fishing.recommendedMethods 元素字段缺失');
  }
  assert.ok(Array.isArray(f.targetFish) && f.targetFish.length > 0, 'fishing.targetFish 不能为空数组');
  for (const tf of f.targetFish) {
    assert.ok(isNonEmptyString(tf.name) && isNonEmptyString(tf.activity) && isNonEmptyString(tf.bait) && isNonEmptyString(tf.depth), 'fishing.targetFish 元素字段缺失');
  }
  assert.ok(Array.isArray(f.summaryTips) && f.summaryTips.length > 0, 'fishing.summaryTips 不能为空数组');
  assertFishingHourly(f.hourly, 'fishing.hourly');

  // disclaimer
  assert.ok(isNonEmptyString(data.disclaimer), 'disclaimer 不能为空');
}

function assertSpeciesForecast(speciesForecast, safetyAlert, label = 'fishing.speciesForecast', { enforceFreshwaterCap = false } = {}) {
  assert.ok(Array.isArray(speciesForecast), `${label} 必须为数组`);
  assert.equal(speciesForecast.length, 9, `${label} 必须包含 9 种鱼，实际为 ${speciesForecast.length}`);
  assert.equal(speciesForecast[0]?.id, 'crucian-carp', `${label}[0].id 必须为 crucian-carp（鲫鱼置顶），实际为 ${speciesForecast[0]?.id}`);
  assert.equal(speciesForecast[0]?.category, '台钓', `${label}[0].category 必须为 台钓，实际为 ${speciesForecast[0]?.category}`);

  const byId = new Map(speciesForecast.map((s) => [s?.id, s]));
  for (const exp of EXPECTED_SPECIES) {
    const item = byId.get(exp.id);
    assert.ok(item, `${label} 缺少鱼种 id=${exp.id} (${exp.name})`);
    assert.equal(item.name, exp.name, `${label}[${exp.id}].name 应为 ${exp.name}，实际为 ${item.name}`);
    assert.equal(item.category, exp.category, `${label}[${exp.id}].category 应为 ${exp.category}，实际为 ${item.category}`);
    assert.equal(item.image, exp.image, `${label}[${exp.id}].image 应为 ${exp.image}，实际为 ${item.image}`);
    assert.match(item.image, /^\/images\/fish\/[a-z0-9-]+\.png$/, `${label}[${exp.id}].image 路径非法: ${item.image}`);
    assert.ok(isFiniteNumber(item.score) && item.score >= 0 && item.score <= 100, `${label}[${exp.id}].score 应在 0-100`);
    assert.ok(isNonEmptyString(item.activity), `${label}[${exp.id}].activity 不能为空`);
    assert.ok(isNonEmptyString(item.bait), `${label}[${exp.id}].bait 不能为空`);
    assert.ok(isNonEmptyString(item.depth), `${label}[${exp.id}].depth 不能为空`);
    assert.ok(isNonEmptyString(item.reason), `${label}[${exp.id}].reason 不能为空`);
    assert.ok(Array.isArray(item.methods) && item.methods.length > 0, `${label}[${exp.id}].methods 必须为非空数组`);
    assertGoldenWindows(item.goldenWindows, `${label}[${exp.id}].goldenWindows`);
    assert.ok(
      isNonEmptyString(item.ratingLabel) && VALID_RATING_LABELS.has(item.ratingLabel),
      `${label}[${exp.id}].ratingLabel 非法: ${JSON.stringify(item.ratingLabel)}`
    );
    assert.ok(
      VALID_FISH_ICONS.has(item.fishIcons),
      `${label}[${exp.id}].fishIcons 应为 1/2/3，实际为 ${JSON.stringify(item.fishIcons)}`
    );
    assert.ok(Array.isArray(item.hourlyScores) && item.hourlyScores.length === 24, `${label}[${exp.id}].hourlyScores 长度必须为 24`);

    // v1.5.1：dayAvgScore / peakScore / currentHourScore
    assert.ok(
      isFiniteNumber(item.dayAvgScore) && item.dayAvgScore >= 0 && item.dayAvgScore <= 100,
      `${label}[${exp.id}].dayAvgScore 应在 0-100，实际为 ${JSON.stringify(item.dayAvgScore)}`
    );
    assert.ok(
      isFiniteNumber(item.peakScore) && item.peakScore >= 0 && item.peakScore <= 100,
      `${label}[${exp.id}].peakScore 应在 0-100，实际为 ${JSON.stringify(item.peakScore)}`
    );
    assert.equal(
      item.peakScore,
      Math.max(...item.hourlyScores),
      `${label}[${exp.id}].peakScore 应等于 hourlyScores 最大值`
    );
    assert.ok(
      item.currentHourScore === null || (Number.isInteger(item.currentHourScore) && item.currentHourScore >= 0 && item.currentHourScore <= 100),
      `${label}[${exp.id}].currentHourScore 应为 null 或 0-100 整数，实际为 ${JSON.stringify(item.currentHourScore)}`
    );

    // v1.4：factorBreakdown (6 个 0-100 因子) 与 algorithmNote
    assert.ok(
      item.factorBreakdown && typeof item.factorBreakdown === 'object',
      `${label}[${exp.id}].factorBreakdown 缺失`
    );
    for (const fk of FACTOR_BREAKDOWN_KEYS) {
      const fv = item.factorBreakdown[fk];
      assert.ok(
        isFiniteNumber(fv) && fv >= 0 && fv <= 100,
        `${label}[${exp.id}].factorBreakdown.${fk} 应为 0-100 数值，实际为 ${JSON.stringify(fv)}`
      );
    }
    assert.ok(
      isNonEmptyString(item.algorithmNote),
      `${label}[${exp.id}].algorithmNote 不能为空`
    );

    const isMarine = MARINE_SPECIES_IDS.has(exp.id);
    const shouldCap = safetyAlert && (isMarine || enforceFreshwaterCap);
    for (let h = 0; h < 24; h += 1) {
      const hs = item.hourlyScores[h];
      assert.ok(Number.isInteger(hs) && hs >= 0 && hs <= 100, `${label}[${exp.id}].hourlyScores[${h}] 应为 0-100 整数，实际为 ${JSON.stringify(hs)}`);
      if (shouldCap) {
        assert.ok(hs <= 20, `${label}[${exp.id}].hourlyScores[${h}] 安全红线时必须 <= 20，实际为 ${hs}`);
      }
    }
    if (shouldCap) {
      assert.ok(item.score <= 20, `${label}[${exp.id}].score 安全红线时必须 <= 20，实际为 ${item.score}`);
    }
  }
}

function assertDashboardV11Extensions(data) {
  // 1) weather.windDirDeg & weather.astronomy
  const w = data.weather;
  assert.ok(
    isFiniteNumber(w.windDirDeg) && w.windDirDeg >= 0 && w.windDirDeg < 360,
    `weather.windDirDeg 应为 0-359 数值，实际为 ${JSON.stringify(w.windDirDeg)}`
  );
  const astro = w.astronomy;
  assert.ok(astro && typeof astro === 'object', 'weather.astronomy 缺失');
  assert.ok(isNonEmptyString(astro.lunarDate), 'weather.astronomy.lunarDate 不能为空');
  assert.ok(isNonEmptyString(astro.lunarDayShort), 'weather.astronomy.lunarDayShort 不能为空');
  assert.ok(isFiniteNumber(astro.moonAgeDays) && astro.moonAgeDays >= 0 && astro.moonAgeDays <= 30, 'weather.astronomy.moonAgeDays 非法');
  assert.ok(
    isFiniteNumber(astro.moonIlluminationPct) && astro.moonIlluminationPct >= 0 && astro.moonIlluminationPct <= 100,
    'weather.astronomy.moonIlluminationPct 应在 0-100'
  );
  assert.ok(isFiniteNumber(astro.moonDistanceKm) && astro.moonDistanceKm > 300000 && astro.moonDistanceKm < 450000, 'weather.astronomy.moonDistanceKm 非法');
  for (const tKey of ['dawn', 'sunrise', 'solarNoon', 'sunset', 'dusk']) {
    assertHHMM(astro[tKey], `weather.astronomy.${tKey}`);
  }
  for (const mKey of ['moonrise', 'moonset']) {
    assert.ok(
      astro[mKey] === null || astro[mKey] === '--:--' || /^\d{2}:\d{2}$/.test(String(astro[mKey])),
      `weather.astronomy.${mKey} 应为 HH:MM / --:-- / null，实际为 ${JSON.stringify(astro[mKey])}`
    );
  }
  assert.ok(isFiniteNumber(astro.daylightMinutes) && astro.daylightMinutes > 0 && astro.daylightMinutes < 1440, 'weather.astronomy.daylightMinutes 非法');
  assert.ok(isFiniteNumber(astro.nightMinutes) && astro.nightMinutes > 0 && astro.nightMinutes < 1440, 'weather.astronomy.nightMinutes 非法');

  // 2) hourlyDetail (length 24)
  assert.ok(Array.isArray(data.hourlyDetail) && data.hourlyDetail.length === 24, `hourlyDetail 长度必须为 24，实际为 ${data.hourlyDetail?.length}`);
  for (let i = 0; i < 24; i += 1) {
    const hd = data.hourlyDetail[i];
    assert.ok(hd && typeof hd === 'object', `hourlyDetail[${i}] 必须为对象`);
    assertHHMM(hd.hour, `hourlyDetail[${i}].hour`);
    for (const nf of ['temp', 'humidity', 'pressureHpa', 'pressureDelta', 'windDirDeg', 'windSpeedMs', 'windSpeedKmh', 'windGustMs', 'windGustKmh', 'windScale', 'precipitationMm', 'waveHeightM', 'wavePeriodS', 'waterTempC', 'tideHeight', 'tideRateMh']) {
      assert.ok(isFiniteNumber(hd[nf]), `hourlyDetail[${i}].${nf} 必须为数字，实际为 ${JSON.stringify(hd[nf])}`);
    }
    for (const sf of ['condition', 'icon', 'windDir', 'waveLabel', 'tideTrend']) {
      assert.ok(isNonEmptyString(hd[sf]), `hourlyDetail[${i}].${sf} 不能为空`);
    }
    if (hd.isExtreme !== null) {
      assert.ok(hd.isExtreme && typeof hd.isExtreme === 'object', `hourlyDetail[${i}].isExtreme 应为 null 或对象`);
      assert.ok(['high', 'low'].includes(hd.isExtreme.type), `hourlyDetail[${i}].isExtreme.type 非法`);
      assertHHMM(hd.isExtreme.time, `hourlyDetail[${i}].isExtreme.time`);
      assert.ok(isFiniteNumber(hd.isExtreme.height), `hourlyDetail[${i}].isExtreme.height 必须为数字`);
    }
  }

  // 3) fishing.speciesForecast (6 species)
  assertSpeciesForecast(data.fishing.speciesForecast, data.fishing.safetyAlert);

  // 4) weekSummary (length 7)
  assert.ok(Array.isArray(data.weekSummary) && data.weekSummary.length === 7, `weekSummary 长度必须为 7，实际为 ${data.weekSummary?.length}`);
  for (let i = 0; i < 7; i += 1) {
    const ws = data.weekSummary[i];
    assert.ok(ws && typeof ws === 'object', `weekSummary[${i}] 必须为对象`);
    assertDateYYYYMMDD(ws.date, `weekSummary[${i}].date`);
    assert.ok(isNonEmptyString(ws.label), `weekSummary[${i}].label 不能为空`);
    assert.ok(isNonEmptyString(ws.weekday) || isFiniteNumber(ws.weekday), `weekSummary[${i}].weekday 非法`);
    assert.ok(isNonEmptyString(ws.shortDate), `weekSummary[${i}].shortDate 不能为空`);
    assert.ok(isNonEmptyString(ws.lunarDay), `weekSummary[${i}].lunarDay 不能为空`);
    assert.ok(isNonEmptyString(ws.icon), `weekSummary[${i}].icon 不能为空`);
    assert.ok(isNonEmptyString(ws.condition), `weekSummary[${i}].condition 不能为空`);
    assert.ok(isNonEmptyString(ws.tideType), `weekSummary[${i}].tideType 不能为空`);
    assert.ok(isFiniteNumber(ws.score) && ws.score >= 0 && ws.score <= 100, `weekSummary[${i}].score 应在 0-100`);
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3001;
      srv.close(() => resolve(port));
    });
  });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function waitForHealth(baseUrl, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetchWithTimeout(`${baseUrl}/api/health`, {}, 1500);
      if (res.ok) return;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`后端服务启动超时 (${baseUrl}/api/health): ${lastErr?.message || lastErr}`);
}

async function startBackendIfNeeded() {
  if (process.env.API_BASE_URL) {
    const baseUrl = process.env.API_BASE_URL.replace(/\/+$/, '');
    await waitForHealth(baseUrl, 5000);
    return { baseUrl, stop: async () => {} };
  }

  assert.ok(fs.existsSync(SERVER_ENTRY), `未找到后端入口文件: ${SERVER_ENTRY}`);

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const logs = [];
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: BACKEND_DIR,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', (chunk) => logs.push(chunk.toString()));
  child.stderr.on('data', (chunk) => logs.push(chunk.toString()));

  const stop = async () => {
    if (!child.killed && child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 2000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  };

  try {
    await waitForHealth(baseUrl, 10000);
    return { baseUrl, stop, logs };
  } catch (err) {
    await stop();
    const tail = logs.join('').trim().slice(-800);
    throw new Error(`${err.message}${tail ? `\n--- 后端启动日志 ---\n${tail}` : ''}`);
  }
}

/**
 * 安全红线单元测试适配器：
 * 兼容 fishingEngine.js 常见的单小时打分或整日评估导出命名，
 * 以便直接对 backend/src/fishingEngine.js 执行 5 项安全红线单测。
 */
function buildMockDayInputs(overrides = {}) {
  const weatherOverride = overrides.weather || {};
  const marineOverride = overrides.marine || {};

  const baseWeather = {
    temp: 20,
    feelsLike: 19,
    condition: '多云',
    icon: 'cloudy',
    windDir: '东南风',
    windSpeedMs: 4.2,
    windGustMs: 6.5,
    windScale: 3,
    pressureHpa: 1016,
    pressureChange24h: 1.5,
    humidity: 65,
    precipitationMm: 0,
    visibilityKm: 15,
    sunrise: '06:00',
    sunset: '18:00',
    moonPhase: '满月',
    warnings: [],
    ...weatherOverride,
  };

  const baseMarine = {
    waveHeightM: 0.6,
    wavePeriodS: 5.0,
    waterTempC: 20.0,
    ...marineOverride,
  };

  const tideHourly = Array.from({ length: 24 }, (_, idx) => {
    const rad = (idx / 12.42) * Math.PI * 2;
    const height = Number((2.2 + 1.4 * Math.sin(rad)).toFixed(2));
    const trend = Math.cos(rad) >= 0 ? 'rising' : 'falling';
    return {
      hour: `${String(idx).padStart(2, '0')}:00`,
      height,
      trend,
    };
  });

  const weatherHourly = Array.from({ length: 24 }, (_, idx) => ({
    hour: `${String(idx).padStart(2, '0')}:00`,
    temp: baseWeather.temp,
    windSpeedMs: baseWeather.windSpeedMs,
    windGustMs: baseWeather.windGustMs,
    windScale: baseWeather.windScale,
    pressureHpa: baseWeather.pressureHpa,
    pressureChange24h: baseWeather.pressureChange24h,
    precipitationMm: baseWeather.precipitationMm,
    visibilityKm: baseWeather.visibilityKm,
    waveHeightM: baseMarine.waveHeightM,
    waterTempC: baseMarine.waterTempC,
    warnings: baseWeather.warnings,
  }));

  const tide = {
    currentHeight: 2.2,
    unit: 'm',
    trend: 'rising',
    trendLabel: '涨潮中',
    tideType: '活汛·大潮',
    tidalRange: 2.8,
    nextEvent: { type: 'high', label: '下次高潮', time: '12:00', height: 3.6, countdownMinutes: 60 },
    extremes: [
      { type: 'low', time: '03:00', height: 0.8 },
      { type: 'high', time: '09:00', height: 3.6 },
      { type: 'low', time: '15:00', height: 0.8 },
      { type: 'high', time: '21:00', height: 3.6 },
    ],
    hourly: tideHourly,
  };

  return {
    date: '2026-05-15',
    dateStr: '2026-05-15',
    station: EXPECTED_STATIONS[0],
    tide: {
      ...tide,
      springFactor: 0.85,
      lunarDay: 15,
    },
    weather: baseWeather,
    marine: baseMarine,
    hourlyWeather: weatherHourly,
    weatherHourly,
    marineHourly: weatherHourly,
    warnings: baseWeather.warnings,
  };
}

function invokeSafetyEvaluation(engineMod, scenarioOverrides) {
  const inputs = buildMockDayInputs(scenarioOverrides);
  const candidateNames = [
    'buildFishing',
    'evaluateFishing',
    'calculateFishing',
    'computeFishing',
    'buildFishingReport',
    'analyzeFishing',
    'generateFishingDashboard',
    'scoreFishingDay',
    'evaluateDay',
  ];

  // 1) 优先尝试显式安全检查或整日评估函数
  for (const fnName of candidateNames) {
    if (typeof engineMod[fnName] === 'function') {
      const fn = engineMod[fnName];
      const out = fn.length >= 2
        ? fn(inputs.tide, inputs.weather, inputs.marine, { date: inputs.date, station: inputs.station, hourlyWeather: inputs.hourlyWeather })
        : fn(inputs);
      if (out && typeof out === 'object' && ('safetyAlert' in out || 'overallScore' in out || 'score' in out)) {
        return out;
      }
    }
  }

  // 2) 尝试单小时评分函数
  const hourCandidates = ['evaluateHour', 'scoreHour', 'calculateHourScore', 'computeHourScore', 'evaluateSafety'];
  for (const fnName of hourCandidates) {
    if (typeof engineMod[fnName] === 'function') {
      const fn = engineMod[fnName];
      const hourInput = {
        hour: '06:00',
        hourIndex: 6,
        tideHeight: 2.5,
        tideTrend: 'rising',
        tidePhase: '涨潮',
        tideType: '活汛·大潮',
        tidalRange: 2.8,
        nearExtremeMinutes: 30,
        windSpeedMs: inputs.weather.windSpeedMs,
        windGustMs: inputs.weather.windGustMs,
        windScale: inputs.weather.windScale,
        waveHeightM: inputs.marine.waveHeightM,
        pressureHpa: inputs.weather.pressureHpa,
        pressureChange24h: inputs.weather.pressureChange24h,
        waterTempC: inputs.marine.waterTempC,
        visibilityKm: inputs.weather.visibilityKm,
        sunrise: inputs.weather.sunrise,
        sunset: inputs.weather.sunset,
        moonPhase: inputs.weather.moonPhase,
        warnings: inputs.weather.warnings,
      };
      const out = fn(hourInput);
      if (out && typeof out === 'object') {
        return {
          safetyAlert: Boolean(out.safetyAlert ?? out.safetyBlocked ?? out.blocked),
          overallLevel: out.level ?? out.overallLevel,
          overallScore: out.score ?? out.overallScore,
          safetyReasons: out.safetyReasons ?? out.reasons ?? [],
          hourly: [out],
        };
      }
    }
  }

  // 3) 若未匹配到预设函数名，检查 default export
  if (typeof engineMod.default === 'function') {
    const out = engineMod.default(inputs);
    if (out && typeof out === 'object') return out;
  }

  const exportedKeys = Object.keys(engineMod);
  throw new Error(`无法自动匹配 fishingEngine.js 评估入口函数，当前导出: [${exportedKeys.join(', ')}]`);
}

function normalizeEngineResult(res) {
  const safetyAlert = Boolean(res.safetyAlert ?? res.safetyBlocked);
  const level = res.overallLevel ?? res.level;
  const score = res.overallScore ?? res.score;
  const safetyReasons = res.safetyReasons ?? res.reasons ?? [];
  const hourly = Array.isArray(res.hourly) ? res.hourly : [];
  const speciesForecast = Array.isArray(res.speciesForecast) ? res.speciesForecast : null;
  return { safetyAlert, level, score, safetyReasons, hourly, speciesForecast };
}

async function runSafetyUnitTests() {
  console.log('\n[1/8] 安全红线、多鱼种分流与 v1.4 科学算法单元测试 (backend/src/fishingEngine.js)');

  if (!fs.existsSync(ENGINE_ENTRY)) {
    await runCase('导入 backend/src/fishingEngine.js', async () => {
      throw new Error(`文件不存在: ${ENGINE_ENTRY}`);
    });
    return;
  }

  const engineMod = await import(pathToFileURL(ENGINE_ENTRY).href);

  await runCase('安全基准场景：风浪平稳且无预警时不触发安全红线，且多鱼种存在差异化评分', async () => {
    const raw = invokeSafetyEvaluation(engineMod, {});
    const res = normalizeEngineResult(raw);
    assert.equal(res.safetyAlert, false, `正常海况不应触发 safetyAlert，reasons=${JSON.stringify(res.safetyReasons)}`);
    assert.notEqual(res.level, 'danger', '正常海况 level 不应为 danger');
    assert.ok(isFiniteNumber(res.score) && res.score > 20, `正常海况分数应 > 20，实际为 ${res.score}`);
    assertSpeciesForecast(res.speciesForecast, false, 'baseline.speciesForecast');
    const crucian = res.speciesForecast.find((s) => s.id === 'crucian-carp');
    const blackBream = res.speciesForecast.find((s) => s.id === 'black-bream');
    const hairtail = res.speciesForecast.find((s) => s.id === 'hairtail');
    assert.notEqual(JSON.stringify(crucian.hourlyScores), JSON.stringify(blackBream.hourlyScores), '基准场景下鲫鱼与黑鲷 hourlyScores 不应完全相同');
    assert.notEqual(JSON.stringify(crucian.hourlyScores), JSON.stringify(hairtail.hourlyScores), '基准场景下鲫鱼与带鱼 hourlyScores 不应完全相同');
    assert.notEqual(JSON.stringify(blackBream.hourlyScores), JSON.stringify(hairtail.hourlyScores), '基准场景下黑鲷与带鱼 hourlyScores 不应完全相同');
  });

  const redlineCases = [
    {
      name: '红线1：阵风 >= 13.9 m/s（14.5 m/s）强制 danger 且 score <= 20',
      overrides: { weather: { windSpeedMs: 8.2, windGustMs: 14.5, windScale: 5 } },
    },
    {
      name: '红线2：平均风速 >= 10.8 m/s（11.2 m/s）强制 danger 且 score <= 20',
      overrides: { weather: { windSpeedMs: 11.2, windGustMs: 12.5, windScale: 6 } },
    },
    {
      name: '红线3：浪高 >= 2.0 m（2.2 m）强制 danger 且 score <= 20',
      overrides: { marine: { waveHeightM: 2.2 } },
    },
    {
      name: '红线4a：存在台风预警强制 danger 且 score <= 20',
      enforceFreshwaterCap: true,
      overrides: {
        weather: {
          warnings: [{ title: '舟山市气象台发布台风黄色预警', type: '台风', typeName: '台风', level: 'Yellow', text: '受台风影响风浪较大' }],
        },
      },
    },
    {
      name: '红线4b：存在雷电预警强制 danger 且 score <= 20',
      enforceFreshwaterCap: true,
      overrides: {
        weather: {
          warnings: [{ title: '舟山市气象台发布雷电黄色预警', type: '雷电', typeName: '雷电', level: 'Yellow', text: '注意防范强雷电' }],
        },
      },
    },
    {
      name: '红线5：能见度 < 1.0 km（0.5 km）强制 danger 且 score <= 20',
      overrides: { weather: { visibilityKm: 0.5 } },
    },
  ];

  for (const tc of redlineCases) {
    await runCase(tc.name, async () => {
      const raw = invokeSafetyEvaluation(engineMod, tc.overrides);
      const res = normalizeEngineResult(raw);
      assert.equal(res.safetyAlert, true, `必须触发 safetyAlert=true，实际为 ${JSON.stringify(res.safetyAlert)}`);
      assert.equal(res.level, 'danger', `必须标记 level='danger'，实际为 ${JSON.stringify(res.level)}`);
      assert.ok(isFiniteNumber(res.score) && res.score <= 20, `必须分数封顶 <= 20，实际为 ${JSON.stringify(res.score)}`);
      assert.ok(Array.isArray(res.safetyReasons) && res.safetyReasons.length > 0, 'safetyReasons 不应为空');
      for (const h of res.hourly) {
        assert.equal(h.safetyBlocked, true, `逐小时 ${h.hour} safetyBlocked 必须为 true`);
        assert.equal(h.level, 'danger', `逐小时 ${h.hour} level 必须为 danger`);
        assert.ok(h.score <= 20, `逐小时 ${h.hour} score 必须 <= 20，实际为 ${h.score}`);
      }
      assertSpeciesForecast(res.speciesForecast, true, 'redline.speciesForecast', {
        enforceFreshwaterCap: Boolean(tc.enforceFreshwaterCap),
      });
    });
  }

  await runCase('v1.2 红线分流：仅海浪 >= 2.0m（无大风/预警）时海钓鱼种封顶 <=20，台钓鲫鱼不被海浪硬锁 20', async () => {
    const raw = invokeSafetyEvaluation(engineMod, {
      weather: { windSpeedMs: 4.0, windGustMs: 6.0, windScale: 3, visibilityKm: 15, warnings: [] },
      marine: { waveHeightM: 2.3 },
    });
    const res = normalizeEngineResult(raw);
    assert.equal(res.safetyAlert, true, '海况总 safetyAlert 必须为 true');
    assert.ok(res.score <= 20, `海况总分应封顶 <= 20，实际为 ${res.score}`);
    assertSpeciesForecast(res.speciesForecast, true, 'wave-only.speciesForecast', { enforceFreshwaterCap: false });

    const crucian = res.speciesForecast.find((s) => s.id === 'crucian-carp');
    assert.ok(crucian, '缺少 crucian-carp');
    assert.ok(crucian.score > 20, `仅海浪 >=2.0m 时台钓鲫鱼 score 不应被硬锁 <=20，实际为 ${crucian.score}`);
    assert.ok(Math.max(...crucian.hourlyScores) > 20, '仅海浪 >=2.0m 时台钓鲫鱼 hourlyScores 不应全被硬锁 <=20');

    for (const sp of res.speciesForecast.filter((s) => MARINE_SPECIES_IDS.has(s.id))) {
      assert.ok(sp.score <= 20, `海钓鱼种 ${sp.name} 在浪高 >=2.0m 时必须 <=20，实际为 ${sp.score}`);
      assert.ok(sp.hourlyScores.every((v) => v <= 20), `海钓鱼种 ${sp.name} 逐小时分必须 <=20`);
    }
  });

  await runCase('v1.5.1 红线分流：淡水极端大风（平均风 >= 17.2m/s 或阵风 >= 24.5m/s）时海钓与台钓鲫鱼均封顶 <=20', async () => {
    const rawByAvg = invokeSafetyEvaluation(engineMod, {
      weather: { windSpeedMs: 17.6, windGustMs: 21.0, windScale: 8, visibilityKm: 12, warnings: [] },
      marine: { waveHeightM: 1.5 },
    });
    const resAvg = normalizeEngineResult(rawByAvg);
    assert.equal(resAvg.safetyAlert, true);
    assertSpeciesForecast(resAvg.speciesForecast, true, 'extreme-avg-wind.speciesForecast', { enforceFreshwaterCap: true });

    const rawByGust = invokeSafetyEvaluation(engineMod, {
      weather: { windSpeedMs: 12.5, windGustMs: 25.0, windScale: 6, visibilityKm: 12, warnings: [] },
      marine: { waveHeightM: 1.5 },
    });
    const resGust = normalizeEngineResult(rawByGust);
    assert.equal(resGust.safetyAlert, true);
    assertSpeciesForecast(resGust.speciesForecast, true, 'extreme-gust-wind.speciesForecast', { enforceFreshwaterCap: true });
  });

  await runCase('v1.5.1 区分度：普通 5-6 级大风（平均风 9.5m/s、阵风 18m/s）下台钓鲫鱼不压死 20 且 24h 区分度 >= 8', async () => {
    const inputs = buildMockDayInputs({
      weather: { temp: 13, feelsLike: 10, windSpeedMs: 9.5, windGustMs: 18.0, windScale: 5, visibilityKm: 12, warnings: [] },
      marine: { waveHeightM: 1.6, waterTempC: 13 },
    });
    for (let h = 0; h < 24; h += 1) {
      const wave = Math.sin(((h - 8) / 24) * 2 * Math.PI);
      inputs.hourlyWeather[h].temp = Number((13 + 3 * wave).toFixed(1));
      inputs.hourlyWeather[h].icon = h >= 10 && h <= 16 ? 'sunny' : 'cloudy';
      inputs.hourlyWeather[h].windSpeedMs = Number((9.5 - 1.2 * wave).toFixed(1));
      inputs.hourlyWeather[h].windGustMs = Number((18.0 - 1.5 * wave).toFixed(1));
    }
    const res = engineMod.buildFishing(inputs);
    const crucian = res.speciesForecast.find((s) => s.id === 'crucian-carp');
    assert.ok(crucian, '缺少 crucian-carp');
    const maxS = Math.max(...crucian.hourlyScores);
    const minS = Math.min(...crucian.hourlyScores);
    assert.ok(maxS > 20, `普通 5-6 级大风下台钓鲫鱼峰值不应被压死 <=20，实际 max=${maxS}`);
    assert.ok(crucian.dayAvgScore > 20, `普通 5-6 级大风下台钓鲫鱼日均不应被压死 <=20，实际 dayAvgScore=${crucian.dayAvgScore}`);
    assert.ok(maxS - minS >= 8, `普通 5-6 级大风下台钓鲫鱼 24h 区分度应 >= 8，实际 max=${maxS}, min=${minS} (差值 ${maxS - minS})`);
  });

  await runCase('v1.5.1 平滑封顶：海钓安全封顶（<=20）下各小时映射至 8..20 并保留区分度（不全部死板等于同一个 20）', async () => {
    const inputs = buildMockDayInputs({
      weather: { windSpeedMs: 5.0, windGustMs: 7.5, windScale: 3, visibilityKm: 12, warnings: [] },
      marine: { waveHeightM: 2.3, waterTempC: 18 },
    });
    const res = engineMod.buildFishing(inputs);
    assert.equal(res.safetyAlert, true);
    for (const id of ['black-bream', 'sea-bass', 'hairtail']) {
      const sp = res.speciesForecast.find((s) => s.id === id);
      assert.ok(sp, `缺少 ${id}`);
      assert.ok(
        sp.hourlyScores.every((v) => v >= 8 && v <= 20),
        `${id} 安全封顶时 hourlyScores 应落在 8..20，实际: ${JSON.stringify(sp.hourlyScores)}`
      );
      const uniqueCount = new Set(sp.hourlyScores).size;
      assert.ok(
        uniqueCount >= 2,
        `${id} 安全封顶时不应 24 小时死板等于同一个数值，实际: ${JSON.stringify(sp.hourlyScores)}`
      );
    }
  });

  await runCase('v1.4 科学算法：气压骤降（-4 hPa/3h）产生合理降分响应', async () => {
    const steadyInputs = buildMockDayInputs({
      weather: { pressureHpa: 1016, pressureChange24h: 0.5 },
    });
    const dropInputs = buildMockDayInputs({
      weather: { pressureHpa: 1012, pressureChange24h: -4.5 },
    });
    // 在 09:00-12:00 构造 -4 hPa/3h 骤降趋势（09:00=1018 → 12:00=1014，12:00-15:00 继续降至 1010）
    for (let h = 0; h < 24; h += 1) {
      steadyInputs.hourlyWeather[h].pressureHpa = 1016;
      if (h <= 8) dropInputs.hourlyWeather[h].pressureHpa = 1018;
      else if (h <= 15) dropInputs.hourlyWeather[h].pressureHpa = Number((1018 - (h - 8) * 1.4).toFixed(1));
      else dropInputs.hourlyWeather[h].pressureHpa = 1008;
    }

    const steadyRes = engineMod.buildFishing(steadyInputs);
    const dropRes = engineMod.buildFishing(dropInputs);
    assert.equal(steadyRes.safetyAlert, false);
    assert.equal(dropRes.safetyAlert, false);

    const steadyCrucian = steadyRes.speciesForecast.find((s) => s.id === 'crucian-carp');
    const dropCrucian = dropRes.speciesForecast.find((s) => s.id === 'crucian-carp');
    assert.ok(steadyCrucian && dropCrucian, '缺少 crucian-carp');
    assert.ok(
      dropCrucian.factorBreakdown.pressure < steadyCrucian.factorBreakdown.pressure,
      `气压骤降(-4hPa/3h) 应降低 pressure 因子分：steady=${steadyCrucian.factorBreakdown.pressure}, drop=${dropCrucian.factorBreakdown.pressure}`
    );
    assert.ok(
      dropCrucian.hourlyScores[12] < steadyCrucian.hourlyScores[12] || dropCrucian.score < steadyCrucian.score,
      `气压骤降(-4hPa/3h) 应降低出钓得分：steady=${steadyCrucian.score}(12h=${steadyCrucian.hourlyScores[12]}), drop=${dropCrucian.score}(12h=${dropCrucian.hourlyScores[12]})`
    );
  });

  await runCase('v1.4 科学算法：昼夜温差过大（>12°C）相比平稳温差（<5°C）产生合理降分响应', async () => {
    const stableInputs = buildMockDayInputs({
      weather: { temp: 16, feelsLike: 16 },
      marine: { waterTempC: 16 },
    });
    const swingInputs = buildMockDayInputs({
      weather: { temp: 16, feelsLike: 16 },
      marine: { waterTempC: 16 },
    });
    // 平稳温差：14°C ~ 18°C（温差 4°C）；剧烈温差：4°C ~ 20°C（温差 16°C），相同均值与 12:00 气温
    for (let h = 0; h < 24; h += 1) {
      const wave = Math.sin(((h - 8) / 24) * 2 * Math.PI);
      stableInputs.hourlyWeather[h].temp = Number((16 + 2 * wave).toFixed(1));
      swingInputs.hourlyWeather[h].temp = Number((12 + 8 * wave).toFixed(1));
    }

    const stableRes = engineMod.buildFishing(stableInputs);
    const swingRes = engineMod.buildFishing(swingInputs);
    const stableCrucian = stableRes.speciesForecast.find((s) => s.id === 'crucian-carp');
    const swingCrucian = swingRes.speciesForecast.find((s) => s.id === 'crucian-carp');
    assert.ok(stableCrucian && swingCrucian, '缺少 crucian-carp');
    assert.ok(
      swingCrucian.factorBreakdown.temp < stableCrucian.factorBreakdown.temp || swingCrucian.score < stableCrucian.score,
      `昼夜温差 >12°C 应产生降分：stable(temp=${stableCrucian.factorBreakdown.temp},score=${stableCrucian.score}) vs swing(temp=${swingCrucian.factorBreakdown.temp},score=${swingCrucian.score})`
    );
  });
}

async function runApiTests(baseUrl) {
  console.log(`\n[2/8] REST API 契约与 7 大站点全量校验 (${baseUrl})`);

  // 5.1 GET /api/health
  await runCase('GET /api/health 返回健康状态与契约字段', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/json/i);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, 'zhoushan-tide-api');
    assert.equal(typeof data.hasServerQWeatherKey, 'boolean');
    assert.ok(isNonEmptyString(data.timestamp) && !Number.isNaN(Date.parse(data.timestamp)), 'timestamp 非法');
  });

  // 5.2 GET /api/stations
  await runCase('GET /api/stations 返回全部 7 大舟山站点', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/stations`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.stations), 'stations 必须为数组');
    assert.equal(data.stations.length, 7, `应包含 7 个站点，实际为 ${data.stations.length}`);
    const returnedIds = new Set(data.stations.map((s) => s.id));
    for (const expectedId of EXPECTED_STATION_IDS) {
      assert.ok(returnedIds.has(expectedId), `缺少站点: ${expectedId}`);
    }
    for (const st of data.stations) {
      assert.ok(isNonEmptyString(st.id) && isNonEmptyString(st.name) && isNonEmptyString(st.area), `站点字段不完整: ${JSON.stringify(st)}`);
      assert.ok(isFiniteNumber(st.lat) && st.lat > 29 && st.lat < 32, `站点纬度异常: ${st.lat}`);
      assert.ok(isFiniteNumber(st.lng) && st.lng > 121 && st.lng < 124, `站点经度异常: ${st.lng}`);
    }
  });

  // 5.3 GET /api/dashboard (7 stations + default date)
  const testDate = '2026-12-25';
  await runCase('GET /api/dashboard 省略 date 参数时默认返回北京时间当日数据', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=dinghai`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assertDashboardContract(data, 'dinghai', null);
  });

  for (const st of EXPECTED_STATIONS) {
    await runCase(`GET /api/dashboard?station=${st.id}&date=${testDate} 契约与 24h 结构校验`, async () => {
      const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=${encodeURIComponent(st.id)}&date=${testDate}`);
      assert.equal(res.status, 200, `站点 ${st.id} 返回状态码 ${res.status}`);
      const data = await res.json();
      assertDashboardContract(data, st.id, testDate);
    });
  }

  // 5.4 GET /api/spots/presets
  await runCase('GET /api/spots/presets 返回 10-12+ 舟山经典预置钓点', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/spots/presets`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.spots), 'spots 必须为数组');
    assert.ok(data.spots.length >= 10, `预置钓点数量应 >= 10，实际为 ${data.spots.length}`);
    for (const spot of data.spots) {
      assert.ok(isNonEmptyString(spot.id), 'spot.id 不能为空');
      assert.ok(isNonEmptyString(spot.name), 'spot.name 不能为空');
      assert.ok(EXPECTED_STATION_IDS.includes(spot.stationId), `spot.stationId 非法: ${spot.stationId}`);
      assert.ok(isFiniteNumber(spot.lat) && isFiniteNumber(spot.lng), 'spot.lat/lng 必须为数字');
      assert.ok(isNonEmptyString(spot.terrain), 'spot.terrain 不能为空');
      assert.ok(Array.isArray(spot.methods) && spot.methods.length > 0, 'spot.methods 不能为空');
      assert.ok(Array.isArray(spot.fishSpecies) && spot.fishSpecies.length > 0, 'spot.fishSpecies 不能为空');
      assert.ok(isNonEmptyString(spot.notes), 'spot.notes 不能为空');
      assert.equal(spot.isPreset, true, 'spot.isPreset 必须为 true');
    }
  });

  // 5.5 POST /api/advice/spot
  await runCase('POST /api/advice/spot 指定 stationId 返回完整钓点建议', async () => {
    const payload = {
      name: '朱家尖南沙礁位',
      lat: 29.88,
      lng: 122.41,
      stationId: 'zhujiajian',
      methods: ['矶钓', '路亚'],
      fishSpecies: ['黑鲷', '海鲈鱼'],
      date: '2026-12-25',
    };
    const res = await fetchWithTimeout(`${baseUrl}/api/advice/spot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.spotName, payload.name);
    assert.equal(data.matchedStation?.id, 'zhujiajian');
    assert.ok(isNonEmptyString(data.matchedStation?.name));
    assert.ok(isFiniteNumber(data.matchedStation?.distanceKm) && data.matchedStation.distanceKm >= 0);
    assert.equal(data.date, payload.date);
    assert.ok(isNonEmptyString(data.season));
    assert.ok(isFiniteNumber(data.score) && data.score >= 0 && data.score <= 100);
    assert.ok(isNonEmptyString(data.level) && VALID_LEVELS.has(data.level));
    assert.equal(typeof data.safetyAlert, 'boolean');
    assert.ok(Array.isArray(data.safetyReasons));
    assertGoldenWindows(data.goldenWindows, 'advice.goldenWindows');
    assert.ok(Array.isArray(data.methodAdvice) && data.methodAdvice.length === 2, 'methodAdvice 应覆盖请求的 2 种钓法');
    for (const ma of data.methodAdvice) {
      assert.ok(isNonEmptyString(ma.method) && isNonEmptyString(ma.verdict) && isNonEmptyString(ma.detail));
    }
    assert.ok(Array.isArray(data.speciesAdvice) && data.speciesAdvice.length === 2, 'speciesAdvice 应覆盖请求的 2 种目标鱼');
    for (const sa of data.speciesAdvice) {
      assert.ok(isNonEmptyString(sa.fish) && isNonEmptyString(sa.seasonMatch) && isNonEmptyString(sa.tip));
    }
    assertFishingHourly(data.hourly, 'advice.hourly');
    assert.ok(Array.isArray(data.tips) && data.tips.length > 0, 'tips 不能为空');
  });

  await runCase('POST /api/advice/spot 省略 stationId 时按经纬度自动匹配最近站点（东极）并结合季节/钓法/鱼种', async () => {
    const payload = {
      name: '东极外礁秘密点',
      lat: 30.195,
      lng: 122.68,
      methods: ['矶钓', '船钓'],
      fishSpecies: ['黑鲷', '石斑鱼'],
      date: '2026-08-15',
    };
    const res = await fetchWithTimeout(`${baseUrl}/api/advice/spot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.matchedStation?.id, 'dongji', `应自动匹配最近站点 dongji，实际为 ${data.matchedStation?.id}`);
    assert.ok(isFiniteNumber(data.matchedStation?.distanceKm) && data.matchedStation.distanceKm < 5, `距东极距离应 < 5km，实际为 ${data.matchedStation?.distanceKm}`);
    assert.match(data.season, /夏/, `8 月应识别为夏季，实际为 ${data.season}`);
    assert.ok(data.methodAdvice.some((m) => m.method === '矶钓'), 'methodAdvice 应包含 矶钓');
    assert.ok(data.speciesAdvice.some((s) => s.fish === '石斑鱼'), 'speciesAdvice 应包含 石斑鱼');
    assertFishingHourly(data.hourly, 'advice(auto-match).hourly');
  });

  console.log('\n[3/8] CORS 响应头校验');

  await runCase('OPTIONS 预检响应允许任意来源与 X-QWeather-Key / X-QWeather-Host', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/advice/spot`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://zhoushan-tide.vercel.app',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type, X-QWeather-Key, X-QWeather-Host',
      },
    });
    assert.ok(res.status === 200 || res.status === 204, `OPTIONS 应返回 200/204，实际为 ${res.status}`);
    const allowOrigin = res.headers.get('access-control-allow-origin') || '';
    const allowHeaders = (res.headers.get('access-control-allow-headers') || '').toLowerCase();
    const allowMethods = (res.headers.get('access-control-allow-methods') || '').toUpperCase();
    assert.ok(allowOrigin === '*' || allowOrigin === 'https://zhoushan-tide.vercel.app', `Access-Control-Allow-Origin 非法: ${allowOrigin}`);
    assert.ok(allowHeaders.includes('x-qweather-key') || allowHeaders.includes('*'), `Access-Control-Allow-Headers 缺少 X-QWeather-Key: ${allowHeaders}`);
    assert.ok(allowHeaders.includes('x-qweather-host') || allowHeaders.includes('*'), `Access-Control-Allow-Headers 缺少 X-QWeather-Host: ${allowHeaders}`);
    assert.ok(allowMethods.includes('POST') && allowMethods.includes('GET'), `Access-Control-Allow-Methods 缺少 GET/POST: ${allowMethods}`);
  });

  await runCase('常规 GET 请求响应携带 CORS 头', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://zhoushan-tide.pages.dev' },
    });
    assert.equal(res.status, 200);
    const allowOrigin = res.headers.get('access-control-allow-origin') || '';
    assert.ok(allowOrigin === '*' || allowOrigin === 'https://zhoushan-tide.pages.dev', `GET 响应缺少 Access-Control-Allow-Origin: ${allowOrigin}`);
  });

  console.log('\n[4/8] 非法参数、畸形 JSON 与服务健壮性校验');

  await runCase('GET /api/dashboard 不存在的 stationId 返回 400/404 优雅 JSON 错误', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=not_a_real_station`);
    assert.ok(res.status === 400 || res.status === 404, `期望 400 或 404，实际为 ${res.status}`);
    const data = await res.json();
    assert.ok(data && typeof data === 'object' && (data.error || data.message), '错误响应应包含 error 或 message 字段');
  });

  await runCase('GET /api/dashboard 非法 date 参数返回 400 优雅错误而不崩溃', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=dinghai&date=2026-99-99`);
    assert.equal(res.status, 400, `非法日期期望 400，实际为 ${res.status}`);
    const data = await res.json();
    assert.ok(data && typeof data === 'object' && (data.error || data.message), '错误响应应包含 error 或 message 字段');
  });

  await runCase('POST /api/advice/spot 畸形 JSON body 返回 400 优雅错误而不崩溃', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/advice/spot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"name": "broken-json", ',
    });
    assert.equal(res.status, 400, `畸形 JSON 期望 400，实际为 ${res.status}`);
    const data = await res.json();
    assert.ok(data && typeof data === 'object' && (data.error || data.message), '错误响应应包含 error 或 message 字段');
  });

  await runCase('POST /api/advice/spot 传入不存在 stationId 返回 400/404 优雅错误', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/advice/spot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '测试点', stationId: 'unknown_station' }),
    });
    assert.ok(res.status === 400 || res.status === 404, `期望 400/404，实际为 ${res.status}`);
  });

  await runCase('GET /api/unknown-route 返回 404 优雅 JSON 错误', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/unknown-route`);
    assert.equal(res.status, 404, `未知路由期望 404，实际为 ${res.status}`);
  });

  await runCase('异常请求后服务依然健康在线 (GET /api/health === 200)', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
  });

  console.log('\n[5/8] v1.1 升级契约校验（岱山置顶、dashboard 扩展字段、GET /api/calendar）');

  await runCase('v1.1：GET /api/stations 第 1 个站点必须是 daishan（岱山高亭）且 7 站点顺序严格符合 SPEC 8.1', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/stations`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.stations[0]?.id, 'daishan', `第 1 个站点必须为 daishan，实际为 ${data.stations[0]?.id}`);
    assert.equal(data.stations[0]?.name, '岱山高亭');
    assert.deepEqual(
      data.stations.map((s) => s.id),
      EXPECTED_STATION_IDS,
      `站点顺序应为 ${EXPECTED_STATION_IDS.join(' -> ')}`
    );
  });

  await runCase('v1.1：GET /api/dashboard 省略 station 时默认返回 daishan（岱山高亭）', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assertDashboardContract(data, 'daishan', null);
    assert.equal(data.meta.stationName, '岱山高亭');
  });

  await runCase('v1.1：GET /api/dashboard 包含完整 v1.1 扩展字段（windDirDeg/astronomy/hourlyDetail/speciesForecast/weekSummary）', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=${testDate}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assertDashboardContract(data, 'daishan', testDate);
    assertDashboardV11Extensions(data);
  });

  await runCase('v1.1：GET /api/calendar?station=daishan&month=2026-12 返回整月 31 天与合法 tideClass', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/calendar?station=daishan&month=2026-12`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.stationId, 'daishan');
    assert.equal(data.stationName, '岱山高亭');
    assert.equal(data.month, '2026-12');
    assert.ok(Array.isArray(data.days), 'days 必须为数组');
    assert.equal(data.days.length, 31, `2026-12 必须返回 31 天，实际为 ${data.days.length}`);
    for (let i = 0; i < 31; i += 1) {
      const d = data.days[i];
      const expectedDate = `2026-12-${String(i + 1).padStart(2, '0')}`;
      assert.equal(d.date, expectedDate, `days[${i}].date 应为 ${expectedDate}，实际为 ${d.date}`);
      assert.equal(d.day, i + 1, `days[${i}].day 应为 ${i + 1}`);
      assert.ok(Number.isInteger(d.weekday) && d.weekday >= 0 && d.weekday <= 6, `days[${i}].weekday 应为 0-6 整数`);
      assert.ok(isNonEmptyString(d.lunarDay), `days[${i}].lunarDay 不能为空`);
      assert.ok(VALID_TIDE_CLASSES.has(d.tideClass), `days[${i}].tideClass 非法: ${JSON.stringify(d.tideClass)}`);
      assert.ok(isFiniteNumber(d.tidalRange) && d.tidalRange >= 0, `days[${i}].tidalRange 必须为非负数`);
      assert.ok(isFiniteNumber(d.maxHigh), `days[${i}].maxHigh 必须为数字`);
      assert.ok(isFiniteNumber(d.minLow), `days[${i}].minLow 必须为数字`);
      assert.ok(d.maxHigh >= d.minLow, `days[${i}].maxHigh 应 >= minLow`);
    }
  });

  await runCase('v1.1：GET /api/calendar 省略参数时默认返回 daishan 北京当月日历', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/calendar`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.stationId, 'daishan');
    assert.match(String(data.month), /^\d{4}-\d{2}$/, `month 应为 YYYY-MM，实际为 ${data.month}`);
    assert.ok(Array.isArray(data.days) && data.days.length >= 28 && data.days.length <= 31);
  });

  await runCase('v1.1：GET /api/calendar 非法 month 参数返回 400 优雅 JSON 错误', async () => {
    for (const badMonth of ['2026-13', '2026-00', 'not-a-month', '2026-1']) {
      const res = await fetchWithTimeout(`${baseUrl}/api/calendar?station=daishan&month=${encodeURIComponent(badMonth)}`);
      assert.equal(res.status, 400, `month=${badMonth} 期望返回 400，实际为 ${res.status}`);
      const data = await res.json();
      assert.ok(data && typeof data === 'object' && (data.error || data.message), `month=${badMonth} 应返回 error/message`);
    }
  });

  await runCase('v1.1：GET /api/calendar 不存在的 station 返回 400/404 优雅 JSON 错误', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/calendar?station=not_exist&month=2026-12`);
    assert.ok(res.status === 400 || res.status === 404, `期望 400/404，实际为 ${res.status}`);
    const data = await res.json();
    assert.ok(data && typeof data === 'object' && (data.error || data.message));
  });

  console.log('\n[6/8] v1.2 升级契约校验（9 鱼种+鲫鱼置顶、溶氧/体感/降水概率、rainNotice、多鱼种差异化）');

  await runCase('v1.2：hourlyDetail（24项）包含 feelsLike/precipProb/dissolvedOxygenMgL/Delta/waterTempDelta/tempComfort 且范围合理', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=${testDate}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.hourlyDetail) && data.hourlyDetail.length === 24);
    for (let i = 0; i < 24; i += 1) {
      const hd = data.hourlyDetail[i];
      assert.ok(
        isFiniteNumber(hd.feelsLike) && hd.feelsLike >= -30 && hd.feelsLike <= 60,
        `hourlyDetail[${i}].feelsLike 范围异常: ${JSON.stringify(hd.feelsLike)}`
      );
      assert.ok(
        isFiniteNumber(hd.precipProb) && hd.precipProb >= 0 && hd.precipProb <= 100,
        `hourlyDetail[${i}].precipProb 应在 0-100，实际为 ${JSON.stringify(hd.precipProb)}`
      );
      assert.ok(
        isFiniteNumber(hd.dissolvedOxygenMgL) && hd.dissolvedOxygenMgL >= 2.0 && hd.dissolvedOxygenMgL <= 14.0,
        `hourlyDetail[${i}].dissolvedOxygenMgL 范围异常: ${JSON.stringify(hd.dissolvedOxygenMgL)}`
      );
      assert.ok(isFiniteNumber(hd.dissolvedOxygenDelta), `hourlyDetail[${i}].dissolvedOxygenDelta 必须为数字`);
      assert.ok(isFiniteNumber(hd.waterTempDelta), `hourlyDetail[${i}].waterTempDelta 必须为数字`);
      assert.ok(isNonEmptyString(hd.tempComfort), `hourlyDetail[${i}].tempComfort 不能为空`);
    }
    assert.equal(data.hourlyDetail[0].dissolvedOxygenDelta, 0, '00:00 dissolvedOxygenDelta 应为 0');
    assert.equal(data.hourlyDetail[0].waterTempDelta, 0, '00:00 waterTempDelta 应为 0');
  });

  await runCase('v1.2：weather.rainNotice 为非空字符串', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=${testDate}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(isNonEmptyString(data.weather?.rainNotice), `weather.rainNotice 必须为非空字符串，实际为 ${JSON.stringify(data.weather?.rainNotice)}`);
  });

  await runCase('v1.2：fishing.speciesForecast 包含 9 种鱼（鲫鱼置顶）且多鱼种 hourlyScores 存在合理差异', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=${testDate}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    const list = data.fishing?.speciesForecast;
    assertSpeciesForecast(list, Boolean(data.fishing?.safetyAlert), 'v1.2.speciesForecast');

    const crucian = list.find((s) => s.id === 'crucian-carp');
    const blackBream = list.find((s) => s.id === 'black-bream');
    const hairtail = list.find((s) => s.id === 'hairtail');
    const sCrucian = JSON.stringify(crucian.hourlyScores);
    const sBlackBream = JSON.stringify(blackBream.hourlyScores);
    const sHairtail = JSON.stringify(hairtail.hourlyScores);

    // 若当天未触发全域极端红线（全部封顶），不同鱼种必须呈现明显差异
    if (!data.fishing?.safetyAlert) {
      assert.notEqual(sCrucian, sBlackBream, '鲫鱼与黑鲷的 24h hourlyScores 不应完全相同');
      assert.notEqual(sCrucian, sHairtail, '鲫鱼与带鱼的 24h hourlyScores 不应完全相同');
      assert.notEqual(sBlackBream, sHairtail, '黑鲷与带鱼的 24h hourlyScores 不应完全相同');
    }
  });

  console.log('\n[7/8] v1.4 升级契约校验（官方 MENUS 水位解析、冬季溶氧校准、factorBreakdown & algorithmNote）');

  await runCase('v1.4：冬季低温（5–12°C）下 hourlyDetail.dissolvedOxygenMgL 落在真实合理区间（4.5–8.5 mg/L）', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=2026-12-26`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.hourlyDetail) && data.hourlyDetail.length === 24);
    for (let i = 0; i < 24; i += 1) {
      const hd = data.hourlyDetail[i];
      if (hd.waterTempC >= 5 && hd.waterTempC <= 12) {
        assert.ok(
          hd.dissolvedOxygenMgL >= 4.5 && hd.dissolvedOxygenMgL <= 8.5,
          `冬季低温(${hd.waterTempC}°C) hourlyDetail[${i}].dissolvedOxygenMgL 应在 4.5–8.5 mg/L，实际为 ${hd.dissolvedOxygenMgL}`
        );
      }
    }

    // 直接用合成冬季水温 (6°C / 9°C / 11.5°C) 校验 buildHourlyDetail 溶氧校准
    const dsMod = await import(pathToFileURL(DATA_SERVICE_ENTRY).href);
    const winterInputs = buildMockDayInputs({
      weather: { temp: 8, feelsLike: 6, pressureHpa: 1022, windSpeedMs: 4.5 },
      marine: { waterTempC: 8.5 },
    });
    const temps = [6.0, 8.5, 11.5];
    for (let h = 0; h < 24; h += 1) {
      winterInputs.hourlyWeather[h].waterTempC = temps[h % temps.length];
      winterInputs.hourlyWeather[h].pressureHpa = 1022;
      winterInputs.hourlyWeather[h].windSpeedMs = 4.5;
    }
    const detail = dsMod.buildHourlyDetail(winterInputs);
    assert.equal(detail.length, 24);
    for (let h = 0; h < 24; h += 1) {
      const doVal = detail[h].dissolvedOxygenMgL;
      assert.ok(
        isFiniteNumber(doVal) && doVal >= 4.5 && doVal <= 8.5,
        `合成冬季水温(${detail[h].waterTempC}°C) dissolvedOxygenMgL 应在 4.5–8.5 mg/L，实际为 ${doVal}`
      );
    }
  });

  await runCase('v1.4：fishing.speciesForecast 9 种鱼均含 factorBreakdown(6 维 0–100) 与非空 algorithmNote', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=2026-12-26`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assertSpeciesForecast(data.fishing?.speciesForecast, Boolean(data.fishing?.safetyAlert), 'v1.4.speciesForecast');
  });

  await runCase('v1.5：tide.multiDay 连续 7 天 / 169 点逐小时潮位（6 个午夜平滑无跳变）且 7 天极值 hourFloat 合法', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=2026-12-26`);
    assert.equal(res.status, 200);
    const data = await res.json();
    const md = data.tide?.multiDay;
    assert.ok(md && typeof md === 'object', 'tide.multiDay 缺失');

    // days (length 7，含跨年 2026-12-26 → 2027-01-01)
    assert.ok(Array.isArray(md.days) && md.days.length === 7, `tide.multiDay.days 长度必须为 7，实际为 ${md.days?.length}`);
    const expectedDates = [
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ];
    for (let i = 0; i < 7; i += 1) {
      const d = md.days[i];
      assert.equal(d.dayIndex, i, `multiDay.days[${i}].dayIndex 应为 ${i}`);
      assert.equal(d.date, expectedDates[i], `multiDay.days[${i}].date 应为 ${expectedDates[i]}，实际为 ${d.date}`);
      assert.ok(isNonEmptyString(d.label), `multiDay.days[${i}].label 不能为空`);
      assert.ok(isNonEmptyString(d.shortDate), `multiDay.days[${i}].shortDate 不能为空`);
      assert.ok(
        (Number.isInteger(d.weekday) && d.weekday >= 0 && d.weekday <= 6) || isNonEmptyString(d.weekday),
        `multiDay.days[${i}].weekday 非法: ${JSON.stringify(d.weekday)}`
      );
      assertHHMM(d.sunrise, `multiDay.days[${i}].sunrise`);
      assertHHMM(d.sunset, `multiDay.days[${i}].sunset`);
      assert.ok(isNonEmptyString(d.tideType), `multiDay.days[${i}].tideType 不能为空`);
    }

    // hourly (length 169, index 0..168) + 跨 6 个午夜平滑无跳变
    assert.ok(Array.isArray(md.hourly) && md.hourly.length === 169, `tide.multiDay.hourly 长度必须为 169，实际为 ${md.hourly?.length}`);
    for (let i = 0; i < 169; i += 1) {
      const pt = md.hourly[i];
      assert.equal(pt.index, i, `multiDay.hourly[${i}].index 应为 ${i}`);
      const expectedDayIdx = Math.floor(i / 24);
      assert.ok(
        pt.dayIndex === expectedDayIdx || (i === 168 && (pt.dayIndex === 6 || pt.dayIndex === 7)),
        `multiDay.hourly[${i}].dayIndex 非法: ${pt.dayIndex}`
      );
      assertDateYYYYMMDD(pt.date, `multiDay.hourly[${i}].date`);
      assertHHMM(pt.hour, `multiDay.hourly[${i}].hour`);
      assert.ok(isFiniteNumber(pt.height) && pt.height >= 0 && pt.height <= 10, `multiDay.hourly[${i}].height 异常: ${pt.height}`);
      assert.ok(isNonEmptyString(pt.trend), `multiDay.hourly[${i}].trend 不能为空`);
      if (i < 24) {
        assert.ok(
          Math.abs(pt.height - data.tide.hourly[i].height) <= 0.02,
          `multiDay.hourly[${i}] 应与 tide.hourly[${i}] 保持一致: ${pt.height} vs ${data.tide.hourly[i].height}`
        );
      }
      if (i > 0) {
        const diff = Math.abs(pt.height - md.hourly[i - 1].height);
        assert.ok(diff <= 1.25, `multiDay.hourly[${i - 1}→${i}] 相邻小时潮位跳变过大: ${diff.toFixed(2)}m`);
      }
    }
    // 专门核验全部 6 个跨午夜边界（24/48/72/96/120/144）的二阶差分平滑性（无拼接跳变）
    for (const boundary of [24, 48, 72, 96, 120, 144]) {
      const slopeBefore = md.hourly[boundary - 1].height - md.hourly[boundary - 2].height;
      const slopeAcross = md.hourly[boundary].height - md.hourly[boundary - 1].height;
      const slopeAfter = md.hourly[boundary + 1].height - md.hourly[boundary].height;
      const accel1 = Math.abs(slopeAcross - slopeBefore);
      const accel2 = Math.abs(slopeAfter - slopeAcross);
      assert.ok(
        accel1 <= 0.65 && accel2 <= 0.65,
        `跨午夜 index=${boundary} 存在曲线跳变 (slopes=${slopeBefore.toFixed(2)}, ${slopeAcross.toFixed(2)}, ${slopeAfter.toFixed(2)})`
      );
    }

    // extremes 覆盖全部 7 天且 hourFloat 严格合法递增
    assert.ok(Array.isArray(md.extremes) && md.extremes.length >= 22, `multiDay.extremes 7 天应至少 22 个极值，实际为 ${md.extremes?.length}`);
    const coveredDays = new Set();
    let prevFloat = -1;
    for (let i = 0; i < md.extremes.length; i += 1) {
      const ex = md.extremes[i];
      assert.ok(Number.isInteger(ex.dayIndex) && ex.dayIndex >= 0 && ex.dayIndex <= 6, `multiDay.extremes[${i}].dayIndex 非法: ${ex.dayIndex}`);
      coveredDays.add(ex.dayIndex);
      assert.equal(ex.date, expectedDates[ex.dayIndex], `multiDay.extremes[${i}].date 与 dayIndex 不一致`);
      assert.ok(['high', 'low'].includes(ex.type), `multiDay.extremes[${i}].type 非法: ${ex.type}`);
      assertHHMM(ex.time, `multiDay.extremes[${i}].time`);
      assert.ok(isFiniteNumber(ex.height), `multiDay.extremes[${i}].height 必须为数字`);
      const [hh, mm] = ex.time.split(':').map(Number);
      const expectedFloat = ex.dayIndex * 24 + hh + mm / 60;
      assert.ok(
        isFiniteNumber(ex.hourFloat) && ex.hourFloat >= 0 && ex.hourFloat <= 168 && Math.abs(ex.hourFloat - expectedFloat) <= 0.02,
        `multiDay.extremes[${i}].hourFloat 非法: actual=${ex.hourFloat}, expected=${expectedFloat.toFixed(3)}`
      );
      assert.ok(ex.hourFloat > prevFloat, `multiDay.extremes[${i}].hourFloat 必须严格递增: ${ex.hourFloat} <= ${prevFloat}`);
      prevFloat = ex.hourFloat;
    }
    assert.deepEqual([...coveredDays].sort(), [0, 1, 2, 3, 4, 5, 6], 'multiDay.extremes 必须覆盖全部 7 天 (dayIndex 0..6)');
  });

  await runCase('v1.5：hourlyDetail7d 连续 7 天 168 项契约完整且前 24 项与 hourlyDetail 核心数值一致', async () => {
    const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=2026-12-26`);
    assert.equal(res.status, 200);
    const data = await res.json();
    const hd7 = data.hourlyDetail7d;
    const hd1 = data.hourlyDetail;
    assert.ok(Array.isArray(hd7) && hd7.length === 168, `hourlyDetail7d 长度必须为 168，实际为 ${hd7?.length}`);
    assert.ok(Array.isArray(hd1) && hd1.length === 24, 'hourlyDetail 长度必须保持 24');

    const expectedDates = [
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ];
    for (let i = 0; i < 168; i += 1) {
      const pt = hd7[i];
      const dayIdx = Math.floor(i / 24);
      assert.equal(pt.index, i, `hourlyDetail7d[${i}].index 应为 ${i}`);
      assert.equal(pt.dayIndex, dayIdx, `hourlyDetail7d[${i}].dayIndex 应为 ${dayIdx}`);
      assert.equal(pt.date, expectedDates[dayIdx], `hourlyDetail7d[${i}].date 应为 ${expectedDates[dayIdx]}`);
      assert.equal(pt.hour, `${String(i % 24).padStart(2, '0')}:00`, `hourlyDetail7d[${i}].hour 不匹配`);
      assert.ok(isNonEmptyString(pt.dayLabel), `hourlyDetail7d[${i}].dayLabel 不能为空`);
      assert.ok(isNonEmptyString(pt.shortDate), `hourlyDetail7d[${i}].shortDate 不能为空`);
      assert.ok(
        (Number.isInteger(pt.weekday) && pt.weekday >= 0 && pt.weekday <= 6) || isNonEmptyString(pt.weekday),
        `hourlyDetail7d[${i}].weekday 非法: ${JSON.stringify(pt.weekday)}`
      );
      for (const nf of [
        'temp',
        'feelsLike',
        'humidity',
        'pressureHpa',
        'pressureDelta',
        'windDirDeg',
        'windSpeedMs',
        'windSpeedKmh',
        'windGustMs',
        'windGustKmh',
        'windScale',
        'precipitationMm',
        'precipProb',
        'waveHeightM',
        'wavePeriodS',
        'waterTempC',
        'dissolvedOxygenMgL',
        'dissolvedOxygenDelta',
        'waterTempDelta',
        'tideHeight',
        'tideRateMh',
      ]) {
        assert.ok(isFiniteNumber(pt[nf]), `hourlyDetail7d[${i}].${nf} 必须为数字，实际为 ${JSON.stringify(pt[nf])}`);
      }
      for (const sf of ['condition', 'icon', 'windDir', 'waveLabel', 'tempComfort', 'tideTrend']) {
        assert.ok(isNonEmptyString(pt[sf]), `hourlyDetail7d[${i}].${sf} 不能为空`);
      }
      assert.ok(pt.precipProb >= 0 && pt.precipProb <= 100, `hourlyDetail7d[${i}].precipProb 越界`);
      assert.ok(pt.dissolvedOxygenMgL >= 2.0 && pt.dissolvedOxygenMgL <= 14.0, `hourlyDetail7d[${i}].dissolvedOxygenMgL 越界`);
      if (pt.isExtreme !== null) {
        assert.ok(pt.isExtreme && typeof pt.isExtreme === 'object', `hourlyDetail7d[${i}].isExtreme 应为 null 或对象`);
        assert.ok(['high', 'low'].includes(pt.isExtreme.type));
        assertHHMM(pt.isExtreme.time, `hourlyDetail7d[${i}].isExtreme.time`);
        assert.ok(isFiniteNumber(pt.isExtreme.height));
      }
    }

    // 前 24 项与 hourlyDetail 核心数值严格一致
    for (let h = 0; h < 24; h += 1) {
      const a = hd7[h];
      const b = hd1[h];
      for (const key of [
        'hour',
        'temp',
        'feelsLike',
        'humidity',
        'condition',
        'icon',
        'pressureHpa',
        'windDir',
        'windDirDeg',
        'windSpeedMs',
        'windGustMs',
        'windScale',
        'precipitationMm',
        'precipProb',
        'waveHeightM',
        'waterTempC',
        'dissolvedOxygenMgL',
        'tempComfort',
        'tideHeight',
      ]) {
        assert.equal(a[key], b[key], `hourlyDetail7d[${h}].${key} 与 hourlyDetail[${h}].${key} 不一致: ${a[key]} vs ${b[key]}`);
      }
    }
  });

  await runCase('v1.5：7 大站点均返回合法 7 天 tide.multiDay（days=7, hourly=169）与 hourlyDetail7d（168 项）且不破坏原 24h 字段', async () => {
    for (const st of EXPECTED_STATIONS) {
      const res = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=${encodeURIComponent(st.id)}&date=2026-12-26`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.tide?.hourly?.length, 24, `${st.id} 原 tide.hourly 必须保持 24 点`);
      assert.equal(data.hourlyDetail?.length, 24, `${st.id} 原 hourlyDetail 必须保持 24 点`);
      assert.equal(data.hourlyDetail7d?.length, 168, `${st.id} hourlyDetail7d 必须为 168 项`);
      assert.equal(data.tide?.multiDay?.days?.length, 7, `${st.id} multiDay.days 必须为 7`);
      assert.equal(data.tide?.multiDay?.hourly?.length, 169, `${st.id} multiDay.hourly 必须为 169`);
      assert.ok(Array.isArray(data.tide?.multiDay?.extremes) && data.tide.multiDay.extremes.length >= 22, `${st.id} multiDay.extremes 数量不足`);
    }
  });

  await runCase('v1.5：Open-Meteo 请求配置 forecast_days >= 9 以支撑连续 7 天预报', async () => {
    const src = fs.readFileSync(FALLBACK_ENTRY, 'utf8');
    const matches = [...src.matchAll(/forecast_days['"]?\s*,\s*['"]?(\d+)['"]?/g)].map((m) => Number(m[1]));
    assert.ok(matches.length >= 2, 'fallback.js 应同时配置 Weather 与 Marine 的 forecast_days');
    for (const n of matches) {
      assert.ok(n >= 9, `Open-Meteo forecast_days 应 >= 9，实际为 ${n}`);
    }
  });

  await runCase('v1.5.1：当日 dashboard 各鱼种 score === currentHourScore === hourlyScores[nowHour]，非当日 currentHourScore 为 null', async () => {
    const resToday = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan`);
    assert.equal(resToday.status, 200);
    const todayData = await resToday.json();
    const nowHour = Number(String(todayData.meta?.updatedAt || '').slice(11, 13));
    assert.ok(Number.isInteger(nowHour) && nowHour >= 0 && nowHour <= 23, `无法从 updatedAt 解析当前小时: ${todayData.meta?.updatedAt}`);

    for (const sp of todayData.fishing.speciesForecast) {
      assert.equal(
        sp.currentHourScore,
        sp.hourlyScores[nowHour],
        `当日 ${sp.name} currentHourScore (${sp.currentHourScore}) 应等于 hourlyScores[${nowHour}] (${sp.hourlyScores[nowHour]})`
      );
      assert.equal(
        sp.score,
        sp.currentHourScore,
        `当日 ${sp.name} score (${sp.score}) 应与 currentHourScore (${sp.currentHourScore}) 严格一致`
      );
      assert.ok(isFiniteNumber(sp.dayAvgScore) && sp.dayAvgScore >= 0 && sp.dayAvgScore <= 100, `${sp.name} dayAvgScore 异常`);
      assert.equal(sp.peakScore, Math.max(...sp.hourlyScores), `${sp.name} peakScore 应等于 24h 峰值`);
    }

    const resOther = await fetchWithTimeout(`${baseUrl}/api/dashboard?station=daishan&date=2026-12-25`);
    assert.equal(resOther.status, 200);
    const otherData = await resOther.json();
    for (const sp of otherData.fishing.speciesForecast) {
      assert.equal(sp.currentHourScore, null, `非当日 ${sp.name} currentHourScore 应为 null，实际为 ${sp.currentHourScore}`);
      assert.ok(isFiniteNumber(sp.dayAvgScore) && sp.dayAvgScore >= 0 && sp.dayAvgScore <= 100);
      assert.equal(sp.peakScore, Math.max(...sp.hourlyScores));
    }
  });
}

async function runArchitectureAuditTests() {
  console.log('\n[8/8] 超时保护、官方 MENUS 解析、缓存隔离与 Serverless 兼容性审查');

  await runCase('v1.4：zhoushanOfficial.js 准确解析 MENUS 实时水位且对畸形 HTML 永不抛错', async () => {
    const officialMod = await import(pathToFileURL(OFFICIAL_ENTRY).href);
    const mockHtml = '<html><script>var MENUS={"27":["高亭港区",1,1,30.2378,122.196,1,"1.13",1,"2026-12-26 18:55"]};</script></html>';
    const daishan = EXPECTED_STATIONS[0];

    let parsed = null;
    if (typeof officialMod.parseOfficialForStation === 'function') {
      parsed = officialMod.parseOfficialForStation(mockHtml, daishan);
    } else if (typeof officialMod.resolveOfficialFromHtml === 'function') {
      parsed = officialMod.resolveOfficialFromHtml(mockHtml, daishan);
    } else if (typeof officialMod.parseOfficialHtml === 'function') {
      parsed = officialMod.parseOfficialHtml(mockHtml, daishan);
    } else if (typeof officialMod.parseMenus === 'function' && typeof officialMod.matchStationPort === 'function') {
      parsed = officialMod.matchStationPort(officialMod.parseMenus(mockHtml), daishan);
    } else if (typeof officialMod.parseMenus === 'function') {
      const menus = officialMod.parseMenus(mockHtml, daishan);
      if (menus && typeof menus === 'object' && 'available' in menus) {
        parsed = menus;
      } else if (menus && menus['27']) {
        const entry = menus['27'];
        parsed = {
          available: true,
          portName: entry.portName ?? entry.name,
          realtimeWaterLevelCm: entry.realtimeWaterLevelCm ?? entry.cm,
          observedAt: entry.observedAt ?? entry.time,
        };
      }
    } else {
      throw new Error(`未在 zhoushanOfficial.js 找到 MENUS 解析导出函数，当前导出: [${Object.keys(officialMod).join(', ')}]`);
    }

    assert.ok(parsed && typeof parsed === 'object', 'MENUS 解析结果必须为对象');
    assert.equal(parsed.available, true, `期望 available=true，实际为 ${JSON.stringify(parsed)}`);
    assert.equal(parsed.portName, '高亭港区', `期望 portName="高亭港区"，实际为 ${JSON.stringify(parsed.portName)}`);
    assert.equal(parsed.realtimeWaterLevelCm, 113, `期望 realtimeWaterLevelCm=113，实际为 ${JSON.stringify(parsed.realtimeWaterLevelCm)}`);
    assert.equal(parsed.observedAt, '2026-12-26 18:55', `期望 observedAt="2026-12-26 18:55"，实际为 ${JSON.stringify(parsed.observedAt)}`);

    // 畸形/空 HTML 永不抛错
    const parseFn =
      officialMod.parseOfficialForStation ||
      officialMod.resolveOfficialFromHtml ||
      officialMod.parseOfficialHtml ||
      officialMod.parseMenus;
    for (const badHtml of ['', null, undefined, '<html>var MENUS={broken json;;</html>', '<html>no menus</html>']) {
      let out;
      assert.doesNotThrow(() => {
        out = parseFn(badHtml, daishan);
      }, `畸形 HTML 不应抛错: ${JSON.stringify(badHtml)}`);
      if (out && typeof out === 'object' && 'available' in out) {
        assert.equal(out.available, false, '畸形 HTML 时 available 应为 false');
      }
    }
  });

  await runCase('超时保护：fetchTextWithTimeout 在响应体卡死时能于硬超时内中止', async () => {
    const { fetchTextWithTimeout } = await import(pathToFileURL(HTTP_ENTRY).href);
    const stallServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.write('<html><body>partial...');
      // 故意不调用 res.end() 模拟上游响应体挂起
    });
    await new Promise((resolve) => stallServer.listen(0, '127.0.0.1', resolve));
    const { port } = stallServer.address();
    const start = Date.now();
    try {
      await assert.rejects(
        () => fetchTextWithTimeout(`http://127.0.0.1:${port}/stall`, { timeoutMs: 250 }),
        /timeout/i
      );
      const elapsed = Date.now() - start;
      assert.ok(elapsed < 1500, `响应体挂起中止耗时过长: ${elapsed}ms`);
    } finally {
      stallServer.closeAllConnections?.();
      await new Promise((resolve) => stallServer.close(() => resolve()));
    }
  });

  await runCase('官方源超时保护：zhoushanOfficial.js 配置 4 秒硬超时且永不抛错', async () => {
    const src = fs.readFileSync(OFFICIAL_ENTRY, 'utf8');
    const m = /OFFICIAL_TIMEOUT_MS\s*=\s*(\d+)/.exec(src);
    assert.ok(m && Number(m[1]) <= 4000, 'zhoushanOfficial.js 应配置 <= 4000ms 硬超时');
  });

  await runCase('缓存隔离：不同 API Key / Host 生成独立缓存键且有容量上限', async () => {
    const { MemoryCache, hashCredentials, dashboardCacheKey } = await import(pathToFileURL(CACHE_ENTRY).href);
    const hAnon = hashCredentials('', 'devapi.qweather.com');
    const hKeyA = hashCredentials('key-alpha', 'devapi.qweather.com');
    const hKeyB = hashCredentials('key-beta', 'devapi.qweather.com');
    const hKeyAHost2 = hashCredentials('key-alpha', 'custom.qweatherapi.com');
    assert.equal(hAnon, 'anon');
    assert.notEqual(hKeyA, hAnon);
    assert.notEqual(hKeyA, hKeyB);
    assert.notEqual(hKeyA, hKeyAHost2);
    assert.notEqual(
      dashboardCacheKey('dinghai', '2026-12-25', hKeyA),
      dashboardCacheKey('dinghai', '2026-12-25', hKeyB)
    );

    const bounded = new MemoryCache(60000, 3);
    bounded.set('k1', 1);
    bounded.set('k2', 2);
    bounded.set('k3', 3);
    bounded.set('k4', 4);
    assert.equal(bounded.size(), 3, 'MemoryCache 应执行 maxEntries 淘汰上限');
    assert.equal(bounded.get('k1'), null);
    assert.equal(bounded.get('k4'), 4);
  });

  await runCase('Serverless 兼容：backend/api/[...route].js 支持 GET / OPTIONS / POST 与畸形 JSON 容错', async () => {
    const { default: handler } = await import(pathToFileURL(SERVERLESS_ENTRY).href);

    const invokeMock = async (reqObj) => {
      const headers = {};
      let statusCode = 200;
      let rawBody = '';
      const res = {
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        set statusCode(code) {
          statusCode = code;
        },
        get statusCode() {
          return statusCode;
        },
        end(chunk) {
          if (chunk != null) rawBody += String(chunk);
        },
      };
      await handler(reqObj, res);
      return { statusCode, headers, rawBody, json: rawBody ? JSON.parse(rawBody) : null };
    };

    const rHealth = await invokeMock({ method: 'GET', url: '/api/health', headers: {} });
    assert.equal(rHealth.statusCode, 200);
    assert.equal(rHealth.json?.ok, true);
    assert.equal(rHealth.headers['access-control-allow-origin'], '*');

    const rOpt = await invokeMock({ method: 'OPTIONS', url: '/api/dashboard', headers: {} });
    assert.equal(rOpt.statusCode, 204);
    assert.ok((rOpt.headers['access-control-allow-headers'] || '').toLowerCase().includes('x-qweather-key'));

    const rBadGetter = await invokeMock({
      method: 'POST',
      url: '/api/advice/spot',
      headers: { 'content-type': 'application/json' },
      get body() {
        throw new SyntaxError('Invalid JSON');
      },
    });
    assert.equal(rBadGetter.statusCode, 400, `Vercel req.body 抛错时应优雅返回 400，实际为 ${rBadGetter.statusCode}`);
    assert.ok(rBadGetter.json?.error);
  });
}

async function main() {
  console.log('=== 舟山潮汐渔情 后端自动化验收 (backend-audit.mjs) ===');

  // 1. 安全红线单元测试
  await runSafetyUnitTests();

  // 2. 启动或连接后端执行 API 验收
  let serverHandle = null;
  try {
    serverHandle = await startBackendIfNeeded();
    await runApiTests(serverHandle.baseUrl);
  } catch (err) {
    results.push({
      name: '启动/连接后端服务',
      ok: false,
      ms: 0,
      error: err instanceof Error ? err.message : String(err),
    });
    console.error(`  [FAIL] 启动/连接后端服务\n         ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    if (serverHandle) {
      await serverHandle.stop();
    }
  }

  // 5. 超时保护、缓存隔离与 Serverless 兼容性审查
  await runArchitectureAuditTests();

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  console.log('\n======================================================');
  console.log(`验收汇总: 通过 ${passed} / ${results.length}，失败 ${failed.length}`);
  if (failed.length > 0) {
    console.log('失败项:');
    for (const f of failed) {
      console.log(`  - ${f.name}: ${f.error}`);
    }
    process.exitCode = 1;
  } else {
    console.log('全部验收项通过！');
  }
}

main().catch((err) => {
  console.error('验收脚本发生未捕获异常:', err);
  process.exitCode = 1;
});
