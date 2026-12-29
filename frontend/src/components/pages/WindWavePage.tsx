import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Navigation, Waves, Wind } from 'lucide-react';
import type { DashboardResponse } from '../../types/api';
import { ensureHourlyDetail, windDirToDegrees } from '../../services/derive';
import { useBeijingNow } from '../../hooks/useBeijingNow';
import { SafetyRedlineBanner } from '../ui/Badges';
import { WeatherIcon } from '../ui/WeatherIcon';

interface WindWavePageProps {
  dashboard: DashboardResponse;
}

function getWindScaleStyle(kmh: number): {
  bg: string;
  bar: string;
  text: string;
} {
  if (kmh >= 50) {
    return { bg: 'bg-red-500/18 border-red-400/45', bar: 'bg-[#F87171]', text: 'text-[#FCA5A5]' };
  }
  if (kmh >= 38) {
    return { bg: 'bg-amber-500/18 border-amber-400/40', bar: 'bg-[#FBBF24]', text: 'text-[#FDE68A]' };
  }
  if (kmh >= 24) {
    return { bg: 'bg-sky-500/20 border-sky-400/40', bar: 'bg-[#38BDF8]', text: 'text-sky-200' };
  }
  if (kmh >= 14) {
    return { bg: 'bg-cyan-500/15 border-cyan-400/35', bar: 'bg-[#22D3EE]', text: 'text-cyan-200' };
  }
  return { bg: 'bg-emerald-500/15 border-emerald-400/35', bar: 'bg-[#34D399]', text: 'text-emerald-300' };
}

function WindCompass({
  deg,
  windScale,
  windDir,
}: {
  deg: number;
  windScale: number;
  windDir: string;
}) {
  return (
    <div className="relative flex h-28 w-28 shrink-0 items-center justify-center sm:h-32 sm:w-32">
      <svg viewBox="0 0 120 120" className="h-full w-full" aria-label={`风向罗盘 ${windDir} ${deg}度`}>
        <circle cx="60" cy="60" r="54" fill="#0D1E36" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="2.4" />
        <circle cx="60" cy="60" r="44" fill="none" stroke="#38BDF8" strokeOpacity="0.2" strokeWidth="1" strokeDasharray="2 3" />

        {Array.from({ length: 12 }, (_, i) => {
          const angle = (i * 30 * Math.PI) / 180;
          const inner = i % 3 === 0 ? 45 : 49;
          const outer = 53;
          return (
            <line
              key={i}
              x1={60 + inner * Math.sin(angle)}
              y1={60 - inner * Math.cos(angle)}
              x2={60 + outer * Math.sin(angle)}
              y2={60 - outer * Math.cos(angle)}
              stroke={i % 3 === 0 ? '#38BDF8' : '#64748B'}
              strokeWidth={i % 3 === 0 ? '2' : '1'}
              strokeLinecap="round"
            />
          );
        })}

        <text x="60" y="18" textAnchor="middle" fill="#38BDF8" fontSize="10" fontWeight="700">
          北
        </text>
        <text x="104" y="63.5" textAnchor="middle" fill="#CBD5E1" fontSize="9.5" fontWeight="600">
          东
        </text>
        <text x="60" y="109" textAnchor="middle" fill="#CBD5E1" fontSize="9.5" fontWeight="600">
          南
        </text>
        <text x="16" y="63.5" textAnchor="middle" fill="#CBD5E1" fontSize="9.5" fontWeight="600">
          西
        </text>

        <g transform={`rotate(${deg} 60 60)`}>
          <path d="M60 19L65.5 34H54.5L60 19Z" fill="#38BDF8" />
          <line x1="60" y1="33" x2="60" y2="92" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" strokeOpacity="0.5" />
          <circle cx="60" cy="92" r="3" fill="#22D3EE" />
        </g>

        <circle cx="60" cy="60" r="18" fill="#132946" stroke="#38BDF8" strokeWidth="1.8" />
        <text x="60" y="59" textAnchor="middle" fill="#FFFFFF" fontSize="13" fontWeight="800">
          {windScale}级
        </text>
        <text x="60" y="70" textAnchor="middle" fill="#93C5FD" fontSize="8">
          {Math.round(deg)}°
        </text>
      </svg>
    </div>
  );
}

export function WindWavePage({ dashboard }: WindWavePageProps) {
  const { weather, marine, fishing, meta } = dashboard;
  const hourlyDetail = useMemo(() => ensureHourlyDetail(dashboard), [dashboard]);

  const nowParts = useBeijingNow();
  const isToday = meta.date === nowParts.dateStr;
  const currentHour = nowParts.hour;
  const [selectedHourIdx, setSelectedHourIdx] = useState<number>(() => (isToday ? currentHour : 9));

  const windDirDeg = weather.windDirDeg ?? windDirToDegrees(weather.windDir);
  const windKmh = Math.round(weather.windSpeedMs * 3.6 * 10) / 10;
  const gustKmh = Math.round(weather.windGustMs * 3.6 * 10) / 10;
  const maxGust = useMemo(
    () => Math.max(30, ...hourlyDetail.map((r) => r.windGustKmh)),
    [hourlyDetail]
  );

  return (
    <div className="space-y-3.5">
      {fishing.safetyAlert && <SafetyRedlineBanner reasons={fishing.safetyReasons} compact />}

      {/* Top Wind Compass + Current Wave Summary */}
      <section className="rounded-2xl border border-sky-400/20 bg-[#132946] p-4 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <WindCompass
              deg={windDirDeg}
              windScale={weather.windScale}
              windDir={weather.windDir}
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold text-white">{weather.windDir}</span>
                <span className="rounded-full border border-sky-400/40 bg-sky-500/20 px-2.5 py-0.5 text-xs font-bold text-sky-200">
                  {weather.windScale} 级风
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                <div>
                  <div className="text-[11px] text-sky-300">当前风速</div>
                  <div className="font-extrabold text-white tabular-nums">
                    {windKmh} <span className="font-normal text-slate-300">km/h</span>
                  </div>
                  <div className="text-[10.5px] text-slate-300 tabular-nums">
                    {weather.windSpeedMs.toFixed(1)} m/s
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-sky-300">瞬间阵风</div>
                  <div className="font-extrabold text-[#38BDF8] tabular-nums">
                    {gustKmh} <span className="font-normal text-slate-300">km/h</span>
                  </div>
                  <div className="text-[10.5px] text-slate-300 tabular-nums">
                    {weather.windGustMs.toFixed(1)} m/s
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:w-52">
            <div className="rounded-xl border border-sky-400/20 bg-[#0D1E36] px-3 py-2.5">
              <div className="flex items-center gap-1 text-[11px] text-sky-300">
                <Waves className="h-3.5 w-3.5 text-[#38BDF8]" />
                有效浪高
              </div>
              <div className="mt-1 text-lg font-extrabold text-white tabular-nums">
                {marine.waveHeightM.toFixed(1)}
                <span className="ml-0.5 text-xs font-medium text-sky-300">m</span>
              </div>
            </div>
            <div className="rounded-xl border border-sky-400/20 bg-[#0D1E36] px-3 py-2.5">
              <div className="flex items-center gap-1 text-[11px] text-sky-300">
                <Wind className="h-3.5 w-3.5 text-cyan-300" />
                涌浪周期
              </div>
              <div className="mt-1 text-lg font-extrabold text-white tabular-nums">
                {marine.wavePeriodS.toFixed(1)}
                <span className="ml-0.5 text-xs font-medium text-sky-300">s</span>
              </div>
            </div>
          </div>
        </div>

        {/* Hourly Wind & Gust Color Scale Horizontal Strip */}
        <div className="mt-4 border-t border-sky-400/20 pt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-bold text-white">逐小时风速 / 阵风色阶（km/h）</span>
            <div className="flex items-center gap-2 text-[10px] text-slate-200">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#34D399]" />微风
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />和风
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#FBBF24]" />强风
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#F87171]" />大风
              </span>
            </div>
          </div>

          <div className="scrollbar-thin flex gap-1.5 overflow-x-auto pb-1.5">
            {hourlyDetail.map((row, idx) => {
              const style = getWindScaleStyle(row.windGustKmh);
              const isSelected = idx === selectedHourIdx;
              const isNow = isToday && idx === currentHour;
              const pct = Math.max(18, Math.min(100, Math.round((row.windGustKmh / maxGust) * 100)));

              return (
                <button
                  key={row.hour}
                  type="button"
                  onClick={() => setSelectedHourIdx(idx)}
                  className={`flex w-14 shrink-0 flex-col items-center rounded-xl border px-1.5 py-2 transition ${
                    isSelected
                      ? 'border-sky-300 bg-sky-500/25 ring-1 ring-sky-400/60'
                      : style.bg
                  }`}
                >
                  <span
                    className={`text-[10px] font-bold tabular-nums ${
                      isNow ? 'text-[#38BDF8]' : 'text-slate-100'
                    }`}
                  >
                    {isNow ? '现在' : row.hour.slice(0, 2) + '时'}
                  </span>

                  <div className="my-1.5 flex h-9 w-3.5 items-end rounded-full bg-[#091628] p-0.5">
                    <div
                      className={`w-full rounded-full transition-all ${style.bar}`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>

                  <span className={`text-[11px] font-extrabold leading-none tabular-nums ${style.text}`}>
                    {Math.round(row.windSpeedKmh)}
                  </span>
                  <span className="mt-0.5 text-[9.5px] leading-none text-slate-300 tabular-nums">
                    阵{Math.round(row.windGustKmh)}
                  </span>
                  <Navigation
                    className="mt-1 h-3 w-3 text-[#38BDF8]"
                    style={{ transform: `rotate(${row.windDirDeg}deg)` }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 24-Hour Compact Wind / Wave / Tide Data Table */}
      <section className="overflow-hidden rounded-2xl border border-sky-400/20 bg-[#132946] shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="flex items-center justify-between border-b border-sky-400/20 px-4 py-3">
          <div>
            <h2 className="text-sm font-extrabold text-white">24 小时风浪潮汐明细表</h2>
            <p className="text-[11px] text-sky-300">温湿气压 · 天气 · 浪高周期 · 潮汐速率 · 风速阵风</p>
          </div>
          <span className="rounded-full bg-[#0D1E36] px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
            {meta.date}
          </span>
        </div>

        <div className="scrollbar-thin overflow-x-auto">
          <table className="w-full min-w-[590px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-sky-400/20 bg-[#0E213A] text-[11px] font-bold text-sky-300">
                <th className="sticky left-0 z-10 bg-[#0E213A] px-3 py-2.5">时间</th>
                <th className="px-2.5 py-2.5">温湿·气压</th>
                <th className="px-2.5 py-2.5 text-center">天气</th>
                <th className="px-2.5 py-2.5">浪高·周期</th>
                <th className="px-2.5 py-2.5">潮汐·速率</th>
                <th className="px-3 py-2.5 text-right">风速·阵风</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sky-400/15">
              {hourlyDetail.map((row, idx) => {
                const isNow = isToday && idx === currentHour;
                const isSelected = idx === selectedHourIdx;
                const windStyle = getWindScaleStyle(row.windGustKmh);
                const rising = row.tideRateMh > 0.03;
                const falling = row.tideRateMh < -0.03;

                return (
                  <tr
                    key={row.hour}
                    onClick={() => setSelectedHourIdx(idx)}
                    className={`cursor-pointer transition ${
                      isSelected
                        ? 'bg-sky-500/20'
                        : isNow
                          ? 'bg-sky-500/12'
                          : idx % 2 === 1
                            ? 'bg-[#10243E]'
                            : 'bg-[#132946]'
                    } hover:bg-sky-500/18`}
                  >
                    <td
                      className={`sticky left-0 z-10 px-3 py-2 font-bold whitespace-nowrap tabular-nums ${
                        isSelected
                          ? 'bg-[#173A63] text-white'
                          : isNow
                            ? 'bg-[#153358] text-[#38BDF8]'
                            : idx % 2 === 1
                              ? 'bg-[#10243E] text-white'
                              : 'bg-[#132946] text-white'
                      }`}
                    >
                      <div className="flex items-center gap-1">
                        <span>{row.hour}</span>
                        {isNow && (
                          <span className="rounded bg-sky-500 px-1 py-0.5 text-[9px] font-bold text-white">
                            现
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-2.5 py-2 whitespace-nowrap tabular-nums">
                      <div className="font-bold text-white">
                        {row.temp.toFixed(1)}° <span className="font-normal text-sky-300">/ {row.humidity}%</span>
                      </div>
                      <div className="text-[10.5px] text-slate-300">
                        {Math.round(row.pressureHpa)}hPa
                        {row.pressureDelta !== 0 && (
                          <span
                            className={`ml-1 font-bold ${
                              row.pressureDelta > 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                            }`}
                          >
                            {row.pressureDelta > 0 ? '▲' : '▼'}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      <div className="inline-flex flex-col items-center">
                        <WeatherIcon icon={row.icon} condition={row.condition} size={20} />
                        {row.precipitationMm > 0 ? (
                          <span className="text-[10px] font-bold text-[#38BDF8] tabular-nums">
                            {row.precipitationMm.toFixed(1)}mm
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-200">{row.condition.slice(0, 3)}</span>
                        )}
                      </div>
                    </td>

                    <td className="px-2.5 py-2 whitespace-nowrap tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <span className="font-extrabold text-white">{row.waveHeightM.toFixed(1)}m</span>
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                          {row.waveLabel}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-300">周期 {row.wavePeriodS.toFixed(1)}s</div>
                    </td>

                    <td className="px-2.5 py-2 whitespace-nowrap tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <span className="font-extrabold text-white">{row.tideHeight.toFixed(2)}m</span>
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
                          <span
                            className={`inline-flex items-center text-[10.5px] font-semibold ${
                              rising ? 'text-[#38BDF8]' : falling ? 'text-[#34D399]' : 'text-slate-300'
                            }`}
                          >
                            {rising ? (
                              <ArrowUp className="h-3 w-3" />
                            ) : falling ? (
                              <ArrowDown className="h-3 w-3" />
                            ) : null}
                            {Math.abs(row.tideRateMh).toFixed(2)}m/h
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <div>
                          <div className={`font-extrabold ${windStyle.text}`}>
                            {Math.round(row.windSpeedKmh)}
                            <span className="font-normal text-slate-300">/{Math.round(row.windGustKmh)} km/h</span>
                          </div>
                          <div className="text-[10px] text-sky-300">
                            {row.windDir} {row.windScale}级
                          </div>
                        </div>
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0D1E36] text-[#38BDF8] ring-1 ring-sky-400/25">
                          <Navigation
                            className="h-3.5 w-3.5"
                            style={{ transform: `rotate(${row.windDirDeg}deg)` }}
                          />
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
    </div>
  );
}
