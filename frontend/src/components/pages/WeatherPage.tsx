import { useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  CloudRain,
  Droplets,
  Moon,
  Sparkles,
  Sun,
  Waves,
} from 'lucide-react';
import type { DashboardResponse, FishingMethodTab } from '../../types/api';
import {
  FISHING_METHOD_TABS,
  METHOD_SPECIES_IDS,
  formatChineseDateFull,
} from '../../services/constants';
import { useBeijingNow } from '../../hooks/useBeijingNow';
import {
  ensureAstronomy,
  ensureHourlyDetail,
  ensureHourlyDetail7d,
  ensureRainNotice,
  ensureSpeciesForecast,
  parseTimeToMinutes,
  scoreToSpeciesRating,
  windDirToDegrees,
} from '../../services/derive';
import { getSpeciesRatingTheme, SafetyRedlineBanner } from '../ui/Badges';
import { WeatherIcon } from '../ui/WeatherIcon';
import { HourlyWeatherMatrix } from '../HourlyWeatherMatrix';

interface WeatherPageProps {
  dashboard: DashboardResponse;
  selectedMethod: FishingMethodTab;
  selectedSpeciesId: string;
  onSelectMethod: (method: FishingMethodTab) => void;
  onSelectSpecies: (speciesId: string, method?: FishingMethodTab) => void;
  onJumpToFishing: () => void;
}

function formatDurationHM(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = Math.round(totalMinutes % 60);
  return `${h}时${String(m).padStart(2, '0')}分`;
}

/**
 * High-contrast colorful SVG arc progress gauge (240 deg sweep) for the selected fish score
 */
function ScoreArcGauge({
  score,
  ratingLabel,
  speciesName,
  speciesImage,
}: {
  score: number;
  ratingLabel: string;
  speciesName: string;
  speciesImage: string;
}) {
  const uid = useId().replace(/:/g, '');
  const r = 46;
  const cx = 60;
  const cy = 60;
  const startAngle = 150;
  const totalSweep = 240;
  const clamped = Math.max(0, Math.min(100, score));
  const circumference = 2 * Math.PI * r;
  const arcLen = (totalSweep / 360) * circumference;
  const filledLen = (clamped / 100) * arcLen;
  const theme = getSpeciesRatingTheme(ratingLabel, score);

  return (
    <div className="relative flex h-[132px] w-[132px] shrink-0 flex-col items-center justify-center">
      <svg viewBox="0 0 120 112" className="h-full w-full" aria-label={`${speciesName}钓鱼指数 ${score}分`}>
        <defs>
          <linearGradient
            id={`arcGrad-${uid}`}
            gradientUnits="userSpaceOnUse"
            x1="14"
            y1="60"
            x2="106"
            y2="60"
            gradientTransform={`rotate(${-startAngle} ${cx} ${cy})`}
          >
            <stop offset="0%" stopColor="#EF4444" />
            <stop offset="34%" stopColor="#F97316" />
            <stop offset="66%" stopColor="#FACC15" />
            <stop offset="100%" stopColor="#22C55E" />
          </linearGradient>
        </defs>
        <g transform={`rotate(${startAngle} ${cx} ${cy})`}>
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="#1E3A5F"
            strokeWidth="9.5"
            strokeDasharray={`${arcLen} ${circumference}`}
            strokeLinecap="round"
          />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={`url(#arcGrad-${uid})`}
            strokeWidth="9.5"
            strokeDasharray={`${filledLen} ${circumference}`}
            strokeLinecap="round"
            className="transition-all duration-500"
          />
        </g>
      </svg>

      {/* Center readout with icy-white rounded fish badge */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-1">
        <div className="flex h-6 w-11 items-center justify-center rounded-lg bg-gradient-to-br from-white to-sky-100 px-1 ring-1 ring-sky-300/40 shadow-xs">
          <img src={speciesImage} alt={speciesName} className="max-h-5 w-full object-contain" />
        </div>
        <div className={`mt-1 text-3xl font-black leading-none tracking-tight tabular-nums ${theme.text}`}>
          {score}
        </div>
        <span
          className={`mt-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold leading-none ${theme.pill}`}
        >
          {ratingLabel}
        </span>
      </div>
    </div>
  );
}

/**
 * Compact semicircular instrument gauge for Temperature & Pressure cards
 */
function MiniArcGauge({
  ratio,
  accentColor,
  valueText,
  unit,
  subText,
}: {
  ratio: number;
  accentColor: string;
  valueText: string;
  unit: string;
  subText: string;
}) {
  const r = 30;
  const c = Math.PI * r;
  const pct = Math.max(0.06, Math.min(1, ratio));
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-12 w-20">
        <svg viewBox="0 0 80 48" className="h-full w-full">
          <path
            d="M 10 42 A 30 30 0 0 1 70 42"
            fill="none"
            stroke="#1E3A5F"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
          <path
            d="M 10 42 A 30 30 0 0 1 70 42"
            fill="none"
            stroke={accentColor}
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeDasharray={`${(c * pct).toFixed(1)} ${c.toFixed(1)}`}
          />
        </svg>
        <div className="absolute inset-x-0 bottom-0 text-center">
          <span className="text-base font-extrabold text-white tabular-nums">{valueText}</span>
          <span className="ml-0.5 text-[10px] text-sky-300">{unit}</span>
        </div>
      </div>
      <div className="mt-1 text-[10.5px] font-semibold text-sky-200 tabular-nums">{subText}</div>
    </div>
  );
}

/**
 * Mini wind compass card
 */
function MiniWindCompass({
  deg,
  windDir,
  windScale,
}: {
  deg: number;
  windDir: string;
  windScale: number;
}) {
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 68 68" className="h-13 w-13" aria-label={`风向 ${windDir}`}>
        <circle cx="34" cy="34" r="30" fill="#0D1E36" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.6" />
        <text x="34" y="12" textAnchor="middle" fill="#38BDF8" fontSize="8" fontWeight="700">
          北
        </text>
        <text x="58" y="36.5" textAnchor="middle" fill="#CBD5E1" fontSize="7.5" fontWeight="600">
          东
        </text>
        <text x="34" y="62" textAnchor="middle" fill="#CBD5E1" fontSize="7.5" fontWeight="600">
          南
        </text>
        <text x="10" y="36.5" textAnchor="middle" fill="#CBD5E1" fontSize="7.5" fontWeight="600">
          西
        </text>
        <g transform={`rotate(${deg} 34 34)`}>
          <path d="M34 14L38 25H30L34 14Z" fill="#38BDF8" />
          <line x1="34" y1="24" x2="34" y2="51" stroke="#38BDF8" strokeWidth="1.8" strokeOpacity="0.5" />
        </g>
        <circle cx="34" cy="34" r="3.2" fill="#0D1E36" stroke="#38BDF8" strokeWidth="1.8" />
      </svg>
      <div className="mt-1 text-[10.5px] font-bold text-white">
        {windDir} · {windScale}级
      </div>
    </div>
  );
}

/**
 * Realistic Moon Phase photo (/images/moon-photo.png) seamlessly fused into deep ocean night sky
 */
function RealisticMoonDisc({
  moonAgeDays,
  illuminationPct,
}: {
  moonAgeDays: number;
  illuminationPct: number;
}) {
  const uid = useId().replace(/:/g, '');
  const r = 46;
  const cx = 50;
  const cy = 50;
  const phase = ((moonAgeDays % 29.53058867) + 29.53058867) % 29.53058867;
  const isWaxing = phase <= 14.765;
  const frac = Math.max(0, Math.min(1, illuminationPct / 100));

  const shadowPath = useMemo(() => {
    if (frac >= 0.97) return '';
    if (frac <= 0.03) {
      return `M ${cx} ${cy - r} A ${r} ${r} 0 1 0 ${cx} ${cy + r} A ${r} ${r} 0 1 0 ${cx} ${cy - r} Z`;
    }
    const rx = Math.abs(2 * frac - 1) * r;
    const isGibbous = frac > 0.5;
    if (isWaxing) {
      const termSweep = isGibbous ? 1 : 0;
      return `M ${cx} ${cy - r} A ${r} ${r} 0 0 0 ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${termSweep} ${cx} ${cy - r} Z`;
    }
    const termSweep = isGibbous ? 0 : 1;
    return `M ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${termSweep} ${cx} ${cy - r} Z`;
  }, [frac, isWaxing]);

  return (
    <div className="relative flex h-22 w-22 shrink-0 items-center justify-center rounded-full bg-[#081426] shadow-[0_0_24px_rgba(186,230,253,0.35)] ring-2 ring-sky-200/40">
      <div className="relative h-full w-full overflow-hidden rounded-full bg-[#081426]">
        <img
          src="/images/moon-photo.png"
          alt="写实月球月相图"
          className="h-full w-full scale-[1.12] object-cover select-none"
        />
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <filter id={`mblur-${uid}`}>
              <feGaussianBlur stdDeviation="1.4" />
            </filter>
          </defs>
          {shadowPath && (
            <path d={shadowPath} fill="#071122" fillOpacity="0.86" filter={`url(#mblur-${uid})`} />
          )}
          <circle cx="50" cy="50" r="49" fill="none" stroke="rgba(186,230,253,0.3)" strokeWidth="1.2" />
        </svg>
      </div>
    </div>
  );
}

export function WeatherPage({
  dashboard,
  selectedMethod,
  selectedSpeciesId,
  onSelectMethod,
  onSelectSpecies,
  onJumpToFishing,
}: WeatherPageProps) {
  const uid = useId().replace(/:/g, '');
  const { weather, marine, fishing, meta } = dashboard;
  const [pickerOpen, setPickerOpen] = useState(false);

  const astro = useMemo(() => ensureAstronomy(dashboard), [dashboard]);
  const hourlyDetail = useMemo(() => ensureHourlyDetail(dashboard), [dashboard]);
  const hourlyDetail7d = useMemo(() => ensureHourlyDetail7d(dashboard), [dashboard]);
  const speciesList = useMemo(() => ensureSpeciesForecast(dashboard), [dashboard]);
  const rainNotice = useMemo(() => ensureRainNotice(dashboard), [dashboard]);

  const activeSpecies = useMemo(
    () => speciesList.find((s) => s.id === selectedSpeciesId) ?? speciesList[0],
    [speciesList, selectedSpeciesId]
  );

  const nowParts = useBeijingNow();
  const isToday = meta.date === nowParts.dateStr;
  const nowHourStr = `${String(nowParts.hour).padStart(2, '0')}:00`;
  const windDeg = weather.windDirDeg ?? windDirToDegrees(weather.windDir);

  const activeDisplayScore = activeSpecies
    ? isToday
      ? (activeSpecies.hourlyScores[nowParts.hour] ??
        activeSpecies.currentHourScore ??
        activeSpecies.score)
      : activeSpecies.score
    : 0;
  const activeDisplayRating = scoreToSpeciesRating(activeDisplayScore, activeDisplayScore <= 20);

  const { minTemp, maxTemp } = useMemo(() => {
    const temps = hourlyDetail.map((r) => r.temp);
    return {
      minTemp: temps.length ? Math.min(...temps) : weather.temp - 3,
      maxTemp: temps.length ? Math.max(...temps) : weather.temp + 3,
    };
  }, [hourlyDetail, weather.temp]);

  const warningList = (weather.warnings ?? [])
    .map((w) => (typeof w === 'string' ? w : w.title || w.typeName || w.text || ''))
    .filter(Boolean);

  const sunriseMin = parseTimeToMinutes(astro.sunrise, 390);
  const sunsetMin = parseTimeToMinutes(astro.sunset, 1050);
  const sunDot = useMemo(() => {
    if (!isToday) return null;
    const nowMin = nowParts.totalMinutes;
    const cx = 160;
    const cy = 78;
    const rx = 98;
    const ry = 54;
    if (nowMin >= sunriseMin && nowMin <= sunsetMin) {
      const ratio = (nowMin - sunriseMin) / Math.max(1, sunsetMin - sunriseMin);
      const angle = Math.PI * (1 - ratio);
      return { x: cx + rx * Math.cos(angle), y: cy - ry * Math.sin(angle), isDay: true };
    }
    const nightDur = Math.max(1, 1440 - (sunsetMin - sunriseMin));
    const elapsed = nowMin > sunsetMin ? nowMin - sunsetMin : nowMin + (1440 - sunsetMin);
    const ratio = Math.min(1, Math.max(0, elapsed / nightDur));
    const angle = Math.PI * ratio;
    return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) * 0.65, isDay: false };
  }, [isToday, nowParts.totalMinutes, sunriseMin, sunsetMin]);

  const methodSpeciesIds = METHOD_SPECIES_IDS[selectedMethod] ?? METHOD_SPECIES_IDS['全部'];
  const pickerSpecies = speciesList.filter((s) => methodSpeciesIds.includes(s.id));

  return (
    <div className="space-y-3.5">
      {/* Safety / Weather Warnings */}
      {fishing.safetyAlert && <SafetyRedlineBanner reasons={fishing.safetyReasons} compact />}

      {warningList.length > 0 && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-400/40 bg-amber-950/60 px-3.5 py-2.5 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" />
          <div>
            <span className="font-bold text-white">官方气象预警：</span>
            {warningList.join('；')}
          </div>
        </div>
      )}

      {/* Top Hero Card: Date + Lunar + Method/Species Switch + Colorful Arc Score Gauge + Advice */}
      <section className="rounded-2xl border border-sky-400/25 bg-gradient-to-br from-[#163254] via-[#132946] to-[#0F223B] p-4 shadow-[0_8px_28px_rgba(2,8,20,0.4)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-extrabold text-white">{formatChineseDateFull(meta.date)}</span>
            <span className="rounded-full bg-[#0D1E36] px-2.5 py-0.5 text-[11px] font-semibold text-sky-300 ring-1 ring-sky-400/20">
              {astro.lunarDate}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/45 bg-sky-500/20 px-3 py-1 text-xs font-bold text-white shadow-xs transition hover:bg-sky-500/35"
            aria-expanded={pickerOpen}
          >
            <span>{selectedMethod}</span>
            <span className="text-sky-300">|</span>
            <span>{activeSpecies?.name ?? '鲫鱼'}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-sky-200 transition-transform ${pickerOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {/* Inline Expandable Method & Species Quick Switcher */}
        {pickerOpen && (
          <div className="mt-3 rounded-xl border border-sky-400/30 bg-[#0D1E36] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-sky-400/20 bg-[#132946] p-0.5 text-[11px]">
                {FISHING_METHOD_TABS.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => onSelectMethod(tab)}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${
                      selectedMethod === tab
                        ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <span className="text-[10.5px] text-sky-300">切换后与「鱼情」页实时联动</span>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {pickerSpecies.map((sp) => {
                const active = sp.id === activeSpecies?.id;
                const spScore = isToday
                  ? (sp.hourlyScores[nowParts.hour] ?? sp.currentHourScore ?? sp.score)
                  : sp.score;
                const spRating = scoreToSpeciesRating(spScore, spScore <= 20);
                const spTheme = getSpeciesRatingTheme(spRating.ratingLabel, spScore);
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => {
                      onSelectSpecies(sp.id);
                      setPickerOpen(false);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition ${
                      active
                        ? 'border-sky-300 bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                        : 'border-sky-400/20 bg-[#132946] text-slate-100 hover:border-sky-400/50'
                    }`}
                  >
                    <span className="flex h-4 w-7 items-center justify-center rounded bg-gradient-to-br from-white to-sky-100 px-0.5">
                      <img src={sp.image} alt={sp.name} className="max-h-3.5 w-full object-contain" />
                    </span>
                    <span>{sp.name}</span>
                    <span
                      className={`text-[10.5px] tabular-nums ${
                        active ? 'text-sky-100' : spTheme.text
                      }`}
                    >
                      {spScore}分
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Main Hero Body */}
        {activeSpecies && (
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2.5">
              {/* Golden Windows (Bright Amber Gold) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FBBF24]">
                  <Sparkles className="h-3.5 w-3.5 text-[#FBBF24]" />
                  {activeSpecies.name}黄金时段
                </span>
                {activeSpecies.goldenWindows.slice(0, 2).map((w, i) => (
                  <span
                    key={`${w.start}-${i}`}
                    className="rounded-full border border-amber-400/45 bg-amber-400/18 px-2.5 py-0.5 text-[11px] font-bold text-[#FDE68A] tabular-nums"
                  >
                    ✦ {w.start}–{w.end}
                  </span>
                ))}
              </div>

              {/* Practical One-Sentence Fishing Advice */}
              <div className="rounded-xl border border-sky-400/20 bg-[#0D1E36]/85 px-3 py-2.5 text-xs leading-relaxed text-slate-100">
                <p>{activeSpecies.reason}</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-sky-400/15 pt-1.5 text-[11px] text-sky-300">
                  <span className="truncate">饵料：{activeSpecies.bait}</span>
                  <button
                    type="button"
                    onClick={onJumpToFishing}
                    className="inline-flex shrink-0 items-center font-bold text-[#38BDF8] hover:text-white"
                  >
                    逐小时鱼情
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center self-center sm:self-auto">
              <ScoreArcGauge
                score={activeDisplayScore}
                ratingLabel={activeDisplayRating.ratingLabel}
                speciesName={activeSpecies.name}
                speciesImage={activeSpecies.image}
              />
              <div className="mt-0.5 text-center">
                <div className="text-[10.5px] font-bold text-sky-200 tabular-nums">
                  {isToday ? `当前 ${nowHourStr} 实时指数` : '全天综合指数'}
                </div>
                <div className="mt-0.5 text-[10px] font-semibold text-sky-300/90 tabular-nums">
                  {isToday ? '今日' : ''}均分 {activeSpecies.dayAvgScore} · 峰值 {activeSpecies.peakScore}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Middle: Horizontally Swipeable 5 Live Instrument Cards */}
      <section aria-label="实况气象仪表">
        <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-0.5 sm:grid sm:grid-cols-5 sm:overflow-visible">
          {/* Card 1: Current Weather */}
          <div className="flex w-[128px] shrink-0 flex-col items-center justify-between rounded-2xl border border-sky-400/20 bg-[#132946] px-3 py-3 text-center shadow-[0_4px_16px_rgba(2,8,20,0.28)] sm:w-auto">
            <span className="text-[11px] font-bold text-sky-300">当前天气</span>
            <div className="my-1">
              <WeatherIcon icon={weather.icon} condition={weather.condition} size={40} />
            </div>
            <div>
              <div className="text-xs font-extrabold text-white">
                {weather.condition.replace(/（离线参考）/, '')}
              </div>
              <div className="text-[10.5px] text-slate-300 tabular-nums">
                体感 {weather.feelsLike.toFixed(1)}°C
              </div>
            </div>
          </div>

          {/* Card 2: Temperature Arc Gauge */}
          <div className="flex w-[128px] shrink-0 flex-col items-center justify-between rounded-2xl border border-sky-400/20 bg-[#132946] px-2.5 py-3 text-center shadow-[0_4px_16px_rgba(2,8,20,0.28)] sm:w-auto">
            <span className="text-[11px] font-bold text-sky-300">实况气温</span>
            <MiniArcGauge
              ratio={(weather.temp + 5) / 45}
              accentColor="#38BDF8"
              valueText={weather.temp.toFixed(1)}
              unit="°C"
              subText={`${minTemp.toFixed(0)}° ~ ${maxTemp.toFixed(0)}°`}
            />
          </div>

          {/* Card 3: Mini Wind Direction Compass */}
          <div className="flex w-[128px] shrink-0 flex-col items-center justify-between rounded-2xl border border-sky-400/20 bg-[#132946] px-2.5 py-3 text-center shadow-[0_4px_16px_rgba(2,8,20,0.28)] sm:w-auto">
            <span className="text-[11px] font-bold text-sky-300">风向罗盘</span>
            <MiniWindCompass deg={windDeg} windDir={weather.windDir} windScale={weather.windScale} />
          </div>

          {/* Card 4: Pressure Arc Gauge */}
          <div className="flex w-[128px] shrink-0 flex-col items-center justify-between rounded-2xl border border-sky-400/20 bg-[#132946] px-2.5 py-3 text-center shadow-[0_4px_16px_rgba(2,8,20,0.28)] sm:w-auto">
            <span className="text-[11px] font-bold text-sky-300">大气压强</span>
            <MiniArcGauge
              ratio={(weather.pressureHpa - 990) / 50}
              accentColor="#22D3EE"
              valueText={String(Math.round(weather.pressureHpa))}
              unit="hPa"
              subText={`24h ${weather.pressureChange24h >= 0 ? `▲+${weather.pressureChange24h}` : `▼${weather.pressureChange24h}`}`}
            />
          </div>

          {/* Card 5: Sea Water Temp & Humidity */}
          <div className="flex w-[132px] shrink-0 flex-col justify-between rounded-2xl border border-cyan-400/30 bg-gradient-to-b from-[#16365C] to-[#132946] px-3 py-3 shadow-[0_4px_16px_rgba(2,8,20,0.28)] sm:w-auto">
            <span className="text-center text-[11px] font-bold text-cyan-300">海温与湿度</span>
            <div className="mt-1 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 text-[10.5px] text-sky-300">
                  <Waves className="h-3 w-3 text-cyan-300" />
                  海温
                </span>
                <span className="font-extrabold text-[#38BDF8] tabular-nums">
                  {marine.waterTempC.toFixed(1)}°C
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 text-[10.5px] text-sky-300">
                  <Droplets className="h-3 w-3 text-sky-300" />
                  湿度
                </span>
                <span className="font-bold text-white tabular-nums">
                  {Math.round(weather.humidity)}%
                </span>
              </div>
              <div className="text-center text-[10.5px] text-slate-300 tabular-nums">
                能见度 {weather.visibilityKm.toFixed(0)}km
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Next-2-Hour Rain Notice Single-Line Bar */}
      <div className="flex items-center gap-2 rounded-2xl border border-sky-400/30 bg-[#153154] px-3.5 py-2.5 text-xs font-semibold text-sky-100">
        <CloudRain className="h-4 w-4 shrink-0 text-[#38BDF8]" />
        <span className="truncate">{rainNotice}</span>
      </div>

      {/* Core Feature: Smooth Horizontally Scrollable 7-Day (168h) Weather Detail Matrix */}
      <HourlyWeatherMatrix
        hourlyDetail7d={hourlyDetail7d}
        date={meta.date}
        sunrise={astro.sunrise}
        sunset={astro.sunset}
      />

      {/* Bottom Compact Astronomy Row: Moon Phase Card + Sun Day/Night Semicircle */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {/* Realistic Moon Phase Card (fused into deep midnight sky) */}
        <section className="rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#122645] via-[#0E203B] to-[#0A182E] p-4 shadow-[0_6px_22px_rgba(2,8,20,0.38)]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-indigo-500/25 text-indigo-300 ring-1 ring-indigo-400/35">
                <Moon className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-white">月相与潮汐引力</h2>
                <p className="text-[11px] text-sky-300">{astro.lunarDate}</p>
              </div>
            </div>
            <span className="rounded-full border border-indigo-400/40 bg-indigo-500/25 px-2.5 py-0.5 text-xs font-bold text-indigo-200">
              {weather.moonPhase}
            </span>
          </div>

          <div className="mt-3.5 flex items-center gap-4">
            <RealisticMoonDisc
              moonAgeDays={astro.moonAgeDays}
              illuminationPct={astro.moonIlluminationPct}
            />
            <div className="min-w-0 flex-1">
              <svg viewBox="0 0 220 58" className="w-full" aria-label="月出月落轨迹">
                <line x1="10" y1="40" x2="210" y2="40" stroke="#38BDF8" strokeOpacity="0.25" strokeWidth="1.2" />
                <path
                  d="M 30 40 Q 110 -4 190 40"
                  fill="none"
                  stroke="#A5B4FC"
                  strokeWidth="1.8"
                  strokeDasharray="4 4"
                />
                <circle cx="30" cy="40" r="3.2" fill="#A5B4FC" />
                <circle cx="190" cy="40" r="3.2" fill="#94A3B8" />
                <text x="30" y="54" textAnchor="middle" fill="#F1F5F9" fontSize="9.5" fontWeight="600">
                  月出 {astro.moonrise}
                </text>
                <text x="190" y="54" textAnchor="middle" fill="#F1F5F9" fontSize="9.5" fontWeight="600">
                  月落 {astro.moonset}
                </text>
              </svg>
              <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[10.5px]">
                <div className="rounded-lg bg-[#091629] py-1.5 ring-1 ring-sky-400/15">
                  <div className="text-[9.5px] text-sky-300">地月距</div>
                  <div className="font-bold text-white tabular-nums">
                    {(astro.moonDistanceKm / 10000).toFixed(1)}万km
                  </div>
                </div>
                <div className="rounded-lg bg-[#091629] py-1.5 ring-1 ring-sky-400/15">
                  <div className="text-[9.5px] text-sky-300">照明</div>
                  <div className="font-bold text-[#38BDF8] tabular-nums">
                    {Math.round(astro.moonIlluminationPct)}%
                  </div>
                </div>
                <div className="rounded-lg bg-[#091629] py-1.5 ring-1 ring-sky-400/15">
                  <div className="text-[9.5px] text-sky-300">月龄</div>
                  <div className="font-bold text-white tabular-nums">
                    {astro.moonAgeDays.toFixed(1)}天
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Sun Day/Night Semicircle Arc Card */}
        <section className="rounded-2xl border border-sky-400/20 bg-[#132946] p-4 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-amber-500/20 text-[#FBBF24] ring-1 ring-amber-400/35">
                <Sun className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-extrabold text-white">太阳昼夜弧线</h2>
            </div>
            <div className="flex items-center gap-1 text-[10.5px]">
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-bold text-[#FDE68A]">
                昼 {formatDurationHM(astro.daylightMinutes)}
              </span>
              <span className="rounded-full bg-slate-700/80 px-2 py-0.5 font-bold text-slate-200">
                夜 {formatDurationHM(astro.nightMinutes)}
              </span>
            </div>
          </div>

          <svg viewBox="0 0 320 146" className="mt-1 w-full" role="img" aria-label="太阳昼夜半圆弧线图">
            <defs>
              <linearGradient id={`wDay-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#FBBF24" stopOpacity="0.03" />
              </linearGradient>
              <linearGradient id={`wNight-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#081426" stopOpacity="0.1" />
                <stop offset="100%" stopColor="#081426" stopOpacity="0.55" />
              </linearGradient>
            </defs>
            <line x1="18" y1="78" x2="302" y2="78" stroke="#93C5FD" strokeOpacity="0.35" strokeWidth="1.2" strokeDasharray="4 4" />
            <path d="M 62 78 A 98 54 0 0 1 258 78 Z" fill={`url(#wDay-${uid})`} />
            <path d="M 62 78 A 98 54 0 0 1 258 78" fill="none" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" />
            <path d="M 258 78 A 98 36 0 0 1 62 78 Z" fill={`url(#wNight-${uid})`} />
            <path
              d="M 258 78 A 98 36 0 0 1 62 78"
              fill="none"
              stroke="#60A5FA"
              strokeOpacity="0.7"
              strokeWidth="2.2"
              strokeDasharray="4 3"
              strokeLinecap="round"
            />
            <circle cx="160" cy="24" r="3.8" fill="#FBBF24" stroke="#FFFFFF" strokeWidth="1.4" />
            <text x="160" y="13" textAnchor="middle" fill="#FDE68A" fontSize="10" fontWeight="700">
              正午 {astro.solarNoon}
            </text>
            <circle cx="62" cy="78" r="4.2" fill="#FBBF24" stroke="#FFFFFF" strokeWidth="1.5" />
            <text x="62" y="66" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">
              日出 {astro.sunrise}
            </text>
            <circle cx="258" cy="78" r="4.2" fill="#FB923C" stroke="#FFFFFF" strokeWidth="1.5" />
            <text x="258" y="66" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">
              日落 {astro.sunset}
            </text>
            <text x="52" y="96" textAnchor="middle" fill="#93C5FD" fontSize="9.5" fontWeight="600">
              黎明 {astro.dawn}
            </text>
            <text x="268" y="96" textAnchor="middle" fill="#93C5FD" fontSize="9.5" fontWeight="600">
              黄昏 {astro.dusk}
            </text>
            {sunDot && (
              <g>
                <circle cx={sunDot.x} cy={sunDot.y} r="8" fill={sunDot.isDay ? '#FBBF24' : '#38BDF8'} fillOpacity="0.3" />
                <circle
                  cx={sunDot.x}
                  cy={sunDot.y}
                  r="4.2"
                  fill={sunDot.isDay ? '#FBBF24' : '#38BDF8'}
                  stroke="#FFFFFF"
                  strokeWidth="1.6"
                />
              </g>
            )}
          </svg>
        </section>
      </div>
    </div>
  );
}
