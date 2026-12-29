import type {
  DashboardResponse,
  FishingHourlyPoint,
  FishingLevel,
  SpotAdviceRequest,
  SpotAdviceResponse,
  Station,
  TideExtreme,
  TideHourlyPoint,
} from '../types/api';
import {
  DEFAULT_STATIONS,
  STATION_TIME_OFFSETS_MIN,
  findNearestStation,
  getBeijingDateString,
  getBeijingNowParts,
} from './constants';
import {
  buildDerivedWeekSummary,
  computeMoonAgeDays,
  ensureAstronomy,
  ensureHourlyDetail,
  ensureHourlyDetail7d,
  ensureRainNotice,
  ensureSpeciesForecast,
  ensureTideMultiDay,
  moonPhaseNameFromAge,
  windDirToDegrees,
} from './derive';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function formatHM(totalMinutes: number): string {
  const m = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getSeasonFromMonth(month: number): {
  season: string;
  temp: number;
  waterTemp: number;
  windDir: string;
  sunrise: string;
  sunset: string;
} {
  if (month >= 3 && month <= 5) {
    return { season: '春季', temp: 17.5, waterTemp: 16.2, windDir: '东南风', sunrise: '05:35', sunset: '18:22' };
  }
  if (month >= 6 && month <= 8) {
    return { season: '夏季', temp: 27.2, waterTemp: 25.4, windDir: '南风', sunrise: '05:02', sunset: '18:54' };
  }
  if (month >= 9 && month <= 11) {
    return { season: '秋季', temp: 20.6, waterTemp: 20.8, windDir: '东北风', sunrise: '05:56', sunset: '17:38' };
  }
  return { season: '冬季', temp: 11.4, waterTemp: 13.2, windDir: '东北风', sunrise: '06:48', sunset: '17:04' };
}

function scoreToLevel(score: number): FishingLevel {
  if (score >= 82) return 'excellent';
  if (score >= 68) return 'good';
  if (score >= 52) return 'fair';
  return 'poor';
}

/**
 * Local harmonic approximation for Zhoushan semi-diurnal tide so the frontend stays
 * functional and informative even if the local backend server is not yet running.
 */
export function buildOfflineDashboard(
  stationId: string,
  dateStr: string,
  stations: Station[] = DEFAULT_STATIONS
): DashboardResponse {
  const station = stations.find((s) => s.id === stationId) ?? DEFAULT_STATIONS[0];
  const offsetMin = STATION_TIME_OFFSETS_MIN[station.id] ?? 0;
  const parts = dateStr.split('-').map(Number);
  const year = parts[0] || 2026;
  const month = parts[1] || 12;
  const day = parts[2] || 25;

  const epochDays = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  const moonAge = computeMoonAgeDays(dateStr);
  const lunarCycle = moonAge / 29.53058867;
  const springFactor = 0.72 + 0.28 * Math.cos((lunarCycle - 1.5 / 29.53058867) * Math.PI * 4);
  const amplitude = 1.48 * springFactor;
  const meanLevel = 2.26;
  const phaseShiftMin = ((epochDays * 48) % 745) + offsetMin;

  const tideHeightAtMin = (minOfDay: number): number => {
    const t = minOfDay - phaseShiftMin;
    const m2 = amplitude * Math.cos((2 * Math.PI * t) / 745.2);
    const k1 = 0.22 * Math.cos((2 * Math.PI * (t - 180)) / 1436);
    return Math.max(0.25, round2(meanLevel + m2 + k1));
  };

  const hourly: TideHourlyPoint[] = [];
  for (let h = 0; h < 24; h++) {
    const hNow = tideHeightAtMin(h * 60);
    const hNext = tideHeightAtMin(h * 60 + 20);
    const diff = hNext - hNow;
    hourly.push({
      hour: `${String(h).padStart(2, '0')}:00`,
      height: hNow,
      trend: Math.abs(diff) < 0.04 ? 'slack' : diff > 0 ? 'rising' : 'falling',
    });
  }

  // Find extremes by scanning 10-min intervals
  const extremes: TideExtreme[] = [];
  for (let m = 10; m < 1430; m += 10) {
    const prev = tideHeightAtMin(m - 10);
    const curr = tideHeightAtMin(m);
    const next = tideHeightAtMin(m + 10);
    if (curr >= prev && curr > next) {
      extremes.push({ type: 'high', time: formatHM(m), height: curr });
    } else if (curr <= prev && curr < next) {
      extremes.push({ type: 'low', time: formatHM(m), height: curr });
    }
  }

  const heights = hourly.map((p) => p.height);
  const tidalRange = round2(Math.max(...heights) - Math.min(...heights));
  const tideType = tidalRange >= 2.7 ? '活汛·大潮' : tidalRange >= 2.0 ? '活汛·中潮' : '死汛·小潮';

  const nowParts = getBeijingNowParts();
  const isToday = dateStr === getBeijingDateString(0);
  const refMin = isToday ? nowParts.totalMinutes : 9 * 60;
  const currentHeight = tideHeightAtMin(refMin);
  const aheadHeight = tideHeightAtMin(refMin + 15);
  const diffNow = aheadHeight - currentHeight;
  const trend = Math.abs(diffNow) < 0.03 ? 'slack' : diffNow > 0 ? 'rising' : 'falling';
  const trendLabel = trend === 'rising' ? '涨潮中' : trend === 'falling' ? '落潮中' : '平潮转流';

  let nextExtreme = extremes.find((e) => {
    const [eh, em] = e.time.split(':').map(Number);
    return eh * 60 + em > refMin;
  });
  let countdownMinutes = 120;
  if (nextExtreme) {
    const [eh, em] = nextExtreme.time.split(':').map(Number);
    countdownMinutes = Math.max(1, eh * 60 + em - refMin);
  } else if (extremes.length > 0) {
    nextExtreme = extremes[0];
    const [eh, em] = nextExtreme.time.split(':').map(Number);
    countdownMinutes = Math.max(1, 1440 - refMin + eh * 60 + em);
  } else {
    nextExtreme = { type: 'high', time: '12:00', height: 3.4 };
  }

  const seasonInfo = getSeasonFromMonth(month);
  const fishingHourly: FishingHourlyPoint[] = hourly.map((p, h) => {
    const nearExtreme = extremes.some((e) => {
      const [eh, em] = e.time.split(':').map(Number);
      return Math.abs(eh * 60 + em - h * 60) <= 95;
    });
    const isDawnDusk = (h >= 5 && h <= 7) || (h >= 16 && h <= 18);
    let score = 62;
    if (p.trend === 'rising') score += 9;
    if (nearExtreme) score += 10;
    if (isDawnDusk) score += 9;
    if (tidalRange >= 2.2) score += 4;
    score = Math.min(92, Math.max(45, score));

    const tidePhase = p.trend === 'rising' ? '涨潮' : p.trend === 'falling' ? '落潮' : '转流';
    const reason = isDawnDusk
      ? `${tidePhase}叠加晨昏弱光期，近岸鱼口活跃`
      : nearExtreme
        ? `临近转流节点，潮水交换充分，适合守口`
        : `${tidePhase}常规窗口，建议根据水深调整铅坠`;

    return {
      hour: p.hour,
      score,
      level: scoreToLevel(score),
      tidePhase,
      tideHeight: p.height,
      windSpeedMs: round1(4.2 + (h % 4) * 0.4),
      windScale: 3,
      waveHeightM: round1(0.6 + (h % 3) * 0.1),
      pressureHpa: 1018,
      safetyBlocked: false,
      reason,
    };
  });

  const sortedByScore = [...fishingHourly].sort((a, b) => b.score - a.score);
  const topHour1 = Number(sortedByScore[0]?.hour.slice(0, 2) ?? 6);
  const topHour2 = Number(
    sortedByScore.find((p) => Math.abs(Number(p.hour.slice(0, 2)) - topHour1) >= 4)?.hour.slice(0, 2) ??
      16
  );
  const winHours = [topHour1, topHour2].sort((a, b) => a - b);

  const goldenWindows = winHours.map((h) => {
    const item = fishingHourly[h] ?? fishingHourly[6];
    const endH = Math.min(23, h + 2);
    return {
      start: `${String(h).padStart(2, '0')}:00`,
      end: `${String(endH).padStart(2, '0')}:00`,
      peakScore: item.score,
      reason: item.reason,
    };
  });

  const overallScore = Math.round(
    fishingHourly.reduce((acc, item) => acc + item.score, 0) / fishingHourly.length + 5
  );

  const base: DashboardResponse = {
    meta: {
      stationId: station.id,
      stationName: station.name,
      date: dateStr,
      updatedAt: new Date().toISOString(),
      sourceMode: 'client-offline',
      sources: {
        tide: '前端离线半日潮推算（后端未连接）',
        weather: '本地季节参考兜底（等待后端连接）',
        official: {
          available: false,
          name: '舟山海洋预报 / 引航站',
          realtimeWaterLevelCm: null,
          note: '当前未连接到后端服务，已自动切换至离线兜底模式',
        },
      },
    },
    tide: {
      currentHeight,
      unit: 'm',
      trend,
      trendLabel,
      tideType,
      tidalRange,
      nextEvent: {
        type: nextExtreme.type,
        label: nextExtreme.type === 'high' ? '下次高潮' : '下次低潮',
        time: nextExtreme.time,
        height: nextExtreme.height,
        countdownMinutes,
      },
      extremes,
      hourly,
    },
    weather: {
      temp: seasonInfo.temp,
      feelsLike: round1(seasonInfo.temp - 1.5),
      condition: '多云（离线参考）',
      icon: 'cloudy',
      windDir: seasonInfo.windDir,
      windDirDeg: windDirToDegrees(seasonInfo.windDir),
      windSpeedMs: 4.8,
      windGustMs: 7.2,
      windScale: 3,
      pressureHpa: 1018,
      pressureChange24h: 1.2,
      humidity: 66,
      precipitationMm: 0,
      visibilityKm: 12,
      sunrise: seasonInfo.sunrise,
      sunset: seasonInfo.sunset,
      moonPhase: moonPhaseNameFromAge(moonAge),
      warnings: [],
    },
    marine: {
      waveHeightM: 0.7,
      wavePeriodS: 5.0,
      waterTempC: seasonInfo.waterTemp,
    },
    fishing: {
      overallScore,
      overallLevel: scoreToLevel(overallScore),
      overallLabel: overallScore >= 75 ? '较适合出钓（离线推算）' : '常规出钓（离线推算）',
      safetyAlert: false,
      safetyReasons: [],
      season: seasonInfo.season,
      goldenWindows,
      recommendedMethods: [
        { method: '岸钓', suitability: '推荐', tip: '优先选择防波堤及避风港湾深水区作钓' },
        { method: '矶钓', suitability: '适宜', tip: '请关注实时风浪并选择背风礁位，穿戴救生装备' },
        { method: '路亚', suitability: '适宜', tip: '涨落转流前后搜索礁边与流缝区域' },
        { method: '船钓', suitability: '适宜', tip: '出发前请核对海事与官方实时风浪通告' },
        { method: '赶海', suitability: '适宜', tip: '低潮前 1 小时进滩，涨潮前及时撤离' },
      ],
      targetFish: [
        { name: '黑鲷', activity: '高', bait: '南极虾 / 红虫 / 活虾', depth: '近礁底层' },
        { name: '海鲈鱼', activity: '中', bait: '活虾 / 软虫 / 米诺', depth: '急流礁边' },
        { name: '虎头鱼', activity: '中', bait: '虾肉 / 沙蚕', depth: '礁石缝底' },
      ],
      summaryTips: [
        '当前展示前端离线推算兜底数据，启动后端服务后将自动切换为实时天气海况与精细打分。',
        `当前站点为${station.name}（${tideType}），建议重点关注涨潮前 1 小时及晨昏转流窗口。`,
      ],
      hourly: fishingHourly,
    },
    disclaimer:
      '潮汐与海况数据仅供参考，不作为航海或下海安全依据，出钓前请以官方海洋预报及海事通告为准。',
  };

  base.weather.astronomy = ensureAstronomy(base);
  base.hourlyDetail = ensureHourlyDetail(base);
  base.weather.rainNotice = ensureRainNotice(base);
  base.fishing.speciesForecast = ensureSpeciesForecast(base);
  base.tide.multiDay = ensureTideMultiDay(base);
  base.weekSummary = buildDerivedWeekSummary(station.id, dateStr, base);
  base.hourlyDetail7d = ensureHourlyDetail7d(base);

  return base;
}

export function buildOfflineSpotAdvice(
  req: SpotAdviceRequest,
  stations: Station[] = DEFAULT_STATIONS
): SpotAdviceResponse {
  const date = req.date || getBeijingDateString(0);
  const nearest = findNearestStation(req.lat, req.lng, stations);
  const matchedStation = req.stationId
    ? stations.find((s) => s.id === req.stationId) ?? nearest.station
    : nearest.station;
  const dash = buildOfflineDashboard(matchedStation.id, date, stations);

  const methods = req.methods.length > 0 ? req.methods : ['岸钓'];
  const species = req.fishSpecies.length > 0 ? req.fishSpecies : ['黑鲷', '海鲈鱼'];

  return {
    spotName: req.name,
    matchedStation: {
      id: matchedStation.id,
      name: matchedStation.name,
      distanceKm: nearest.distanceKm,
    },
    date,
    season: dash.fishing.season,
    score: dash.fishing.overallScore,
    level: dash.fishing.overallLevel,
    safetyAlert: false,
    safetyReasons: [],
    goldenWindows: dash.fishing.goldenWindows,
    methodAdvice: methods.map((m) => ({
      method: m,
      verdict: m === '岸钓' || m === '矶钓' ? '推荐' : '适宜',
      detail: `结合${matchedStation.name}站点离线潮汐模型（${dash.tide.tideType}），建议优先把握涨潮初流与转流窗口。`,
    })),
    speciesAdvice: species.map((fish) => ({
      fish,
      seasonMatch: `${dash.fishing.season}常规作钓`,
      tip: `离线参考：${fish}在转流与晨昏时段觅食更积极，启动后端后可获取实时风浪水温精准分析。`,
    })),
    hourly: dash.fishing.hourly,
    tips: [
      '当前后端服务未连接，以上为前端离线兜底建议；连接后端后将结合实时风速、浪高、气压与水温重新计算。',
      `已自动匹配最近参考潮汐站：${matchedStation.name}（约 ${nearest.distanceKm} km）。`,
    ],
  };
}
