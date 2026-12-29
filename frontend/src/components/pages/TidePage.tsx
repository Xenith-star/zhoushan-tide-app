import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Minus,
  Radio,
  Settings,
} from 'lucide-react';
import type { DashboardResponse } from '../../types/api';
import { formatTimeAgoOrClock, getBeijingNowParts } from '../../services/constants';
import { useBeijingNow } from '../../hooks/useBeijingNow';
import { ensureHourlyDetail, ensureTideMultiDay } from '../../services/derive';
import { TideChart } from '../TideChart';
import { SafetyRedlineBanner } from '../ui/Badges';

interface TidePageProps {
  dashboard: DashboardResponse;
  onOpenSettings?: () => void;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}时 ${String(m).padStart(2, '0')}分 ${String(s).padStart(2, '0')}秒`;
  }
  return `${m}分 ${String(s).padStart(2, '0')}秒`;
}

function shortObservedClock(observedAt?: string): string {
  if (!observedAt) return '';
  const match = observedAt.match(/(\d{2}:\d{2})/);
  return match ? match[1] : observedAt;
}

export function TidePage({ dashboard, onOpenSettings }: TidePageProps) {
  const { tide, meta, fishing, disclaimer } = dashboard;
  const nowParts = useBeijingNow();
  const isToday = meta.date === nowParts.dateStr;
  const currentHour = nowParts.hour;

  const [showHourlyTable, setShowHourlyTable] = useState(false);
  const [liveCountdownSec, setLiveCountdownSec] = useState<number>(() =>
    Math.max(0, Math.round((tide.nextEvent?.countdownMinutes ?? 0) * 60))
  );

  const hourlyDetail = useMemo(() => ensureHourlyDetail(dashboard), [dashboard]);
  const multiDay = useMemo(() => ensureTideMultiDay(dashboard), [dashboard]);

  useEffect(() => {
    const computeRemainingSec = () => {
      if (!tide.nextEvent?.time || !isToday) {
        return Math.max(0, Math.round((tide.nextEvent?.countdownMinutes ?? 0) * 60));
      }
      const [hh, mm] = tide.nextEvent.time.split(':').map(Number);
      if (Number.isNaN(hh) || Number.isNaN(mm)) {
        return Math.max(0, Math.round((tide.nextEvent?.countdownMinutes ?? 0) * 60));
      }
      const now = getBeijingNowParts();
      const nowSec = now.hour * 3600 + now.minute * 60 + now.second;
      let targetSec = hh * 3600 + mm * 60;
      if (targetSec < nowSec && tide.nextEvent.countdownMinutes > 0) {
        targetSec += 86400;
      }
      return Math.max(0, targetSec - nowSec);
    };

    setLiveCountdownSec(computeRemainingSec());
    if (!isToday) return;

    const timer = window.setInterval(() => {
      setLiveCountdownSec(computeRemainingSec());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [tide.nextEvent, isToday]);

  const isRising = tide.trend === 'rising';
  const isFalling = tide.trend === 'falling';
  const isSpring = tide.tideType.includes('大潮') || tide.tideType.includes('活汛');

  const official = meta.sources.official;
  const calibration = tide.calibration;
  const isCalibrated = Boolean(calibration?.applied);
  const officialMeters =
    official?.available && official.realtimeWaterLevelCm !== null
      ? (official.realtimeWaterLevelCm / 100).toFixed(2)
      : null;
  const officialClock = shortObservedClock(calibration?.observedAt || official?.observedAt);
  const calibrationOffsetText =
    isCalibrated && typeof calibration?.offsetM === 'number'
      ? `${calibration.offsetM >= 0 ? '+' : ''}${calibration.offsetM.toFixed(2)}m`
      : null;

  return (
    <div className="space-y-3.5">
      {fishing.safetyAlert && <SafetyRedlineBanner reasons={fishing.safetyReasons} compact />}

      {/* Zhoushan Seascape Hero Tide Card with Official Measured Water Level Badge */}
      <section className="relative overflow-hidden rounded-2xl border border-sky-400/30 bg-[#132946] shadow-[0_8px_28px_rgba(2,8,20,0.45)]">
        <div className="relative min-h-[178px] sm:min-h-[192px]">
          <img
            src="/images/zhoushan-hero.png"
            alt="舟山海岛灯塔与海浪横幅"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right-bottom opacity-85 select-none"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#09182D]/95 via-[#0D213E]/82 to-[#0B1C34]/30" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#09182D]/95 via-[#09182D]/60 to-transparent" />

          <div className="relative z-10 flex flex-col justify-between p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold tracking-wide text-white">
                  {meta.stationName} · {isToday ? '实时潮位' : `${meta.date} 预报`}
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                    isSpring
                      ? 'border-sky-300/50 bg-sky-500/25 text-sky-100'
                      : 'border-emerald-300/50 bg-emerald-500/25 text-emerald-100'
                  }`}
                >
                  {tide.tideType}
                </span>
              </div>
              <span className="rounded-full border border-sky-300/35 bg-[#09182D]/80 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200 backdrop-blur-xs tabular-nums">
                今日潮差 <strong className="text-white">{tide.tidalRange.toFixed(2)}m</strong>
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-baseline gap-2">
              <span className="text-4xl font-black tracking-tight text-white tabular-nums drop-shadow-xs">
                {tide.currentHeight.toFixed(2)}
              </span>
              <span className="text-sm font-bold text-sky-200">{tide.unit || 'm'}</span>
              <span className="text-xs font-semibold text-sky-300 tabular-nums">
                ({Math.round(tide.currentHeight * 100)} cm)
              </span>
              <span
                className={`ml-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold shadow-sm ${
                  isRising
                    ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                    : isFalling
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-600 text-white'
                }`}
              >
                {isRising ? (
                  <ArrowUpRight className="h-3.5 w-3.5" />
                ) : isFalling ? (
                  <ArrowDownRight className="h-3.5 w-3.5" />
                ) : (
                  <Minus className="h-3.5 w-3.5" />
                )}
                {tide.trendLabel}
              </span>
            </div>

            {/* Official Zhoushan Pilot Station Real-Time Calibration Badge (single unified tide figure) */}
            <div className="mt-2.5">
              {isCalibrated ? (
                <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-[#6EE7B7] backdrop-blur-xs tabular-nums">
                  <Radio className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" />
                  <span>
                    已按舟山引航站 · {calibration?.portName || official?.portName || '高亭港区'}实测基准校准
                    {officialClock ? ` (${officialClock})` : ''}
                  </span>
                  {calibrationOffsetText && (
                    <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                      基准 {calibrationOffsetText}
                    </span>
                  )}
                </div>
              ) : official?.available && officialMeters ? (
                <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-[#6EE7B7] backdrop-blur-xs tabular-nums">
                  <Radio className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" />
                  <span>
                    引航站实测参照 · {official.portName || '高亭港区'} {officialMeters}m
                    {officialClock ? ` (${officialClock})` : ''}
                  </span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#09182D]/70 px-2.5 py-1 text-[10.5px] font-medium text-sky-200 backdrop-blur-xs">
                  <Radio className="h-3 w-3 shrink-0 text-sky-300" />
                  <span>舟山半日潮调和推算模型 · 舟山引航站实测水位暂未连通</span>
                </div>
              )}
            </div>

            {tide.nextEvent && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/35 bg-[#09182D]/85 px-3 py-2 backdrop-blur-md">
                <div className="flex items-center gap-1.5 text-xs">
                  <Clock className="h-3.5 w-3.5 text-[#38BDF8]" />
                  <span className="font-bold text-white">{tide.nextEvent.label}</span>
                  <span className="rounded-md bg-sky-500/25 px-1.5 py-0.5 font-extrabold text-sky-200 tabular-nums">
                    {tide.nextEvent.time} · {tide.nextEvent.height.toFixed(2)}m
                  </span>
                </div>
                <div className="text-xs text-sky-300">
                  {isToday ? '倒计时 ' : '间隔 '}
                  <strong className="text-sm font-extrabold text-[#FBBF24] tabular-nums">
                    {isToday
                      ? formatCountdown(liveCountdownSec)
                      : `${Math.floor(tide.nextEvent.countdownMinutes / 60)}时${tide.nextEvent.countdownMinutes % 60}分`}
                  </strong>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Wide 72-Hour Continuous 3-Day Tide Curve */}
      <TideChart
        key={`chart-${meta.stationId}-${meta.date}`}
        tide={tide}
        multiDay={multiDay}
        date={meta.date}
      />

      {/* Today's High/Low Tide Extremes Table + Collapsible 24h Hourly Rate Table */}
      <section className="rounded-2xl border border-sky-400/20 bg-[#132946] p-4 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-white">今日高低潮汐表</h2>
            <p className="text-[11px] text-sky-300">含相邻潮差、赶海窗口与作钓提示（北京时间 UTC+8）</p>
          </div>
          <button
            type="button"
            onClick={() => setShowHourlyTable((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-sky-400/40 bg-sky-500/20 px-3 py-1.5 text-[11px] font-bold text-sky-200 transition hover:bg-sky-500/35 hover:text-white"
          >
            <span>{showHourlyTable ? '收起 24h 潮位速率表' : '展开 24h 逐小时潮位速率表'}</span>
            {showHourlyTable ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {tide.extremes.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {tide.extremes.map((item, idx) => {
              const isHigh = item.type === 'high';
              const isNext =
                tide.nextEvent &&
                tide.nextEvent.time === item.time &&
                tide.nextEvent.type === item.type;
              const prevEx = idx > 0 ? tide.extremes[idx - 1] : null;
              const adjRange = prevEx ? Math.abs(item.height - prevEx.height) : null;
              const tip = isHigh
                ? '满潮前 1h ~ 后 30m 鱼群靠岸，岸钓/矶钓黄金口'
                : '干潮前 1h 进滩赶海最佳，退尽注意涨潮及时撤离';

              return (
                <div
                  key={`${item.type}-${item.time}-${idx}`}
                  className={`rounded-xl border p-3 transition ${
                    isNext
                      ? 'border-sky-400 bg-sky-500/18 ring-1 ring-sky-400/50'
                      : isHigh
                        ? 'border-sky-400/25 bg-[#0F2440]'
                        : 'border-sky-400/15 bg-[#0D1E36]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10.5px] font-bold ${
                            isHigh ? 'bg-sky-500 text-white' : 'bg-slate-600 text-white'
                          }`}
                        >
                          {isHigh ? '满潮' : '干潮'}
                        </span>
                        <span className="text-base font-extrabold text-white tabular-nums">
                          {item.time}
                        </span>
                        {isNext && (
                          <span className="rounded-full bg-[#FBBF24]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#FDE68A]">
                            下一转折
                          </span>
                        )}
                      </div>
                      {adjRange !== null && (
                        <div className="mt-1 text-[11px] font-medium text-slate-300 tabular-nums">
                          相邻{isHigh ? '涨差' : '落差'}{' '}
                          <strong className={isHigh ? 'text-[#38BDF8]' : 'text-[#34D399]'}>
                            {isHigh ? '+' : '-'}
                            {adjRange.toFixed(2)}m
                          </strong>
                        </div>
                      )}
                    </div>

                    <div className="text-right tabular-nums">
                      <div
                        className={`text-lg font-black leading-none ${
                          isHigh ? 'text-[#38BDF8]' : 'text-slate-100'
                        }`}
                      >
                        {item.height.toFixed(2)}
                        <span className="ml-0.5 text-xs font-medium text-sky-300">m</span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-slate-300">
                        {Math.round(item.height * 100)} cm
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 border-t border-sky-400/15 pt-1.5 text-[11px] text-slate-200">
                    {tip}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-300">暂无极值时刻数据</p>
        )}

        {showHourlyTable && (
          <div className="mt-3.5 overflow-hidden rounded-xl border border-sky-400/20">
            <div className="scrollbar-thin max-h-72 overflow-y-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-[#0E213A] text-[11px] font-bold text-sky-300">
                  <tr className="border-b border-sky-400/20">
                    <th className="px-3 py-2">时间</th>
                    <th className="px-3 py-2">潮高 (m / cm)</th>
                    <th className="px-3 py-2">涨落速率</th>
                    <th className="px-3 py-2 text-right">潮相 / 极值</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sky-400/15">
                  {hourlyDetail.map((row, idx) => {
                    const isNow = isToday && idx === currentHour;
                    const rising = row.tideRateMh > 0.03;
                    const falling = row.tideRateMh < -0.03;
                    return (
                      <tr
                        key={row.hour}
                        className={isNow ? 'bg-sky-500/20' : idx % 2 === 1 ? 'bg-[#10243E]' : 'bg-[#132946]'}
                      >
                        <td className="px-3 py-1.5 font-bold text-white tabular-nums">
                          {row.hour}
                          {isNow && (
                            <span className="ml-1 rounded bg-sky-500 px-1 py-0.5 text-[9px] font-bold text-white">
                              现
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 font-extrabold text-white tabular-nums">
                          {row.tideHeight.toFixed(2)} m{' '}
                          <span className="font-normal text-sky-300">
                            ({Math.round(row.tideHeight * 100)}cm)
                          </span>
                        </td>
                        <td className="px-3 py-1.5 tabular-nums">
                          <span
                            className={`inline-flex items-center gap-0.5 font-bold ${
                              rising ? 'text-[#38BDF8]' : falling ? 'text-[#34D399]' : 'text-slate-300'
                            }`}
                          >
                            {rising ? (
                              <ArrowUp className="h-3 w-3" />
                            ) : falling ? (
                              <ArrowDown className="h-3 w-3" />
                            ) : null}
                            {row.tideRateMh >= 0 ? `+${row.tideRateMh.toFixed(2)}` : row.tideRateMh.toFixed(2)} m/h
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {row.isExtreme ? (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                row.isExtreme.type === 'high'
                                  ? 'bg-sky-500 text-white'
                                  : 'bg-slate-600 text-white'
                              }`}
                            >
                              {row.isExtreme.type === 'high' ? '满潮' : '干潮'} {row.isExtreme.time}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-200">
                              {rising ? '涨潮' : falling ? '落潮' : '平潮'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Transparent Data Sources + QWeather Tip + Disclaimer Footer */}
      <footer className="rounded-2xl border border-sky-400/20 bg-[#0F2440]/90 p-3.5 text-[11px] leading-relaxed text-slate-300">
        <div className="grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-3">
          <div>
            <span className="text-sky-300">天气海况：</span>
            <span className="font-semibold text-white">{meta.sources.weather}</span>
          </div>
          <div>
            <span className="text-sky-300">潮汐源：</span>
            <span className="font-semibold text-white">{meta.sources.tide}</span>
          </div>
          <div>
            <span className="text-sky-300">实测基准：</span>
            <span className={`font-semibold ${official?.available ? 'text-[#4ADE80]' : 'text-slate-200'}`}>
              {isCalibrated && officialMeters
                ? `已融合 ${calibration?.portName || official?.portName || '高亭港区'} 实测 (${officialMeters}m)`
                : official?.available && officialMeters
                  ? `舟山引航站 ${official.portName || '高亭港区'} ${officialMeters}m`
                  : '舟山引航站 (hai.tsphp.com) 容错中'}
            </span>
          </div>
        </div>

        {meta.sourceMode !== 'qweather' && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/20 bg-sky-500/10 px-3 py-2 text-sky-100">
            <span>
              如需国内气象台级精细预报与港口官方潮汐表，可在设置页填入免费和风天气 API Key。
            </span>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-sky-500/25 px-2.5 py-1 text-[11px] font-bold text-white ring-1 ring-sky-400/40 transition hover:bg-sky-500/40"
              >
                <Settings className="h-3 w-3" />
                去设置
              </button>
            )}
          </div>
        )}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-sky-400/15 pt-2 text-[10.5px] text-slate-300">
          <span>{disclaimer}</span>
          <span className="shrink-0 text-sky-300 tabular-nums">
            更新 {formatTimeAgoOrClock(meta.updatedAt)}
          </span>
        </div>
      </footer>
    </div>
  );
}
