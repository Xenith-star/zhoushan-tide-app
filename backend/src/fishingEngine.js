/**
 * 精确到小时的出钓打分引擎 + 安全红线硬约束 + 钓点定制建议
 * 规则依据 docs/SPEC.md 第 6 节：
 *  - 潮汐与转流 30%、风力与阵风 20%、浪高海况 15%、
 *    气压与气压变化 15%、水温与季节 10%、晨昏与月相 10%
 *  - 安全红线：阵风>=13.9m/s 或 平均风>=10.8m/s 或 浪高>=2.0m
 *    或 存在气象预警 或 能见度<1.0km
 */
import {
  METHOD_NAMES,
  SPECIES_FORECAST_META,
  findFishAnySeason,
  findFishInSeason,
  getSeasonFish,
  getSeasonSummary,
} from './presets.js';
import {
  buildOfflineWeather,
  generateHarmonicTide,
  tideClassOfRange,
} from './providers/fallback.js';
import { estimateDissolvedOxygen } from './dataService.js';
import {
  SYNODIC_MONTH_DAYS,
  addDays,
  beijingNowParts,
  buildAstronomy,
  calcSunTimes,
  chineseLunarDay,
  clamp,
  getSeason,
  lunarInfo,
  mod,
  parseHHMM,
  round,
  todayBeijing,
  weekdayName,
  weekdayOfDate,
  windScaleFromMs,
} from './time.js';

const METHOD_ORDER = ['岸钓', '矶钓', '路亚', '船钓', '赶海'];
const SUITABILITY_RANK = ['推荐', '适宜', '一般', '不建议'];

function downgrade(s) {
  const i = SUITABILITY_RANK.indexOf(s);
  return SUITABILITY_RANK[Math.min(SUITABILITY_RANK.length - 1, i + 1)];
}

export function levelInfo(score, safety = false) {
  if (safety) return { level: 'danger', label: '不建议出海/下礁' };
  if (score >= 80) return { level: 'excellent', label: '极佳出钓' };
  if (score >= 65) return { level: 'good', label: '较适合出钓' };
  if (score >= 50) return { level: 'fair', label: '一般' };
  if (score >= 35) return { level: 'poor', label: '不太适合出钓' };
  return { level: 'bad', label: '不宜出钓' };
}

function minuteDiffCircular(a, b) {
  const d = Math.abs(a - b) % 1440;
  return Math.min(d, 1440 - d);
}

/** 距最近高/低潮极值的分钟数（按 24h 循环） */
function buildExtremeDistanceFn(tide) {
  const extremeMinutes = (tide.extremes || [])
    .map((e) => parseHHMM(e.time))
    .filter((m) => m != null);
  return (hour) => {
    if (!extremeMinutes.length) return 999;
    const center = hour * 60 + 30;
    let best = 999;
    for (const m of extremeMinutes) best = Math.min(best, minuteDiffCircular(center, m));
    return best;
  };
}

/* ------------------------------------------------------------------ */
/* 安全红线                                                            */
/* ------------------------------------------------------------------ */

export function hourlySafetyReasons(tw, warnings) {
  const reasons = [];
  const gust = Number(tw.windGustMs) || 0;
  const wind = Number(tw.windSpeedMs) || 0;
  const wave = Number(tw.waveHeightM) || 0;
  const vis = Number(tw.visibilityKm);
  if (gust >= 13.9) {
    reasons.push(`阵风 ${round(gust, 1)} m/s（${windScaleFromMs(gust)}级），达到安全红线（≥13.9 m/s）`);
  }
  if (wind >= 10.8) {
    reasons.push(`平均风速 ${round(wind, 1)} m/s（${windScaleFromMs(wind)}级），达到安全红线（≥10.8 m/s）`);
  }
  if (wave >= 2.0) {
    reasons.push(`浪高 ${round(wave, 2)} m，达到安全红线（≥2.0 m）`);
  }
  if (Number.isFinite(vis) && vis < 1.0) {
    reasons.push(`能见度 ${round(vis, 1)} km，低于安全阈值（<1.0 km）`);
  }
  if (Array.isArray(warnings) && warnings.length) {
    reasons.push(`存在气象预警：${warnings.map((w) => w.title || w.type || '气象预警').join('、')}`);
  }
  return [...new Set(reasons)];
}

/** 全天/当前安全红线汇总（每类原因只保留最严重的一条，便于前端展示） */
export function aggregateSafetyReasons({ hourlyWeather, weather, marine, warnings }) {
  const list = Array.isArray(hourlyWeather) ? hourlyWeather : [];
  const reasons = [];
  const maxGust = Math.max(
    Number(weather?.windGustMs) || 0,
    ...list.map((tw) => Number(tw.windGustMs) || 0)
  );
  if (maxGust >= 13.9) {
    reasons.push(`阵风最大 ${round(maxGust, 1)} m/s（${windScaleFromMs(maxGust)}级），达到安全红线（≥13.9 m/s）`);
  }
  const maxWind = Math.max(
    Number(weather?.windSpeedMs) || 0,
    ...list.map((tw) => Number(tw.windSpeedMs) || 0)
  );
  if (maxWind >= 10.8) {
    reasons.push(`平均风速最大 ${round(maxWind, 1)} m/s（${windScaleFromMs(maxWind)}级），达到安全红线（≥10.8 m/s）`);
  }
  const maxWave = Math.max(
    Number(marine?.waveHeightM) || 0,
    ...list.map((tw) => Number(tw.waveHeightM) || 0)
  );
  if (maxWave >= 2.0) {
    reasons.push(`浪高最大 ${round(maxWave, 2)} m，达到安全红线（≥2.0 m）`);
  }
  const visValues = list.map((tw) => Number(tw.visibilityKm)).filter((v) => Number.isFinite(v));
  if (Number.isFinite(Number(weather?.visibilityKm))) visValues.push(Number(weather.visibilityKm));
  const minVis = visValues.length ? Math.min(...visValues) : Infinity;
  if (minVis < 1.0) {
    reasons.push(`能见度最低 ${round(minVis, 1)} km，低于安全阈值（<1.0 km）`);
  }
  if (Array.isArray(warnings) && warnings.length) {
    reasons.push(`存在气象预警：${warnings.map((w) => w.title || w.type || '气象预警').join('、')}`);
  }
  return reasons;
}

/* ------------------------------------------------------------------ */
/* 六维度打分                                                          */
/* ------------------------------------------------------------------ */

function tideScore(hourIdx, tide, extremeDistMinFn, springFactor) {
  const trend = tide.hourly[hourIdx]?.trend || 'slack';
  const distH = extremeDistMinFn(hourIdx) / 60;
  let s;
  if (distH <= 1.0) s = 84; // 转流窗口（高/低潮前后 1h）
  else if (distH <= 1.5) s = 76;
  else if (trend === 'rising') s = 70; // 涨潮期，流水活跃
  else if (trend === 'falling') s = distH <= 2.5 ? 60 : 48; // 落潮前段较好、中段偏弱
  else s = 64;
  // 活汛（大潮/中潮）优于死汛（小潮）
  const spring = Number.isFinite(springFactor) ? springFactor : 0.6;
  s += (spring - 0.65) * 18;
  return clamp(s, 15, 100);
}

function windScore(windSpeedMs, windGustMs) {
  const scale = windScaleFromMs(windSpeedMs);
  let s;
  if (scale <= 0) s = 66; // 0 级静风次之
  else if (scale === 1) s = 74;
  else if (scale === 2) s = 84;
  else if (scale === 3) s = 88; // 2-3 级微风最优
  else if (scale === 4) s = 74;
  else if (scale === 5) s = 50; // 5 级明显扣分
  else s = 28; // >=6 级大幅扣分
  const gust = Number(windGustMs) || 0;
  if (gust >= 13.9) s = Math.min(s, 15);
  else if (gust >= 10.8) s -= 12;
  return clamp(s, 0, 100);
}

function waveScore(waveHeightM) {
  const w = Number(waveHeightM) || 0;
  if (w >= 2.0) return 10;
  if (w >= 1.5) return 34;
  if (w > 1.0) return 56;
  if (w >= 0.3) return 84;
  return 74;
}

function pressureScore(pressureHpa, pressureChange24h) {
  const p = Number(pressureHpa) || 1013;
  let s;
  if (p >= 1005 && p <= 1025) s = 80;
  else if (p >= 1000 && p < 1005) s = 68;
  else if (p > 1025 && p <= 1035) s = 68;
  else s = 50;
  const ch = Number(pressureChange24h) || 0;
  if (ch <= -3) s -= 18;
  else if (ch < -1) s -= 9;
  else if (ch >= 0 && ch <= 4) s += 4;
  else if (ch > 6) s -= 4;
  return clamp(s, 15, 100);
}

function tempScore(waterTempC) {
  const t = Number(waterTempC);
  if (!Number.isFinite(t)) return 64;
  if (t >= 16 && t <= 25) return 86;
  if (t >= 12 && t < 16) return 70;
  if (t > 25 && t <= 28) return 70;
  if (t >= 8 && t < 12) return 52;
  if (t > 28 && t <= 31) return 50;
  return 34;
}

function lightScore(hourIdx, sunrise, sunset, lunarDay) {
  const m = hourIdx * 60 + 30;
  const sr = parseHHMM(sunrise) ?? 390;
  const ss = parseHHMM(sunset) ?? 1020;
  const dDawn = minuteDiffCircular(m, sr);
  const dDusk = minuteDiffCircular(m, ss);
  let s;
  if (dDawn <= 90 || dDusk <= 90) s = 86;
  else if (dDawn <= 150 || dDusk <= 150) s = 68;
  else s = 48;
  const ld = Number(lunarDay);
  if (ld >= 1 && ld <= 3) s += 6;
  else if (ld >= 14 && ld <= 18) s += 6;
  else if ((ld >= 7 && ld <= 10) || (ld >= 21 && ld <= 25)) s -= 4;
  return clamp(s, 15, 100);
}

function daypartOf(hour) {
  if (hour < 5) return '凌晨';
  if (hour < 8) return '清晨';
  if (hour < 11) return '上午';
  if (hour < 13) return '中午';
  if (hour < 17) return '下午';
  if (hour < 19) return '傍晚';
  if (hour < 22) return '夜间';
  return '深夜';
}

/* ------------------------------------------------------------------ */
/* 打分核心（供主引擎与 weekSummary 复用）                              */
/* ------------------------------------------------------------------ */

function createScoreContext(data) {
  const { weather, tide } = data;
  return {
    season: getSeason(data.dateStr),
    warnings: weather.warnings || [],
    extremeDistFn: buildExtremeDistanceFn(tide),
    springFactor: tide.springFactor,
    lunarDay: tide.lunarDay,
  };
}

/** 单小时六维度打分（含安全红线封顶 ≤20） */
function scoreOneHour(h, tw, data, ctx) {
  const { weather, marine, tide } = data;
  const windScale = tw.windScale ?? windScaleFromMs(tw.windSpeedMs);
  const reasons = hourlySafetyReasons({ ...tw, windScale }, ctx.warnings);
  const safeBlocked = reasons.length > 0;
  const sTide = tideScore(h, tide, ctx.extremeDistFn, ctx.springFactor);
  const sWind = windScore(tw.windSpeedMs, tw.windGustMs);
  const sWave = waveScore(tw.waveHeightM);
  const sPressure = pressureScore(tw.pressureHpa, weather.pressureChange24h);
  const sTemp = tempScore(tw.waterTempC ?? marine.waterTempC);
  const sLight = lightScore(h, weather.sunrise, weather.sunset, ctx.lunarDay);
  let score = Math.round(
    0.3 * sTide + 0.2 * sWind + 0.15 * sWave + 0.15 * sPressure + 0.1 * sTemp + 0.1 * sLight
  );
  score = clamp(score, 0, 100);
  if (safeBlocked) score = Math.min(20, score);
  return { score, safeBlocked, reasons, windScale };
}

function aggregateOverall(scores, safetyAlert) {
  const dayAvg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const top6 = [...scores].sort((a, b) => b - a).slice(0, 6);
  const topAvg = top6.reduce((a, b) => a + b, 0) / top6.length;
  let overall = Math.round(0.58 * dayAvg + 0.42 * topAvg);
  if (safetyAlert) overall = Math.min(20, overall);
  return clamp(overall, 0, 100);
}

/* ------------------------------------------------------------------ */
/* 推荐钓法 / 当季鱼种                                                  */
/* ------------------------------------------------------------------ */

export function buildRecommendedMethods({ weather, marine, season, tide, safetyAlert, hourly }) {
  const windScale = Number(weather.windScale) || 0;
  const wave = Number(marine.waveHeightM) || 0;
  const windDir = weather.windDir || '东南风';

  if (safetyAlert) {
    return METHOD_ORDER.map((method) => ({
      method,
      suitability: '不建议',
      tip: '当前触发安全红线，不建议出海/下礁，请改期出钓并关注官方海洋预报',
    }));
  }

  const hasDaytimeLow = (tide.extremes || []).some((e) => {
    if (e.type !== 'low') return false;
    const m = parseHHMM(e.time);
    return m != null && m >= 6 * 60 && m <= 18 * 60;
  });

  // 岸钓
  let shore;
  if (windScale <= 4 && wave <= 1.2) shore = '推荐';
  else if (windScale <= 5 && wave <= 1.5) shore = '适宜';
  else shore = '一般';
  let shoreTip = '避风港湾深水区作钓效果更佳';
  if (windScale >= 5) shoreTip = '风力偏大，选择背风港湾与防波堤内侧，注意船行涌浪';
  else if (wave >= 1.2) shoreTip = '浪高偏大，选内侧深水岸段并穿好救生衣';

  // 矶钓
  let rock;
  if (wave <= 1.0 && windScale <= 4) rock = '适宜';
  else if (wave <= 1.5 && windScale <= 4) rock = '一般';
  else rock = '不建议';
  let rockTip;
  if (wave > 1.5 || windScale >= 6) rockTip = '浪高或风力过大，严禁下礁，请改期出钓';
  else if (season === '冬季') rockTip = '注意冬季北风阵风，选背风礁位并穿好救生衣';
  else if (season === '夏季') rockTip = '注意涌浪与湿滑礁石，结伴下礁并留意潮位';
  else rockTip = '选择背风礁位，观察涌浪周期后再下竿';

  // 路亚
  let lureBase;
  if (season === '秋季' || season === '夏季') lureBase = '推荐';
  else if (season === '春季') lureBase = '适宜';
  else lureBase = '一般';
  if (windScale >= 5) lureBase = downgrade(lureBase);
  if (wave >= 1.5) lureBase = downgrade(lureBase);
  let lureTip;
  if (season === '冬季') lureTip = '水温偏低，放慢收线节奏搜底，选背风深水区';
  else if (season === '夏季') lureTip = '晨昏窗口用米诺/波爬搜索中上层，夜间灯光区可玩木虾';
  else if (season === '春季') lureTip = '沿礁边与河口用米诺慢收，注意海鲈追饵';
  else lureTip = '鱼群活跃，快收加抽停结合搜索中上层';

  // 船钓
  let boat;
  if (wave <= 0.8 && windScale <= 3) boat = '推荐';
  else if (wave <= 1.2 && windScale <= 4) boat = '适宜';
  else if (wave <= 1.5 && windScale <= 5) boat = '一般';
  else boat = '不建议';
  let boatTip;
  if (wave > 1.5) boatTip = '浪高偏大，不建议小船出海，如需出海请选大船并关注海事通告';
  else if (windScale >= 5) boatTip = '风力偏大，出海前确认最新海况与海事通告';
  else boatTip = `近海浪高 ${wave}m，${wave <= 1.2 ? '适合常规船钓' : '注意涌浪，选避风航线'}`;

  // 赶海
  let beachBase;
  if (season === '夏季') beachBase = '推荐';
  else beachBase = '适宜';
  if (windScale >= 6 || wave >= 1.5) beachBase = downgrade(beachBase);
  if (!hasDaytimeLow) beachBase = downgrade(beachBase);
  let beachTip;
  if (!hasDaytimeLow) beachTip = '今日低潮多在夜间，赶海注意照明、结伴与涨潮时间';
  else if (season === '冬季') beachTip = '低潮前 1 小时进滩，注意防滑保暖并穿防滑鞋';
  else beachTip = '低潮前 1 小时进滩，注意防滑与涨潮时间，结伴同行';

  void hourly;
  const tips = {
    岸钓: { suitability: shore, tip: `${shoreTip}（当前${windDir}${windScale}级、浪高${wave}m）` },
    矶钓: { suitability: rock, tip: `${rockTip}（当前${windDir}${windScale}级、浪高${wave}m）` },
    路亚: { suitability: lureBase, tip: `${lureTip}（当前${windDir}${windScale}级、浪高${wave}m）` },
    船钓: { suitability: boat, tip: boatTip },
    赶海: { suitability: beachBase, tip: beachTip },
  };
  return METHOD_ORDER.map((method) => ({ method, ...tips[method] }));
}

/* ------------------------------------------------------------------ */
/* 黄金时段                                                            */
/* ------------------------------------------------------------------ */

function tideWindowPhrase(tide, hourIdx, extremeDistFn) {
  const distH = extremeDistFn(hourIdx) / 60;
  const trend = tide.hourly[hourIdx]?.trend || 'slack';
  if (trend === 'rising') return distH <= 1.0 ? '涨潮转流' : '涨潮初流';
  if (distH <= 1.0) return '转流窗口';
  if (trend === 'falling') return distH <= 2.5 ? '落潮转流' : '涨潮前转流';
  return '平潮转流';
}

function buildGoldenWindows(hours, data, overallScore, opts = {}) {
  const { weather, marine, tide } = data;
  const tideAware = opts.tideAware !== false;
  const extremeDistFn = buildExtremeDistanceFn(tide);
  const baseThreshold = Math.max(68, overallScore - 6);
  const sr = parseHHMM(weather.sunrise) ?? 390;
  const ss = parseHHMM(weather.sunset) ?? 1020;
  const isDawnDusk = (i) => {
    const m = i * 60 + 30;
    return minuteDiffCircular(m, sr) <= 90 || minuteDiffCircular(m, ss) <= 90;
  };
  const isNearExtreme = (i) => tideAware && extremeDistFn(i) <= 60;

  // 候选窗口：连续 2-4 小时，全部非安全阻塞且分数达到阈值
  const collect = (threshold) => {
    const cands = [];
    for (let s = 0; s < 24; s += 1) {
      for (let len = 2; len <= 4 && s + len <= 24; len += 1) {
        let ok = true;
        let sum = 0;
        let peak = -1;
        for (let i = s; i < s + len; i += 1) {
          const h = hours[i];
          if (h.safetyBlocked || h.score < threshold) {
            ok = false;
            break;
          }
          sum += h.score;
          if (h.score > peak) peak = h.score;
        }
        if (!ok) continue;
        const avg = sum / len;
        let dd = 0;
        let ext = 0;
        for (let i = s; i < s + len; i += 1) {
          if (isDawnDusk(i)) dd += 1;
          if (isNearExtreme(i)) ext += 1;
        }
        const rank = peak + avg * 0.35 + dd * 1.5 + ext * 0.6 + len * 0.1;
        cands.push({ startIdx: s, endIdx: s + len - 1, peak, avg, dd, ext, rank });
      }
    }
    cands.sort((a, b) => b.rank - a.rank);
    const picked = [];
    for (const c of cands) {
      if (picked.length >= 3) break;
      // 已选窗口不重叠且不首尾紧邻（至少间隔 1 小时）
      const conflict = picked.some(
        (p) => !(c.endIdx + 1 < p.startIdx || p.endIdx + 1 < c.startIdx)
      );
      if (!conflict) picked.push(c);
    }
    return picked;
  };

  let picked = collect(baseThreshold);
  if (!picked.length) picked = collect(Math.max(55, baseThreshold - 8));
  if (!picked.length) {
    // 兜底：取非安全阻塞时段中综合得分最高的连续 2 小时
    let best = null;
    for (let i = 0; i < hours.length - 1; i += 1) {
      if (hours[i].safetyBlocked || hours[i + 1].safetyBlocked) continue;
      const peak = Math.max(hours[i].score, hours[i + 1].score);
      const avg = (hours[i].score + hours[i + 1].score) / 2;
      if (!best || peak + avg > best.val) {
        best = { startIdx: i, endIdx: i + 1, peak, avg, val: peak + avg };
      }
    }
    if (best) picked = [{ ...best, dd: isDawnDusk(best.startIdx) || isDawnDusk(best.endIdx) ? 1 : 0 }];
  }
  if (!picked.length) return [];

  picked.sort((a, b) => a.startIdx - b.startIdx);

  const enriched = picked.map((w) => {
    let peakIdx = w.startIdx;
    let peakScore = -1;
    let sumWind = 0;
    let sumWave = 0;
    let cnt = 0;
    for (let i = w.startIdx; i <= w.endIdx; i += 1) {
      if (hours[i].score > peakScore) {
        peakScore = hours[i].score;
        peakIdx = i;
      }
      sumWind += Number(hours[i].windScale) || 0;
      sumWave += Number(hours[i].waveHeightM) || 0;
      cnt += 1;
    }
    const avgWind = cnt ? sumWind / cnt : 0;
    const avgWave = cnt ? sumWave / cnt : 0;
    const calm = avgWind <= 4.2 && avgWave <= 1.0;
    const daypart = daypartOf(peakIdx);
    const dawnDusk = w.dd > 0;
    const freshWindNote =
      avgWind <= 4.2 ? '风力平稳' : avgWind > 5.0 ? '风力偏大建议选背风位' : '风力条件一般';
    const reason = tideAware
      ? `${daypart}${tideWindowPhrase(tide, peakIdx, extremeDistFn)}${dawnDusk ? '叠加晨昏窗口' : ''}，${
          calm ? '风浪平稳' : avgWave > 1.5 ? '浪高偏大需谨慎' : '风浪条件一般'
        }`
      : `${daypart}${dawnDusk ? '晨昏窗口' : '温光适宜'}，${freshWindNote}`;
    return {
      startIdx: w.startIdx,
      endIdx: w.endIdx,
      peakScore,
      reason,
    };
  });

  return enriched.map((w) => {
    const endHour = w.endIdx + 1;
    return {
      start: `${String(w.startIdx).padStart(2, '0')}:00`,
      end: endHour >= 24 ? '24:00' : `${String(endHour).padStart(2, '0')}:00`,
      peakScore: w.peakScore,
      reason: w.reason,
    };
  });
}

/* ------------------------------------------------------------------ */
/* 主引擎                                                              */
/* ------------------------------------------------------------------ */

export function buildFishing(data) {
  const { weather, marine, tide, hourlyWeather, dateStr } = data;
  const ctx = createScoreContext(data);
  const season = ctx.season;
  const warnings = ctx.warnings;
  const extremeDistFn = ctx.extremeDistFn;
  const lunarDay = ctx.lunarDay;

  const hourly = [];
  for (let h = 0; h < 24; h += 1) {
    const tw = hourlyWeather[h];
    const scored = scoreOneHour(h, tw, data, ctx);
    const windScale = scored.windScale;
    const tideTrend = tide.hourly[h]?.trend || 'slack';
    const tidePhase = tideTrend === 'rising' ? '涨潮' : tideTrend === 'falling' ? '落潮' : '平潮';
    const reasons = scored.reasons;
    const safeBlocked = scored.safeBlocked;
    const score = scored.score;

    let reason;
    if (safeBlocked) {
      reason = `触发安全红线：${reasons.join('；')}，不建议出海/下礁`;
    } else {
      const daypart = daypartOf(h);
      const distH = extremeDistFn(h) / 60;
      const tidePhrase =
        distH <= 1.0 ? '转流窗口' : tideTrend === 'rising' ? '涨潮中' : tideTrend === 'falling' ? (distH <= 2.5 ? '落潮末段' : '落潮中段') : '平潮转流';
      const verdict = score >= 80 ? '鱼口活跃' : score >= 65 ? '鱼口较好' : score >= 50 ? '鱼口平稳' : score >= 35 ? '鱼口偏弱' : '鱼口较差';
      const m = h * 60 + 30;
      const sr = parseHHMM(weather.sunrise) ?? 390;
      const ss = parseHHMM(weather.sunset) ?? 1020;
      const dawnDusk = minuteDiffCircular(m, sr) <= 90 || minuteDiffCircular(m, ss) <= 90;
      reason = `${daypart}${tidePhrase}${dawnDusk ? '（晨昏窗口）' : ''}，${tw.windDir || weather.windDir}${windScale}级、浪高${tw.waveHeightM}m，${verdict}`;
    }

    const lvl = levelInfo(score, safeBlocked);
    hourly.push({
      hour: `${String(h).padStart(2, '0')}:00`,
      score,
      level: safeBlocked ? 'danger' : lvl.level,
      tidePhase,
      tideHeight: round(tide.hourly[h]?.height ?? 0, 2),
      windSpeedMs: round(tw.windSpeedMs, 1),
      windScale,
      waveHeightM: round(tw.waveHeightM, 2),
      pressureHpa: Math.round(tw.pressureHpa),
      safetyBlocked: safeBlocked,
      reason,
    });
  }

  // 汇总安全红线：全天逐小时 + 当前实况（阵风/平均风/浪高/能见度/预警），每类保留最严重的一条
  const safetyReasons = aggregateSafetyReasons({
    hourlyWeather,
    weather,
    marine,
    warnings,
  });
  const safetyAlert = safetyReasons.length > 0;

  const overallScore = aggregateOverall(hourly.map((h) => h.score), safetyAlert);
  const overall = levelInfo(overallScore, safetyAlert);

  const goldenWindows = safetyAlert ? [] : buildGoldenWindows(hourly, data, overallScore);
  const recommendedMethods = buildRecommendedMethods({
    weather,
    marine,
    season,
    tide,
    safetyAlert,
    hourly,
  });
  const targetFish = getSeasonFish(season).slice(0, 6).map((f) => ({
    name: f.name,
    activity: f.activity,
    bait: f.bait,
    depth: f.depth,
  }));

  const summaryTips = [];
  if (tide.tideType.includes('大潮')) {
    summaryTips.push('当前为活汛期，流水活跃，优先把握涨潮前1小时至满潮前后窗口。');
  } else if (tide.tideType.includes('中潮')) {
    summaryTips.push('当前为活汛中潮期，潮水交换较好，涨潮初流与转流前后鱼口更佳。');
  } else {
    summaryTips.push('当前为死汛小潮期，水流平缓，建议重点守候晨昏转流窗口。');
  }
  if (season === '冬季') summaryTips.push('冬季水温偏低，鱼群偏底层，建议适当减轻线组、慢节奏诱钓。');
  else if (season === '春季') summaryTips.push('春季水温回升，海鲈、马鲛陆续靠岸，晨昏窗口路亚与矶钓兼顾。');
  else if (season === '夏季') summaryTips.push('夏季高温多雷雨，夜钓与清晨窗口更安全高效，留意官方预警。');
  else summaryTips.push('秋季鱼情最旺，带鱼、鲳鱼汛期叠加海鲈旺食，大风天注意安全。');
  if (safetyAlert) {
    summaryTips.push(`已触发安全红线：${safetyReasons.join('；')}。严禁出海/下礁，请改期出钓。`);
  } else if (Number(weather.windScale) >= 5) {
    summaryTips.push(
      `今日${weather.windDir}${weather.windScale}级、浪高${marine.waveHeightM}m，风力偏大，注意选择背风钓位并留意天气变化。`
    );
  } else {
    summaryTips.push(
      `今日${weather.windDir}${weather.windScale}级、浪高${marine.waveHeightM}m，整体风浪条件可控，出钓请穿救生衣并关注潮位变化。`
    );
  }
  if (!safetyAlert && goldenWindows.length) {
    summaryTips.push(
      `黄金出钓时段：${goldenWindows.map((w) => `${w.start}-${w.end}`).join('、')}，可优先安排行程。`
    );
  }

  const speciesForecast = buildSpeciesForecast(data, hourly, safetyAlert);
  const forecast15d = buildForecastSummary(data, { overallScore }, 15);
  const weekSummary = forecast15d.slice(0, 7);

  return {
    overallScore,
    overallLevel: overall.level,
    overallLabel: overall.label,
    safetyAlert,
    safetyReasons,
    season,
    goldenWindows,
    recommendedMethods,
    targetFish,
    summaryTips,
    hourly,
    speciesForecast,
    weekSummary,
    forecast15d,
  };
}

/* ------------------------------------------------------------------ */
/* v1.4：科学多因子分鱼种渔情                                          */
/* 参考 Solunar 日月引力 + 气压 3h 趋势 + 鱼种适口水温曲线与日温差   */
/* + 物理溶氧 + 海钓涨三落四潮流速率与转流 ±45min 高斯峰 + 风力修正   */
/* ------------------------------------------------------------------ */

/** 9 种鱼差异化画像（v1.4 科学版：opt 为适口水温区间 [optMin, optMax]） */
const SPECIES_PROFILES = {
  'crucian-carp': {
    freshwater: true,
    opt: [8, 25],
    coldFalloff: 9,
    warmFalloff: 5,
    pressureSens: 1.25,
    oxygenSens: 1.05,
    hour: { dawn: 4, dusk: 4, night: -8, afternoon: 8, sunny: 5 },
    winterAfternoon: true,
    windExtra: 6,
  },
  carp: {
    freshwater: true,
    opt: [14, 28],
    coldFalloff: 6,
    warmFalloff: 5,
    pressureSens: 1.3,
    oxygenSens: 1.1,
    hour: { dawn: 5, dusk: 7, night: 2, afternoon: 3, sunny: 2 },
    winterAfternoon: true,
    windExtra: 6,
  },
  culter: {
    freshwater: true,
    opt: [15, 28],
    coldFalloff: 5,
    warmFalloff: 5,
    pressureSens: 1.0,
    oxygenSens: 1.2,
    hour: { dawn: 8, dusk: 9, night: 3, afternoon: 0, sunny: 2 },
    windExtra: 3,
  },
  'black-bream': {
    sea: true,
    opt: [12, 25],
    coldFalloff: 6,
    warmFalloff: 5,
    pressureSens: 1.05,
    oxygenSens: 1.0,
    hour: { dawn: 5, dusk: 4, night: -4 },
    tidePeak: 20,
    solunarSens: 1.05,
  },
  'sea-bass': {
    sea: true,
    opt: [14, 26],
    coldFalloff: 5.5,
    warmFalloff: 5,
    pressureSens: 1.0,
    oxygenSens: 1.1,
    hour: { dawn: 7, dusk: 7, night: -2 },
    tidePeak: 22,
    solunarSens: 1.1,
  },
  rockfish: {
    sea: true,
    opt: [10, 24],
    coldFalloff: 6,
    warmFalloff: 5,
    pressureSens: 0.95,
    oxygenSens: 1.0,
    hour: { dawn: 4, dusk: 6, night: 7 },
    tidePeak: 10,
    solunarSens: 0.95,
  },
  hairtail: {
    sea: true,
    opt: [16, 27],
    coldFalloff: 5,
    warmFalloff: 4.5,
    pressureSens: 1.0,
    oxygenSens: 1.05,
    hour: { dawn: -10, dusk: 8, night: 14, day: -10 },
    tidePeak: 18,
    solunarSens: 1.15,
  },
  'red-bream': {
    sea: true,
    opt: [15, 26],
    coldFalloff: 5,
    warmFalloff: 5,
    pressureSens: 1.05,
    oxygenSens: 1.05,
    hour: { dawn: 6, dusk: 6, night: 0 },
    tidePeak: 14,
    solunarSens: 1.15,
  },
  croaker: {
    sea: true,
    opt: [15, 26],
    coldFalloff: 5,
    warmFalloff: 4.5,
    pressureSens: 1.1,
    oxygenSens: 1.0,
    hour: { dawn: 3, dusk: 4, night: 5 },
    tidePeak: 12,
    solunarSens: 1.0,
  },
};

const FACTOR_KEYS = ['pressure', 'temp', 'oxygen', 'tideFlow', 'solunar', 'wind'];
// 海钓：潮流/气压/水温并重；淡水：气压/水温/溶氧/风力为主，几乎不依赖潮流
const SEA_WEIGHTS = { pressure: 0.2, temp: 0.2, oxygen: 0.1, tideFlow: 0.25, solunar: 0.1, wind: 0.15 };
const FRESH_WEIGHTS = { pressure: 0.25, temp: 0.25, oxygen: 0.15, tideFlow: 0.05, solunar: 0.1, wind: 0.2 };

function isSevereFreshwaterWarning(warnings) {
  return (warnings || []).some((w) => /雷电|台风/.test(`${w.title || ''}${w.type || ''}${w.typeName || ''}`));
}

function tideRateAt(h, tide) {
  const list = tide?.hourly;
  if (!Array.isArray(list) || list.length < 24) return 0;
  if (h <= 0) return Number(list[1]?.height ?? 0) - Number(list[0]?.height ?? 0);
  if (h >= 23) return Number(list[23]?.height ?? 0) - Number(list[22]?.height ?? 0);
  return (Number(list[h + 1]?.height ?? 0) - Number(list[h - 1]?.height ?? 0)) / 2;
}

/** 当前小时相对 3 小时前的气压变化（hPa） */
function deltaPressure3h(h, hourlyWeather) {
  const p = Number(hourlyWeather[h]?.pressureHpa ?? hourlyWeather[0]?.pressureHpa ?? 1013);
  if (h >= 3) return p - Number(hourlyWeather[h - 3]?.pressureHpa ?? p);
  const p0 = Number(hourlyWeather[0]?.pressureHpa ?? p);
  const p3 = Number(hourlyWeather[3]?.pressureHpa ?? p0);
  const slope3 = (p3 - p0) / 3;
  const prev = p0 - slope3 * (3 - h);
  return p - prev;
}

/** 气压因子：锋面前微降 / 平稳微升高分；骤降或极端冷高压扣分（基准校准，避免普遍虚高） */
function pressureFactor(delta3h, pressureHpa, pressureChange24h, sens) {
  let s;
  if (delta3h >= -1.5 && delta3h <= -0.3) s = 84;
  else if (delta3h > -0.3 && delta3h <= 1.0) s = 74;
  else if (delta3h > 1.0 && delta3h <= 2.5) s = 66;
  else if (delta3h > 2.5) s = 56;
  else if (delta3h >= -2.5) s = 58;
  else s = 36;
  const ch24 = Number(pressureChange24h) || 0;
  if (ch24 <= -4) s -= 14;
  else if (ch24 < -2) s -= 7;
  else if (ch24 >= 0 && ch24 <= 3) s += 3;
  else if (ch24 > 6) s -= 5;
  const p = Number(pressureHpa) || 1013;
  if (p >= 1032) s -= 12;
  else if (p >= 1028) s -= 6;
  else if (p < 995) s -= 8;
  const sensv = Number(sens) || 1;
  if (sensv !== 1) s = 68 + (s - 68) * sensv;
  return clamp(Math.round(s), 0, 100);
}

/** 鱼种专属水温适口平滑曲线（甜点区中心最高，边缘平滑过渡，低温/高温高斯衰减） */
function tempCurve(wt, profile) {
  const [oMin, oMax] = profile.opt || [15, 26];
  const span = Math.max(2, oMax - oMin);
  const sweetMin = oMin + span * 0.28;
  const sweetMax = oMax - span * 0.2;
  if (wt >= sweetMin && wt <= sweetMax) return 88;
  if (wt >= oMin && wt < sweetMin) {
    const frac = (wt - oMin) / Math.max(0.5, sweetMin - oMin);
    return clamp(Math.round(66 + frac * 22), 0, 100);
  }
  if (wt > sweetMax && wt <= oMax) {
    const frac = (oMax - wt) / Math.max(0.5, oMax - sweetMax);
    return clamp(Math.round(68 + frac * 20), 0, 100);
  }
  const isCold = wt < oMin;
  const diff = isCold ? oMin - wt : wt - oMax;
  const falloff = isCold ? profile.coldFalloff || 5.5 : profile.warmFalloff || 5;
  return clamp(Math.round(66 * Math.exp(-Math.pow(diff / falloff, 2))), 0, 100);
}

function tempFactor(wt, h, profile, { dayTempSpan, season, sunny }) {
  let s = tempCurve(wt, profile);
  // 当日温差惩罚：<5°C 稳定加分；>10°C 剧烈变温扣分
  if (dayTempSpan < 5) s += 5;
  else if (dayTempSpan > 10) s -= Math.min(16, (dayTempSpan - 10) * 2.5);
  // 冬季晴天午后浅水升温窗口（鲫鱼/鲤鱼）
  if (profile.winterAfternoon && season === '冬季' && h >= 12 && h <= 16 && sunny) s += 6;
  return clamp(Math.round(s), 0, 100);
}

/** 溶氧因子：5.5–8.0 mg/L 正常优良（基准 80，不虚高满分），<4.0 缺氧明显扣分 */
function oxygenFactor(dox, sens) {
  const v = Number(dox);
  let s;
  if (v >= 6.2 && v <= 8.2) s = 82;
  else if (v >= 5.5) s = 74 + ((v - 5.5) / 0.7) * 8;
  else if (v >= 5.0) s = 64 + ((v - 5.0) / 0.5) * 10;
  else if (v >= 4.5) s = 52 + ((v - 4.5) / 0.5) * 12;
  else if (v >= 4.0) s = 38 + ((v - 4.0) / 0.5) * 14;
  else s = clamp(36 + (v - 3.0) * 14, 10, 36);
  const sensv = Number(sens) || 1;
  if (sensv !== 1) s = 70 + (s - 70) * sensv;
  return clamp(Math.round(s), 0, 100);
}

/** 海钓潮流因子：中速活流（0.25–0.65 m/h）+ 满/干潮转流 ±45min 高斯峰 */
function tideFlowFactor(h, tide, extremeDistMin, profile, isSea) {
  if (!isSea) return 70;
  const speed = Math.abs(tideRateAt(h, tide));
  let s;
  if (speed >= 0.25 && speed <= 0.65) s = 80;
  else if (speed > 0.65 && speed <= 0.9) s = 68;
  else if (speed > 0.9) s = 54;
  else if (speed >= 0.1) s = 58;
  else s = 44;
  const trend = tide.hourly[h]?.trend;
  if (trend === 'rising' && speed >= 0.15 && speed <= 0.9) s += 4;
  const gauss = Math.exp(-0.5 * Math.pow(extremeDistMin / 45, 2));
  s += (profile.tidePeak || 12) * 0.85 * gauss;
  return clamp(Math.round(s), 0, 100);
}

/** Solunar 日月生物钟：月亮中天（Major ±1h）、月出月落/日出日落（Minor ±1h） */
function buildSolunarContext(data) {
  const weather = data.weather || {};
  let astro = weather.astronomy;
  if (!astro || typeof astro !== 'object') {
    const st = data.station || { lat: 30.244, lng: 122.204 };
    astro = buildAstronomy({
      lat: st.lat,
      lng: st.lng,
      dateStr: data.dateStr,
      sunrise: weather.sunrise,
      sunset: weather.sunset,
    });
  }
  const sr = parseHHMM(astro.sunrise ?? weather.sunrise) ?? 390;
  const ss = parseHHMM(astro.sunset ?? weather.sunset) ?? 1020;
  const noon = parseHHMM(astro.solarNoon) ?? Math.round((sr + ss) / 2);
  const moonrise = parseHHMM(astro.moonrise);
  const moonset = parseHHMM(astro.moonset);
  let age = Number(astro.moonAgeDays);
  if (!Number.isFinite(age)) age = lunarInfo(data.dateStr).ageDays;
  const frac = mod(age, SYNODIC_MONTH_DAYS) / SYNODIC_MONTH_DAYS;
  const transit = mod(noon + frac * 1440, 1440);
  return {
    major: [transit, mod(transit + 720, 1440)],
    minor: [
      sr,
      ss,
      ...(moonrise != null ? [moonrise] : []),
      ...(moonset != null ? [moonset] : []),
    ],
  };
}

function solunarFactor(h, ctx, sens) {
  const m = h * 60 + 30;
  const dMajor = Math.min(...ctx.major.map((t) => minuteDiffCircular(m, t)));
  const dMinor = Math.min(...ctx.minor.map((t) => minuteDiffCircular(m, t)));
  let s;
  if (dMajor <= 30) s = 88;
  else if (dMajor <= 60) s = 78;
  else if (dMinor <= 30) s = 74;
  else if (dMinor <= 60) s = 66;
  else s = 48;
  const sensv = Number(sens) || 1;
  if (sensv !== 1) s = 62 + (s - 62) * sensv;
  return clamp(Math.round(s), 0, 100);
}

function windFactor(h, tw, weather, profile, isSea) {
  const windScale = tw.windScale ?? windScaleFromMs(tw.windSpeedMs);
  let s = windScore(tw.windSpeedMs, tw.windGustMs);
  if (!isSea) {
    if (windScale >= 5) s -= (profile.windExtra || 5) * (windScale >= 6 ? 1.6 : 1);
  } else {
    if (windScale >= 5) s -= 6;
    const deg = mod(Number(tw.windDirDeg ?? weather.windDirDeg ?? 0), 360);
    if (deg >= 30 && deg <= 150) s += 3;
  }
  return clamp(Math.round(s), 0, 100);
}

/**
 * v1.5.1：淡水鱼（台钓/路亚）平滑连续风力因子。
 * 常规 5-7 级大风与 14-22m/s 阵风只做连续线性扣分，不再出现 17.2m/s 悬崖；
 * 极端封顶由 buildSpeciesForecast 中的 平均风 >=17.2m/s 或 阵风 >=24.5m/s 或 雷电/台风预警 触发。
 */
function freshwaterWindFactor(tw, profile) {
  const wind = Math.max(0, Number(tw.windSpeedMs) || 0);
  const gust = Math.max(0, Number(tw.windGustMs) || 0);
  let s = 84;
  // 2-3 级微风/和风最佳；5 级起随平均风速线性平滑衰减
  if (wind > 5.0) s -= (wind - 5.0) * 7.8;
  else if (wind < 1.5) s -= (1.5 - wind) * 6;
  // 阵风平滑扣分：10m/s 起线性连续，不设悬崖断层
  if (gust > 10) s -= (gust - 10) * 3.4;
  // 鱼种对风更敏感（鲫鱼/鲤鱼 windExtra 更大）额外平滑扣分
  if (wind > 5.5) s -= Math.min(10, (wind - 5.5) * (profile.windExtra || 5) * 0.35);
  return clamp(Math.round(s), 0, 100);
}

function hourAdjustment(h, profile, sr, ss, sunny) {
  const hr = profile.hour || {};
  const m = h * 60 + 30;
  const isDawn = minuteDiffCircular(m, sr) <= 90;
  const isDusk = minuteDiffCircular(m, ss) <= 90;
  const isNight = h >= 20 || h <= 4;
  const isAfternoon = h >= 11 && h <= 16;
  let adj = 0;
  if (isDawn) adj += hr.dawn || 0;
  else if (isDusk) adj += hr.dusk || 0;
  else if (isNight) adj += hr.night || 0;
  else adj += hr.day || 0;
  if (!profile.sea && isAfternoon && (hr.afternoon || 0)) {
    adj += hr.afternoon * (sunny ? 1 : 0.5);
  }
  if (!profile.sea && sunny && (hr.sunny || 0)) adj += Math.min(4, hr.sunny * 0.5);
  return adj;
}

function buildAlgorithmNote({ factorBreakdown, isSea, allBlocked, anyBlocked, meta }) {
  if (isSea && allBlocked) {
    return '海上安全红线生效（大风/阵风/浪高/预警/能见度），指数按原始分平滑压缩至 8–20，不建议出海下礁';
  }
  if (!isSea && allBlocked) {
    return '极端大风或雷电/台风预警生效，指数按原始分平滑压缩至 8–20，建议暂缓出钓';
  }
  const labels = {
    pressure: '气压趋势',
    temp: '水温适口度',
    oxygen: '溶氧',
    tideFlow: isSea ? '潮流与转流' : '水情',
    solunar: 'Solunar日月周期',
    wind: '风力条件',
  };
  let topKey = FACTOR_KEYS[0];
  let lowKey = FACTOR_KEYS[0];
  for (const k of FACTOR_KEYS) {
    if (factorBreakdown[k] > factorBreakdown[topKey]) topKey = k;
    if (factorBreakdown[k] < factorBreakdown[lowKey]) lowKey = k;
  }
  const topVal = factorBreakdown[topKey];
  const lowVal = factorBreakdown[lowKey];
  let shortReason = '';
  if (lowKey === 'temp') shortReason = `水温偏离${meta.name}适口区间`;
  else if (lowKey === 'pressure') shortReason = '气压趋势不利于开口';
  else if (lowKey === 'oxygen') shortReason = '溶氧偏低';
  else if (lowKey === 'tideFlow') shortReason = isSea ? '潮流偏弱或转流不足' : '水情一般';
  else if (lowKey === 'solunar') shortReason = '处于日月活跃间隙';
  else if (lowKey === 'wind') shortReason = '风力偏大或阵风扰动';
  let note;
  if (topVal - lowVal <= 8) {
    note = `6 项因子表现均衡（最佳 ${labels[topKey]} ${topVal} 分，相对短板 ${labels[lowKey]} ${lowVal} 分：${shortReason}）`;
  } else {
    note = `${labels[topKey]}（${topVal} 分）为主要加分因子；${labels[lowKey]}（${lowVal} 分）偏弱${
      shortReason ? `：${shortReason}` : ''
    }`;
  }
  if (anyBlocked) note = `部分时段触发安全红线（小时分按原始分平滑压缩至 8–20）；${note}`;
  return note;
}

function ratingLabelOf(score) {
  if (score >= 80) return '爆护';
  if (score >= 68) return '有口';
  if (score >= 52) return '一般';
  if (score >= 38) return '偏弱';
  return '谨慎';
}

function fishIconsOf(score) {
  if (score >= 78) return 3;
  if (score >= 55) return 2;
  return 1;
}

export function buildSpeciesForecast(data, hourly, safetyAlert) {
  const { weather, marine } = data;
  const season = getSeason(data.dateStr);
  const ctx = createScoreContext(data);
  const sr = parseHHMM(weather.sunrise) ?? 390;
  const ss = parseHHMM(weather.sunset) ?? 1020;
  const extremeDistFn = ctx.extremeDistFn;
  const warnings = ctx.warnings;
  const severeFreshWarning = isSevereFreshwaterWarning(warnings);
  const sunnyByHour = data.hourlyWeather.map((tw) => tw.icon === 'sunny' || tw.icon === 'partly-cloudy');
  const temps = data.hourlyWeather.map((tw) => Number(tw?.temp)).filter(Number.isFinite);
  const dayTempSpan = temps.length ? Math.max(...temps) - Math.min(...temps) : 0;
  const solunarCtx = buildSolunarContext(data);
  const nowParts = beijingNowParts();
  const isTodayDate = data.dateStr === nowParts.dateStr;
  const nowHour = Math.min(23, Math.max(0, nowParts.hour));
  const result = [];

  for (const meta of SPECIES_FORECAST_META) {
    const info = meta.seasons[season] || { activity: '中', tip: '' };
    const profile = SPECIES_PROFILES[meta.id] || {
      opt: [15, 26],
      hour: {},
      pressureSens: 1,
      oxygenSens: 1,
    };
    const isSea = meta.category === '海钓' || profile.sea === true;
    const weights = isSea ? SEA_WEIGHTS : FRESH_WEIGHTS;
    const hourlyScores = [];
    const blockedFlags = [];
    const factorSums = { pressure: 0, temp: 0, oxygen: 0, tideFlow: 0, solunar: 0, wind: 0 };
    const cond = isSea
      ? `当前${weather.windDir}${weather.windScale}级、浪高${marine.waveHeightM}m、水温${marine.waterTempC}°C`
      : `当前${weather.windDir}${weather.windScale}级、气温${weather.temp}°C、水温${marine.waterTempC}°C、气压${weather.pressureHpa}hPa`;

    for (let h = 0; h < 24; h += 1) {
      const baseHour = hourly[h];
      const tw = data.hourlyWeather[h];
      const wt = tw.waterTempC ?? marine.waterTempC;
      const sunny = sunnyByHour[h];
      // 6 维因子（0-100）
      const dP3h = deltaPressure3h(h, data.hourlyWeather);
      const fPressure = pressureFactor(
        dP3h,
        tw.pressureHpa,
        weather.pressureChange24h,
        profile.pressureSens
      );
      const fTemp = tempFactor(wt, h, profile, { dayTempSpan, season, sunny });
      const dox = estimateDissolvedOxygen(wt, tw.pressureHpa, tw.windSpeedMs, {
        hour: h,
        icon: tw.icon,
        condition: tw.condition,
      });
      const fOxygen = oxygenFactor(dox, profile.oxygenSens);
      const fTideFlow = tideFlowFactor(h, data.tide, extremeDistFn(h), profile, isSea);
      const fSolunar = solunarFactor(h, solunarCtx, profile.solunarSens);
      const fWind = isSea ? windFactor(h, tw, weather, profile, isSea) : freshwaterWindFactor(tw, profile);
      const factors = {
        pressure: fPressure,
        temp: fTemp,
        oxygen: fOxygen,
        tideFlow: fTideFlow,
        solunar: fSolunar,
        wind: fWind,
      };
      for (const k of FACTOR_KEYS) factorSums[k] += factors[k];

      let s =
        weights.pressure * fPressure +
        weights.temp * fTemp +
        weights.oxygen * fOxygen +
        weights.tideFlow * fTideFlow +
        weights.solunar * fSolunar +
        weights.wind * fWind;
      // 昼夜/光照习惯 + 冬季晴天午后浅水升温窗口 + 季节活跃度
      s += hourAdjustment(h, profile, sr, ss, sunny);
      s += info.activity === '高' ? 5 : info.activity === '中' ? -3 : -11;
      s = clamp(Math.round(s), 0, 100);

      const rawScore = clamp(Math.round(s), 0, 100);
      // v1.5.1 安全红线：
      // - 海钓：按每小时自身海上红线判定（官方全局预警已在 hourlySafetyReasons 中逐小时生效），不连坐其他安全小时；
      // - 淡水：仅 雷电/台风预警、持续平均风 >=17.2m/s（8级）或 极端阵风 >=24.5m/s（10级）封顶，常规大风/阵风平滑扣分。
      let blocked;
      if (isSea) blocked = Boolean(baseHour.safetyBlocked);
      else {
        blocked =
          severeFreshWarning ||
          (Number(tw.windSpeedMs) || 0) >= 17.2 ||
          (Number(tw.windGustMs) || 0) >= 24.5;
      }
      // 封顶小时按原始分比例平滑压缩到 8~20，严格 <=20 且保留潮汐/转流/溶氧带来的区分度
      s = blocked ? clamp(Math.round(8 + (rawScore / 100) * 12), 8, 20) : rawScore;
      hourlyScores.push(s);
      blockedFlags.push(blocked);
    }

    const dayAvg = hourlyScores.reduce((a, b) => a + b, 0) / hourlyScores.length;
    const dayAvgScore = Math.round(dayAvg);
    const peakScore = Math.max(...hourlyScores);
    const currentHourScore = isTodayDate ? hourlyScores[nowHour] : null;
    const allBlocked = blockedFlags.every(Boolean);
    const anyBlocked = blockedFlags.some(Boolean);
    let score;
    if (isTodayDate) {
      // 查看今天：顶部卡片分值与逐小时表格当前小时行严格一致
      score = currentHourScore;
    } else {
      // 查看未来/过去日期：取白天核心时段 06:00-20:00 均分
      const coreHours = hourlyScores.slice(6, 21);
      score = Math.round(coreHours.reduce((a, b) => a + b, 0) / coreHours.length);
    }
    if (allBlocked) score = Math.min(20, score);
    score = clamp(score, 0, 100);

    const factorBreakdown = {};
    for (const k of FACTOR_KEYS) {
      factorBreakdown[k] = clamp(Math.round(factorSums[k] / 24), 0, 100);
    }
    const algorithmNote = buildAlgorithmNote({
      factorBreakdown,
      isSea,
      allBlocked,
      anyBlocked,
      meta,
    });
    const activity = score >= 75 ? '高' : score >= 55 ? '中' : '低';
    const seasonActivity =
      info.activity === '高' ? '当季活跃' : info.activity === '中' ? '当季一般' : '当季偏少';

    let reason;
    if (isSea) {
      if (allBlocked) {
        reason = `当前触发安全红线，不建议出海/下礁；${info.tip}`;
      } else if (anyBlocked) {
        reason = `${season}${meta.name}${seasonActivity}，部分时段触发海上安全红线请避开；${info.tip}（${cond}）`;
      } else {
        reason = `${season}${meta.name}${seasonActivity}：${info.tip}（${cond}）`;
      }
    } else if (allBlocked) {
      reason = `当前存在雷电/台风预警或极端大风，建议暂缓出钓；${info.tip}`;
    } else if (anyBlocked) {
      reason = `${season}${meta.name}${seasonActivity}，部分时段极端大风请避开；${info.tip}（${cond}）`;
    } else {
      reason = `${season}${meta.name}${seasonActivity}：${info.tip}（${cond}）`;
    }

    const pseudoHours = hourlyScores.map((sc, i) => ({
      score: sc,
      safetyBlocked: blockedFlags[i],
      windScale:
        data.hourlyWeather[i].windScale ?? windScaleFromMs(data.hourlyWeather[i].windSpeedMs),
      waveHeightM: data.hourlyWeather[i].waveHeightM,
    }));
    const goldenWindows = allBlocked
      ? []
      : buildGoldenWindows(pseudoHours, data, score, { tideAware: isSea });

    result.push({
      id: meta.id,
      name: meta.name,
      image: meta.image,
      category: meta.category,
      methods: Array.isArray(meta.methods) ? [...meta.methods] : [meta.category || '海钓'],
      score,
      currentHourScore,
      dayAvgScore,
      peakScore,
      activity,
      ratingLabel: ratingLabelOf(score),
      fishIcons: fishIconsOf(score),
      bait: meta.bait,
      depth: meta.depth,
      reason,
      hourlyScores,
      goldenWindows,
      factorBreakdown,
      algorithmNote,
    });
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* v1.1：7 天概览（weekSummary）                                       */
/* ------------------------------------------------------------------ */

function defaultDayForecast(station, date) {
  const offline = buildOfflineWeather(station, date);
  const rep = offline.hourly[12] || offline.hourly[0];
  return {
    date,
    condition: offline.weather.condition,
    icon: offline.weather.icon,
    representative: {
      ...rep,
      windDir: offline.weather.windDir,
      windDirDeg: offline.weather.windDirDeg ?? rep.windDirDeg,
      waveHeightM: rep.waveHeightM,
      wavePeriodS: rep.wavePeriodS,
      waterTempC: rep.waterTempC,
    },
    hourly: offline.hourly,
    warnings: [],
    pressureChange24h: 0,
  };
}

function buildSyntheticDayData(baseData, dayFc, date) {
  const station = baseData.station;
  const fc = dayFc || defaultDayForecast(station, date);
  const rep = fc.representative;
  const sun = calcSunTimes(station.lat, station.lng, date);
  const tide = generateHarmonicTide(station, date, { isToday: false, refHour: 12, refMinute: 0 });
  const lunar = lunarInfo(date);
  const weather = {
    temp: rep.temp,
    feelsLike: rep.feelsLike ?? rep.temp,
    condition: rep.condition || fc.condition,
    icon: rep.icon || fc.icon,
    windDir: rep.windDir,
    windDirDeg: rep.windDirDeg ?? 45,
    windSpeedMs: rep.windSpeedMs,
    windGustMs: rep.windGustMs,
    windScale: rep.windScale ?? windScaleFromMs(rep.windSpeedMs),
    pressureHpa: rep.pressureHpa,
    pressureChange24h: fc.pressureChange24h ?? 0,
    humidity: rep.humidity ?? 70,
    precipitationMm: rep.precipitationMm ?? 0,
    visibilityKm: rep.visibilityKm ?? 15,
    sunrise: sun.sunrise,
    sunset: sun.sunset,
    moonPhase: lunar.moonPhase,
    warnings: Array.isArray(fc.warnings) ? fc.warnings : [],
  };
  const marine = {
    waveHeightM: rep.waveHeightM,
    wavePeriodS: rep.wavePeriodS,
    waterTempC: rep.waterTempC,
  };
  return {
    ...baseData,
    dateStr: date,
    tide,
    weather,
    marine,
    hourlyWeather: fc.hourly,
  };
}

function scoreSyntheticDay(dayData) {
  const ctx = createScoreContext(dayData);
  const scores = [];
  for (let h = 0; h < 24; h += 1) {
    scores.push(scoreOneHour(h, dayData.hourlyWeather[h], dayData, ctx).score);
  }
  const safetyReasons = aggregateSafetyReasons({
    hourlyWeather: dayData.hourlyWeather,
    weather: dayData.weather,
    marine: dayData.marine,
    warnings: dayData.weather.warnings || [],
  });
  const safetyAlert = safetyReasons.length > 0;
  return { overallScore: aggregateOverall(scores, safetyAlert), safetyAlert };
}

export function buildForecastSummary(data, fishing, daysCount = 15) {
  const start = data.nowParts?.dateStr || todayBeijing();
  const weekForecast = Array.isArray(data.weekForecast) ? data.weekForecast : [];
  const fcByDate = new Map(weekForecast.map((d) => [d.date, d]));
  const result = [];

  for (let i = 0; i < daysCount; i += 1) {
    const date = addDays(start, i);
    const weekday = weekdayOfDate(date);
    const lunarDay = chineseLunarDay(lunarInfo(date).lunarDay);
    let icon;
    let condition;
    let tideType;
    let score;

    if (date === data.dateStr) {
      icon = data.weather.icon;
      condition = data.weather.condition;
      tideType = tideClassOfRange(data.tide.tidalRange);
      score = fishing.overallScore;
    } else {
      const dayData = buildSyntheticDayData(data, fcByDate.get(date), date);
      const dayScore = scoreSyntheticDay(dayData);
      icon = dayData.weather.icon;
      condition = dayData.weather.condition;
      tideType = tideClassOfRange(dayData.tide.tidalRange);
      score = dayScore.overallScore;
    }

    result.push({
      date,
      label: i === 0 ? '今天' : i === 1 ? '明天' : i === 2 ? '后天' : weekdayName(weekday),
      weekday,
      shortDate: `${date.slice(5, 7)}/${date.slice(8, 10)}`,
      lunarDay,
      icon,
      condition,
      tideType,
      score,
    });
  }
  return result;
}

export function buildWeekSummary(data, fishing) {
  return buildForecastSummary(data, fishing, 7);
}

/* ------------------------------------------------------------------ */
/* 钓点专属建议                                                        */
/* ------------------------------------------------------------------ */

export function buildSpotAdvice({ data, fishing, spot }) {
  const { weather, marine, dateStr, tide } = data;
  const season = fishing.season;
  const safetyAlert = fishing.safetyAlert;
  const safetyReasons = fishing.safetyReasons;
  const methodMap = new Map(fishing.recommendedMethods.map((m) => [m.method, m]));

  const inputMethods = Array.isArray(spot.methods) ? spot.methods.filter((m) => METHOD_NAMES.includes(m)) : [];
  const methods = inputMethods.length ? [...new Set(inputMethods)] : ['岸钓', '矶钓', '路亚'];
  const seasonFish = getSeasonFish(season);
  const inputFish = Array.isArray(spot.fishSpecies)
    ? spot.fishSpecies.map((f) => String(f).trim()).filter(Boolean)
    : [];
  const fishSpecies = inputFish.length
    ? [...new Set(inputFish)]
    : seasonFish.slice(0, 3).map((f) => f.name);

  const condClause = `当前${weather.windDir}${weather.windScale}级、浪高${marine.waveHeightM}m、水温${marine.waterTempC}°C`;
  const methodBases = {
    岸钓: '建议选择避风港湾深水区或防波堤内侧下竿',
    矶钓: '建议选背风礁位钓底搜礁，注意观察涌浪',
    路亚: '建议沿礁边与流沟搜索，按鱼情调整收线节奏',
    船钓: '建议近岸避风航线作业，穿好救生衣并保持通讯',
    赶海: '建议低潮前 1 小时进滩，结伴并注意涨潮时间',
  };

  const methodAdvice = methods.map((method) => {
    const rec = methodMap.get(method) || { suitability: '一般', tip: '' };
    if (safetyAlert) {
      return {
        method,
        verdict: '不建议',
        detail: `${condClause}，当前触发安全红线（${safetyReasons.join('；')}），不建议${method}，请改期出钓`,
      };
    }
    const base = methodBases[method] || '根据当日潮汐与风浪条件选择合适钓位';
    const tipExtra = rec.tip && !rec.tip.includes('当前') ? `；${rec.tip}` : '';
    return {
      method,
      verdict: rec.suitability,
      detail: `${condClause}，${base}${tipExtra}`,
    };
  });

  const speciesAdvice = fishSpecies.map((fish) => {
    const cur = findFishInSeason(fish, season);
    if (cur) {
      const seasonMatch =
        cur.activity === '高' ? '当季主攻' : cur.activity === '中' ? '当季活跃' : '当季偶见';
      return { fish, seasonMatch, tip: cur.tip };
    }
    const any = findFishAnySeason(fish);
    if (any.length) {
      const rank = (a) => (a === '高' ? 3 : a === '中' ? 2 : 1);
      const best = any.reduce((a, b) => (rank(b.activity) > rank(a.activity) ? b : a));
      return {
        fish,
        seasonMatch: '非当季',
        tip: `${fish}主季为${best.season}，${season}近岸较难有稳定鱼口，建议优先主攻当季鱼种`,
      };
    }
    return {
      fish,
      seasonMatch: '未知鱼种',
      tip: '结合当地当季鱼情选择饵料，优先搜索礁石缝隙与流沟区域',
    };
  });

  const tips = [];
  if (safetyAlert) {
    tips.push(`当前触发安全红线：${safetyReasons.join('；')}。严禁出海/下礁，请改期出钓。`);
  }
  const distText = spot.matchedStation?.distanceKm != null ? `，距${spot.matchedStation.name}站约 ${spot.matchedStation.distanceKm} km` : '';
  tips.push(`钓点「${spot.name}」${distText}，${getSeasonSummary(season)}`);
  if (fishing.goldenWindows.length) {
    tips.push(
      `黄金时段：${fishing.goldenWindows.map((w) => `${w.start}-${w.end}（峰值 ${w.peakScore} 分）`).join('、')}，建议提前半小时到位打窝。`
    );
  } else if (!safetyAlert) {
    tips.push('今日窗口条件一般，建议选择避风钓位并密切关注潮汐与天气变化。');
  }
  const firstWindow = fishing.goldenWindows[0];
  if (firstWindow) {
    const startHour = parseHHMM(firstWindow.start) ?? 0;
    const m = startHour * 60 + 30;
    const sr = parseHHMM(weather.sunrise) ?? 390;
    const ss = parseHHMM(weather.sunset) ?? 1020;
    const nearDawn = minuteDiffCircular(m, sr) <= 120;
    const nearDusk = minuteDiffCircular(m, ss) <= 120;
    if (nearDawn) tips.push('该钓点清晨窗口建议提前到达，注意礁石湿滑与保暖。');
    else if (nearDusk) tips.push('傍晚窗口鱼口活跃，务必在日落后及时撤离礁石区。');
    else if (tide.tideType.includes('大潮')) tips.push('大潮期间流速快，注意选择缓流回湾处下竿并穿好救生衣。');
  }
  if (inputFish.length && !methods.includes('赶海')) {
    const target = speciesAdvice.find((s) => s.seasonMatch === '当季主攻');
    if (target) tips.push(`当季主攻鱼种：${target.fish}，${target.tip}。`);
  }

  return {
    spotName: spot.name,
    matchedStation: spot.matchedStation,
    date: dateStr,
    season,
    score: fishing.overallScore,
    level: fishing.overallLevel,
    safetyAlert,
    safetyReasons,
    goldenWindows: fishing.goldenWindows,
    methodAdvice,
    speciesAdvice,
    hourly: fishing.hourly,
    tips,
  };
}

/** 默认日期（北京） */
export function defaultDateStr() {
  return todayBeijing();
}
