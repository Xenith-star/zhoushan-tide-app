import { useMemo, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  Sparkles,
  Sunrise,
  Sunset,
  Table2,
} from 'lucide-react';
import type {
  DashboardResponse,
  FishingMethodTab,
  GoldenWindow,
  SpeciesFactorBreakdown,
} from '../../types/api';
import {
  FISHING_METHOD_TABS,
  METHOD_SPECIES_IDS,
} from '../../services/constants';
import { useBeijingNow } from '../../hooks/useBeijingNow';
import {
  ensureAstronomy,
  ensureHourlyDetail,
  ensureSpeciesForecast,
  scoreToSpeciesRating,
  type EnrichedSpeciesForecastItem,
} from '../../services/derive';
import { getSpeciesRatingTheme, SafetyRedlineBanner } from '../ui/Badges';
import { FishMiniIcon, WeatherIcon } from '../ui/WeatherIcon';

interface FishingPageProps {
  dashboard: DashboardResponse;
  selectedMethod: FishingMethodTab;
  selectedSpeciesId: string;
  onSelectMethod: (method: FishingMethodTab) => void;
  onSelectSpecies: (speciesId: string, method?: FishingMethodTab) => void;
}

const BAR_TICKS = [0, 4, 8, 12, 16, 20, 23];

const FACTOR_META: Array<{
  key: keyof SpeciesFactorBreakdown;
  label: string;
  barClass: string;
  textClass: string;
}> = [
  { key: 'pressure', label: '气压趋势', barClass: 'bg-[#38BDF8]', textClass: 'text-[#7DD3FC]' },
  { key: 'temp', label: '水温温差', barClass: 'bg-[#22D3EE]', textClass: 'text-[#67E8F9]' },
  { key: 'oxygen', label: '溶氧量', barClass: 'bg-[#34D399]', textClass: 'text-[#6EE7B7]' },
  { key: 'tideFlow', label: '潮流转流', barClass: 'bg-[#60A5FA]', textClass: 'text-[#93C5FD]' },
  { key: 'solunar', label: 'Solunar日月', barClass: 'bg-[#FBBF24]', textClass: 'text-[#FDE68A]' },
  { key: 'wind', label: '风力风向', barClass: 'bg-[#4ADE80]', textClass: 'text-[#86EFAC]' },
];

function isHourInWindows(hourIdx: number, windows: GoldenWindow[]): boolean {
  return windows.some((w) => {
    const startH = parseInt(w.start.slice(0, 2), 10);
    const endH = parseInt(w.end.slice(0, 2), 10);
    if (Number.isNaN(startH) || Number.isNaN(endH)) return false;
    return hourIdx >= startH && hourIdx <= endH;
  });
}

function getComfortTagStyle(comfort: string): string {
  if (comfort === '很冷') return 'bg-blue-500/25 text-blue-200 border border-blue-400/35';
  if (comfort === '偏冷') return 'bg-sky-500/25 text-sky-200 border border-sky-400/35';
  if (comfort === '凉爽') return 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/35';
  if (comfort === '舒适') return 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/35';
  return 'bg-amber-500/25 text-amber-200 border border-amber-400/35';
}

function getWindCapsuleStyle(scale: number): string {
  if (scale >= 6) return 'bg-red-500/25 text-[#FCA5A5] border-red-400/45';
  if (scale >= 5) return 'bg-amber-500/25 text-[#FDE68A] border-amber-400/45';
  if (scale >= 4) return 'bg-sky-500/25 text-sky-200 border-sky-400/40';
  return 'bg-emerald-500/20 text-[#6EE7B7] border-emerald-400/40';
}

function SpeciesCompareCard({
  species,
  selected,
  isToday,
  highlightHour,
  expanded,
  onSelect,
  onToggleExpand,
}: {
  species: EnrichedSpeciesForecastItem;
  selected: boolean;
  isToday: boolean;
  highlightHour: number | null;
  expanded: boolean;
  onSelect: () => void;
  onToggleExpand: () => void;
}) {
  const displayScore =
    isToday && highlightHour !== null
      ? (species.hourlyScores[highlightHour] ?? species.currentHourScore ?? species.score)
      : species.score;
  const rating = scoreToSpeciesRating(displayScore, displayScore <= 20);
  const theme = getSpeciesRatingTheme(rating.ratingLabel, displayScore);
  const scoreLabel =
    isToday && highlightHour !== null
      ? `当前 ${String(highlightHour).padStart(2, '0')}:00`
      : '全天综合';

  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-[#132946] p-4 shadow-[0_6px_22px_rgba(2,8,20,0.35)] transition ${
        selected
          ? 'border-sky-400 ring-1 ring-sky-400/50'
          : 'border-sky-400/20 hover:border-sky-400/45'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onSelect}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <div className="flex h-14 w-24 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-white to-sky-100 p-1.5 ring-1 ring-sky-300/40 shadow-sm">
            <img
              src={species.image}
              alt={`${species.name}图鉴`}
              className="max-h-12 w-full object-contain"
              loading="lazy"
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="truncate text-base font-extrabold text-white">{species.name}</h3>
              <span className="rounded bg-[#0D1E36] px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                {species.methods.join(' / ')}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${theme.pill}`}>
                {rating.ratingLabel}
              </span>
              {selected && (
                <span className="text-[10px] font-bold text-[#38BDF8]">当前选中</span>
              )}
            </div>
          </div>
        </button>

        <div className="shrink-0 text-right">
          <div className={`text-3xl font-black leading-none tabular-nums ${theme.text}`}>
            {displayScore}
          </div>
          <div className="mt-1 text-[10px] font-semibold text-sky-200 tabular-nums">{scoreLabel}</div>
          <div className="mt-0.5 text-[9.5px] text-sky-300/90 tabular-nums">
            均{species.dayAvgScore} · 峰{species.peakScore}
          </div>
        </div>
      </div>

      {/* 24h Mini Rounded Bar Chart */}
      <div className="mt-3">
        <div className="flex h-12 items-end gap-[3px]">
          {species.hourlyScores.slice(0, 24).map((val, h) => {
            const pct = Math.max(12, Math.min(100, val));
            const r = scoreToSpeciesRating(val, val <= 20);
            const bv = getSpeciesRatingTheme(r.ratingLabel, val);
            const isNow = highlightHour === h;
            return (
              <div
                key={h}
                className="flex h-full flex-1 flex-col items-center justify-end"
                title={`${String(h).padStart(2, '0')}:00 · ${val}分`}
              >
                <div
                  className={`w-full rounded-t-full ${bv.bar} ${
                    isNow ? 'ring-2 ring-white/80' : ''
                  }`}
                  style={{ height: `${pct}%` }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex items-center justify-between text-[10px] text-sky-300 tabular-nums">
          {BAR_TICKS.map((t) => (
            <span key={t}>{String(t).padStart(2, '0')}</span>
          ))}
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-sky-400/15 pt-2">
        <span className="truncate text-[11px] text-slate-200">水层：{species.depth}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onSelect}
            className="min-h-[36px] rounded-lg bg-sky-500/20 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/35 hover:text-white"
          >
            看逐小时表
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            className="inline-flex min-h-[36px] items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/15"
          >
            <span>{expanded ? '收起' : '攻略'}</span>
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-2 space-y-1.5 rounded-xl border border-sky-400/20 bg-[#0D1E36] p-3 text-xs leading-relaxed text-slate-100">
          <div>
            <strong className="text-sky-300">推荐饵料：</strong>
            {species.bait}
          </div>
          <div>
            <strong className="text-sky-300">作钓策略：</strong>
            {species.reason}
          </div>
          <div className="border-t border-sky-400/15 pt-1.5 text-[11px] text-sky-200">
            <strong className="text-[#38BDF8]">算法说明：</strong>
            {species.algorithmNote}
          </div>
        </div>
      )}
    </article>
  );
}

export function FishingPage({
  dashboard,
  selectedMethod,
  selectedSpeciesId,
  onSelectMethod,
  onSelectSpecies,
}: FishingPageProps) {
  const { fishing, meta } = dashboard;
  const [showCompareGallery, setShowCompareGallery] = useState(false);
  const [showFactors, setShowFactors] = useState(false);
  const [expandedCompareId, setExpandedCompareId] = useState<string | null>(null);

  const allSpecies = useMemo(() => ensureSpeciesForecast(dashboard), [dashboard]);
  const hourlyDetail = useMemo(() => ensureHourlyDetail(dashboard), [dashboard]);
  const astro = useMemo(() => ensureAstronomy(dashboard), [dashboard]);

  const methodIds = METHOD_SPECIES_IDS[selectedMethod] ?? METHOD_SPECIES_IDS['全部'];
  const visibleSpecies = useMemo(() => {
    const idOrder = new Map(methodIds.map((id, i) => [id, i]));
    return allSpecies
      .filter((s) => idOrder.has(s.id))
      .sort((a, b) => (idOrder.get(a.id) ?? 99) - (idOrder.get(b.id) ?? 99));
  }, [allSpecies, methodIds]);

  const activeSpecies = useMemo(
    () =>
      allSpecies.find((s) => s.id === selectedSpeciesId) ??
      visibleSpecies[0] ??
      allSpecies[0],
    [allSpecies, visibleSpecies, selectedSpeciesId]
  );

  const nowParts = useBeijingNow();
  const isToday = meta.date === nowParts.dateStr;
  const highlightHour = isToday ? nowParts.hour : null;
  const nowHourStr = `${String(nowParts.hour).padStart(2, '0')}:00`;
  const sunriseHour = parseInt((astro.sunrise || '06:30').slice(0, 2), 10);
  const sunsetHour = parseInt((astro.sunset || '17:30').slice(0, 2), 10);

  const activeDisplayScore = activeSpecies
    ? isToday
      ? (activeSpecies.hourlyScores[nowParts.hour] ??
        activeSpecies.currentHourScore ??
        activeSpecies.score)
      : activeSpecies.score
    : 75;
  const activeRating = scoreToSpeciesRating(activeDisplayScore, activeDisplayScore <= 20);
  const activeTheme = getSpeciesRatingTheme(activeRating.ratingLabel, activeDisplayScore);
  const showSeaSafetyBanner =
    fishing.safetyAlert && activeSpecies && activeSpecies.category === '海钓';

  return (
    <div className="space-y-3.5">
      {showSeaSafetyBanner && <SafetyRedlineBanner reasons={fishing.safetyReasons} compact />}

      {/* Top Selector Card: Method Tabs + Species Horizontal Capsule Strip (Crucian Carp #1!) */}
      <section className="rounded-2xl border border-sky-400/20 bg-[#132946] p-3 shadow-[0_6px_22px_rgba(2,8,20,0.35)] sm:p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-sky-400/20 bg-[#0D1E36] p-1">
            {FISHING_METHOD_TABS.map((tab) => {
              const active = selectedMethod === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => onSelectMethod(tab)}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                    active
                      ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-xs'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowCompareGallery((v) => !v)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              showCompareGallery
                ? 'border-sky-300 bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                : 'border-sky-400/40 bg-sky-500/20 text-sky-200 hover:bg-sky-500/35 hover:text-white'
            }`}
          >
            {showCompareGallery ? (
              <>
                <Table2 className="h-3.5 w-3.5" />
                返回逐小时表
              </>
            ) : (
              <>
                <LayoutGrid className="h-3.5 w-3.5" />
                9 鱼种图鉴
              </>
            )}
          </button>
        </div>

        {/* Horizontal Species Capsule Switcher (Crucian Carp #1, live score aligned!) */}
        <div className="scrollbar-thin mt-3 flex gap-2 overflow-x-auto pb-1">
          {visibleSpecies.map((sp) => {
            const active = sp.id === activeSpecies?.id;
            const spScore = isToday
              ? (sp.hourlyScores[nowParts.hour] ?? sp.currentHourScore ?? sp.score)
              : sp.score;
            const spRating = scoreToSpeciesRating(spScore, spScore <= 20);
            const sv = getSpeciesRatingTheme(spRating.ratingLabel, spScore);
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => {
                  onSelectSpecies(sp.id);
                  if (showCompareGallery) setShowCompareGallery(false);
                }}
                className={`flex min-h-[48px] shrink-0 items-center gap-2 rounded-2xl border px-3 py-1.5 transition active:scale-[0.98] ${
                  active
                    ? 'border-sky-300 bg-gradient-to-r from-sky-500 to-cyan-600 text-white shadow-[0_4px_14px_rgba(14,165,233,0.4)]'
                    : 'border-sky-400/20 bg-[#0D1E36] text-slate-100 hover:border-sky-400/50 hover:bg-[#173357]'
                }`}
              >
                <div className="flex h-8 w-12 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-white to-sky-100 p-1 ring-1 ring-sky-300/40 shadow-2xs">
                  <img src={sp.image} alt={sp.name} className="max-h-6 w-full object-contain" />
                </div>
                <div className="text-left">
                  <div className="text-xs font-extrabold leading-tight">{sp.name}</div>
                  <div
                    className={`mt-0.5 text-[10px] font-bold leading-none tabular-nums ${
                      active ? 'text-sky-100' : sv.text
                    }`}
                  >
                    {spScore}分 · {spRating.ratingLabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Species Quick Strategy Banner + 6-Dimension Scientific Algorithm Breakdown */}
      {activeSpecies && !showCompareGallery && (
        <section className="rounded-2xl border border-sky-400/25 bg-gradient-to-r from-[#163254] via-[#132946] to-[#102542] p-3.5 shadow-[0_6px_22px_rgba(2,8,20,0.38)] sm:p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-15 w-24 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-white to-sky-100 p-1.5 ring-1 ring-sky-300/45 shadow-sm sm:h-16 sm:w-28">
                <img
                  src={activeSpecies.image}
                  alt={`${activeSpecies.name}高清图鉴`}
                  className="max-h-13 w-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-base font-extrabold text-white">{activeSpecies.name}</h2>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${activeTheme.pill}`}
                  >
                    {activeRating.ratingLabel}
                  </span>
                  <span className="rounded-full bg-[#0D1E36] px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                    {activeSpecies.methods.join(' / ')}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#FBBF24]">
                    <Sparkles className="h-3.5 w-3.5 text-[#FBBF24]" />
                    最佳窗口
                  </span>
                  {activeSpecies.goldenWindows.map((w, idx) => (
                    <span
                      key={`${w.start}-${idx}`}
                      className="rounded-full border border-amber-400/45 bg-amber-400/18 px-2 py-0.5 text-[10.5px] font-bold text-[#FDE68A] tabular-nums"
                    >
                      ✦ {w.start}–{w.end} ({w.peakScore}分)
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-sky-400/20 pt-2.5 sm:flex-col sm:items-end sm:gap-1 sm:border-t-0 sm:pt-0">
              <div className="flex flex-col sm:items-end">
                <span className="text-[10.5px] font-bold text-sky-200 tabular-nums">
                  {isToday ? `当前 ${nowHourStr} 实时指数` : '全天综合指数'}
                </span>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className={`text-4xl font-black leading-none tabular-nums ${activeTheme.text}`}>
                    {activeDisplayScore}
                  </span>
                  <span className="text-xs font-semibold text-sky-300">/100</span>
                </div>
              </div>

              <div className="flex flex-col items-end">
                <div className="inline-flex items-center gap-0.5">
                  {[0, 1, 2].map((i) => (
                    <FishMiniIcon
                      key={i}
                      size={16}
                      danger={activeTheme.danger}
                      color={activeTheme.fishColor}
                      active={i < activeRating.fishIcons}
                    />
                  ))}
                </div>
                <span className="mt-1 rounded-full bg-[#0D1E36] px-2 py-0.5 text-[10px] font-semibold text-sky-300 tabular-nums">
                  {isToday ? '今日' : ''}均分 {activeSpecies.dayAvgScore} · 峰值 {activeSpecies.peakScore}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-sky-400/20 bg-[#0D1E36] px-3 py-2.5 text-xs text-slate-100 sm:grid-cols-2">
            <div>
              <span className="font-bold text-sky-300">推荐饵料：</span>
              <span>{activeSpecies.bait}</span>
            </div>
            <div>
              <span className="font-bold text-sky-300">推荐水层：</span>
              <span>{activeSpecies.depth}</span>
            </div>
            <div className="border-t border-sky-400/15 pt-1.5 leading-relaxed sm:col-span-2">
              <span className="font-bold text-sky-300">实操攻略：</span>
              <span>{activeSpecies.reason}</span>
            </div>
          </div>

          {/* Expandable 6-Dimension Scientific Algorithm Factor Breakdown */}
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => setShowFactors((v) => !v)}
              aria-expanded={showFactors}
              className="flex min-h-[42px] w-full items-center justify-between rounded-xl border border-sky-400/30 bg-[#0D1E36]/90 px-3 py-2 text-xs font-bold text-sky-200 transition hover:border-sky-400/55 hover:bg-sky-500/15 hover:text-white"
            >
              <span className="inline-flex items-center gap-1.5">
                <BarChart3 className="h-4 w-4 text-[#38BDF8]" />
                <span>算法依据 · 6 维因子拆解（{activeSpecies.name}）</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#38BDF8]">
                {showFactors ? '收起' : '展开详情'}
                {showFactors ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </span>
            </button>

            {showFactors && (
              <div className="mt-2 rounded-xl border border-sky-400/25 bg-[#0A182D] p-3.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {FACTOR_META.map((item) => {
                    const val = activeSpecies.factorBreakdown[item.key] ?? 70;
                    const barColor =
                      val <= 37
                        ? 'bg-[#EF4444]'
                        : val >= 80
                          ? 'bg-[#22C55E]'
                          : val >= 68
                            ? 'bg-[#FACC15]'
                            : val >= 52
                              ? 'bg-[#F97316]'
                              : 'bg-[#EA580C]';
                    const valTextColor =
                      val <= 37
                        ? 'text-[#F87171]'
                        : val >= 80
                          ? 'text-[#4ADE80]'
                          : val >= 68
                            ? 'text-[#FDE047]'
                            : val >= 52
                              ? 'text-[#FB923C]'
                              : 'text-[#FF7A59]';
                    return (
                      <div key={item.key} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-200">{item.label}</span>
                          <span className={`font-extrabold tabular-nums ${valTextColor}`}>
                            {val} / 100
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#152E4F]">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                            style={{ width: `${Math.max(8, Math.min(100, val))}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-3 border-t border-sky-400/15 pt-2.5 text-[11px] leading-relaxed text-sky-200">
                  <strong className="text-white">模型解说：</strong>
                  {activeSpecies.algorithmNote}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Main Content: 9-Species Comparison Gallery OR 375px-Polished Linked 24h Table */}
      {showCompareGallery ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-sm font-extrabold text-white">
              全部 9 种目标鱼对比图鉴（点击任意鱼种查看逐小时鱼情表）
            </h2>
            <span className="text-[11px] font-semibold text-sky-300">鲫鱼默认第 1</span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {allSpecies.map((sp) => (
              <SpeciesCompareCard
                key={sp.id}
                species={sp}
                selected={sp.id === activeSpecies?.id}
                isToday={isToday}
                highlightHour={highlightHour}
                expanded={expandedCompareId === sp.id}
                onSelect={() => {
                  onSelectSpecies(sp.id);
                  setShowCompareGallery(false);
                }}
                onToggleExpand={() =>
                  setExpandedCompareId((curr) => (curr === sp.id ? null : sp.id))
                }
              />
            ))}
          </div>
        </div>
      ) : (
        activeSpecies && (
          <section className="overflow-hidden rounded-2xl border border-sky-400/20 bg-[#132946] shadow-[0_6px_22px_rgba(2,8,20,0.38)]">
            {/* Dynamic Title + Red -> Orange -> Yellow -> Green Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/20 px-3.5 py-3 sm:px-4">
              <div>
                <h2 className="text-sm font-extrabold text-white sm:text-[15px]">
                  {selectedMethod} · {activeSpecies.name}逐小时钓鱼指数
                </h2>
                <p className="text-[11px] text-sky-300">
                  左右轻滑查看完整气象水氧 · 左侧时间与右侧红橙黄绿指数固定可见
                </p>
              </div>

              <div className="flex items-center gap-1.5 text-[10.5px] font-bold">
                <span className="text-[#F87171]">谨慎</span>
                <span
                  className="h-2 w-20 rounded-full"
                  style={{
                    background:
                      'linear-gradient(90deg, #EF4444 0%, #F97316 33%, #FACC15 66%, #22C55E 100%)',
                  }}
                />
                <span className="text-[#4ADE80]">爆护</span>
              </div>
            </div>

            {/* 375px Narrow-Screen Polished 8-Column Table (Sticky Left Time + Sticky Right Fishing Index!) */}
            <div className="scrollbar-thin overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left text-[11px] sm:text-xs">
                <thead>
                  <tr className="border-b border-sky-400/20 bg-[#0E213A] text-[10.5px] font-bold text-sky-300 sm:text-[11px]">
                    <th className="sticky left-0 z-20 bg-[#0E213A] px-2 py-2.5 shadow-[4px_0_10px_-5px_rgba(2,8,20,0.75)] sm:px-3">
                      时间
                    </th>
                    <th className="px-1.5 py-2.5 text-center sm:px-2">天气</th>
                    <th className="px-1.5 py-2.5 sm:px-2">气温</th>
                    <th className="px-1.5 py-2.5 sm:px-2">气压</th>
                    <th className="px-1.5 py-2.5 sm:px-2">风速</th>
                    <th className="px-1.5 py-2.5 sm:px-2">水温</th>
                    <th className="px-1.5 py-2.5 sm:px-2">水氧</th>
                    <th className="sticky right-0 z-20 bg-[#0E213A] px-2 py-2.5 text-right text-white shadow-[-4px_0_10px_-5px_rgba(2,8,20,0.75)] sm:px-3">
                      指数({activeSpecies.name})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sky-400/15">
                  {hourlyDetail.map((row, h) => {
                    const hourScore = activeSpecies.hourlyScores[h] ?? activeSpecies.score;
                    const blocked = hourScore <= 20;
                    const rating = scoreToSpeciesRating(hourScore, blocked);
                    const visual = getSpeciesRatingTheme(rating.ratingLabel, hourScore);
                    const isGolden =
                      !blocked && isHourInWindows(h, activeSpecies.goldenWindows);
                    const isNow = highlightHour === h;
                    const isSunrise = h === sunriseHour;
                    const isSunset = h === sunsetHour;

                    const stickyBg = isNow
                      ? 'bg-[#184070]'
                      : isGolden
                        ? 'bg-[#1F344C]'
                        : h % 2 === 1
                          ? 'bg-[#10243E]'
                          : 'bg-[#132946]';

                    return (
                      <tr
                        key={row.hour}
                        onClick={() => setShowFactors(true)}
                        className={`cursor-pointer transition-colors ${
                          isNow
                            ? 'bg-sky-500/28'
                            : isGolden
                              ? 'bg-amber-400/10'
                              : h % 2 === 1
                                ? 'bg-[#10243E]'
                                : 'bg-[#132946]'
                        }`}
                      >
                        {/* 1. Sticky Left Time + Prominent 当前 Highlight + Golden Window */}
                        <td
                          className={`sticky left-0 z-10 px-2 py-2 font-bold whitespace-nowrap shadow-[4px_0_10px_-5px_rgba(2,8,20,0.7)] tabular-nums sm:px-3 ${stickyBg} ${
                            isNow ? 'border-l-[3px] border-l-[#38BDF8] text-white' : 'text-white'
                          }`}
                        >
                          <div className="flex items-center gap-1">
                            <span>{row.hour}</span>
                            {isNow && (
                              <span className="rounded-md bg-gradient-to-r from-sky-400 to-cyan-500 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white shadow-2xs">
                                当前
                              </span>
                            )}
                            {isSunrise && (
                              <span title={`日出 ${astro.sunrise}`} className="text-[#FBBF24]">
                                <Sunrise className="h-3 w-3" />
                              </span>
                            )}
                            {isSunset && (
                              <span title={`日落 ${astro.sunset}`} className="text-[#FB923C]">
                                <Sunset className="h-3 w-3" />
                              </span>
                            )}
                          </div>
                          {isGolden && (
                            <div className="mt-0.5 inline-block rounded-full bg-amber-400/25 px-1.5 py-0.5 text-[8.5px] font-extrabold leading-none text-[#FDE68A] ring-1 ring-amber-400/45">
                              ✦黄金
                            </div>
                          )}
                        </td>

                        {/* 2. Weather */}
                        <td className="px-1.5 py-2 text-center whitespace-nowrap sm:px-2">
                          <div className="inline-flex flex-col items-center">
                            <WeatherIcon icon={row.icon} condition={row.condition} size={18} />
                            <span className="text-[9.5px] text-slate-200">
                              {row.condition.slice(0, 2)}
                            </span>
                          </div>
                        </td>

                        {/* 3. Temp + Comfort Tag */}
                        <td className="px-1.5 py-2 whitespace-nowrap tabular-nums sm:px-2">
                          <div className="font-extrabold text-white">{row.temp.toFixed(1)}°</div>
                          <span
                            className={`mt-0.5 inline-block rounded px-1 py-0.5 text-[9px] font-bold leading-none ${getComfortTagStyle(
                              row.tempComfort
                            )}`}
                          >
                            {row.tempComfort}
                          </span>
                        </td>

                        {/* 4. Pressure + Green ▲ / Red ▼ Delta */}
                        <td className="px-1.5 py-2 whitespace-nowrap tabular-nums sm:px-2">
                          <div className="font-bold text-slate-100">
                            {Math.round(row.pressureHpa)}
                          </div>
                          <div className="text-[9.5px] font-bold">
                            {row.pressureDelta > 0 ? (
                              <span className="text-[#4ADE80]">▲+{row.pressureDelta.toFixed(1)}</span>
                            ) : row.pressureDelta < 0 ? (
                              <span className="text-[#F87171]">▼{row.pressureDelta.toFixed(1)}</span>
                            ) : (
                              <span className="text-slate-300">稳</span>
                            )}
                          </div>
                        </td>

                        {/* 5. Wind km/h + Colored Scale/Dir Capsule */}
                        <td className="px-1.5 py-2 whitespace-nowrap tabular-nums sm:px-2">
                          <div className="font-bold text-white">
                            {Math.round(row.windSpeedKmh)}
                            <span className="ml-0.5 text-[9px] font-normal text-sky-300">km/h</span>
                          </div>
                          <span
                            className={`mt-0.5 inline-block rounded-full border px-1.5 py-0.5 text-[9px] font-bold leading-none ${getWindCapsuleStyle(
                              row.windScale
                            )}`}
                          >
                            {row.windScale}级·{row.windDir.replace('风', '')}
                          </span>
                        </td>

                        {/* 6. Water Temp + Delta */}
                        <td className="px-1.5 py-2 whitespace-nowrap tabular-nums sm:px-2">
                          <div className="font-extrabold text-[#38BDF8]">{row.waterTempC.toFixed(1)}°</div>
                          <div className="text-[9.5px] text-slate-300">
                            {row.waterTempDelta > 0
                              ? `+${row.waterTempDelta.toFixed(1)}`
                              : row.waterTempDelta < 0
                                ? row.waterTempDelta.toFixed(1)
                                : '0.0'}
                          </div>
                        </td>

                        {/* 7. Dissolved Oxygen mg/L + Delta */}
                        <td className="px-1.5 py-2 whitespace-nowrap tabular-nums sm:px-2">
                          <div className="font-extrabold text-white">
                            {row.dissolvedOxygenMgL.toFixed(1)}
                          </div>
                          <div className="text-[9.5px] font-semibold">
                            {row.dissolvedOxygenDelta > 0.01 ? (
                              <span className="text-[#4ADE80]">
                                ↑+{row.dissolvedOxygenDelta.toFixed(2)}
                              </span>
                            ) : row.dissolvedOxygenDelta < -0.01 ? (
                              <span className="text-[#FBBF24]">
                                ↓{row.dissolvedOxygenDelta.toFixed(2)}
                              </span>
                            ) : (
                              <span className="text-slate-300">稳</span>
                            )}
                          </div>
                        </td>

                        {/* 8. Sticky Right Dynamic Species Fishing Index (有口 = Vibrant Green #4ADE80!) */}
                        <td
                          className={`sticky right-0 z-10 px-2 py-2 text-right whitespace-nowrap shadow-[-4px_0_10px_-5px_rgba(2,8,20,0.75)] sm:px-3 ${stickyBg}`}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <div className="flex flex-col items-end">
                              <span
                                className={`rounded-full border px-1.5 py-0.5 text-[9.5px] font-extrabold leading-none ${visual.pill}`}
                              >
                                {rating.ratingLabel}
                              </span>
                              <span className="mt-1 inline-flex items-center gap-0.5">
                                {[0, 1, 2].map((i) => (
                                  <FishMiniIcon
                                    key={i}
                                    size={11}
                                    danger={visual.danger}
                                    color={visual.fishColor}
                                    active={i < rating.fishIcons}
                                  />
                                ))}
                              </span>
                            </div>
                            <span
                              className={`min-w-[28px] text-right text-lg font-black leading-none tabular-nums sm:text-xl ${visual.text}`}
                            >
                              {hourScore}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      )}
    </div>
  );
}
