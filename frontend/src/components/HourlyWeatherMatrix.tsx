import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { LocateFixed, Navigation, Sunrise, Sunset } from 'lucide-react';
import type { EnrichedHourlyDetail7dItem } from '../services/derive';
import { useBeijingNow } from '../hooks/useBeijingNow';
import { WeatherIcon } from './ui/WeatherIcon';

interface HourlyWeatherMatrixProps {
  hourlyDetail7d: EnrichedHourlyDetail7dItem[];
  date: string;
  sunrise: string;
  sunset: string;
}

const COL_W = 58; // 168 cols * 58px = 9744px total track
const LABEL_W = 74;
const TEMP_SVG_H = 58;

function buildSmoothTempPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function getWindChipStyle(kmh: number): { bar: string; badge: string } {
  if (kmh >= 46) {
    return { bar: 'bg-[#F87171]', badge: 'bg-red-500/20 text-[#FCA5A5] border-red-400/45' };
  }
  if (kmh >= 34) {
    return { bar: 'bg-[#FBBF24]', badge: 'bg-amber-500/20 text-[#FDE68A] border-amber-400/45' };
  }
  if (kmh >= 18) {
    return { bar: 'bg-[#38BDF8]', badge: 'bg-sky-500/20 text-sky-200 border-sky-400/40' };
  }
  return { bar: 'bg-[#34D399]', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' };
}

function getBlueTint(pct: number): string {
  if (pct >= 80) return 'bg-sky-400/35 text-white font-bold';
  if (pct >= 60) return 'bg-sky-400/22 text-sky-100 font-semibold';
  if (pct >= 35) return 'bg-sky-500/12 text-sky-200';
  return 'text-slate-200';
}

interface DayGroupMeta {
  dayIndex: number;
  date: string;
  dayLabel: string;
  shortDate: string;
  weekday: string;
  startIndex: number;
  count: number;
}

/**
 * Memoized heavy 168-column × 12-row matrix body so scrolling (updating visibleDayIdx)
 * NEVER triggers a re-render of the 2000+ matrix cells — locked 60fps on mobile!
 */
const MatrixGridBody = memo(function MatrixGridBody({
  items,
  dayGroups,
  nowGlobalIdx,
  sunriseHour,
  sunsetHour,
  uid,
}: {
  items: EnrichedHourlyDetail7dItem[];
  dayGroups: DayGroupMeta[];
  nowGlobalIdx: number;
  sunriseHour: number;
  sunsetHour: number;
  uid: string;
}) {
  const totalTrackW = items.length * COL_W;

  const { tempPoints, tempLine, tempArea, maxWindKmh } = useMemo(() => {
    const temps = items.map((r) => r.temp);
    const minT = temps.length ? Math.min(...temps) : 0;
    const maxT = temps.length ? Math.max(...temps) : 25;
    const span = Math.max(2, maxT - minT);

    const pts = items.map((row, idx) => ({
      x: idx * COL_W + COL_W / 2,
      y: 22 + (1 - (row.temp - minT) / span) * 26,
      temp: row.temp,
    }));
    const line = buildSmoothTempPath(pts);
    const area =
      pts.length > 1
        ? `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${TEMP_SVG_H} L ${pts[0].x.toFixed(1)} ${TEMP_SVG_H} Z`
        : '';
    const maxW = Math.max(28, ...items.map((r) => r.windSpeedKmh));
    return { tempPoints: pts, tempLine: line, tempArea: area, maxWindKmh: maxW };
  }, [items]);

  const stickyCell =
    'sticky left-0 z-20 flex shrink-0 items-center bg-[#0F2440] px-2.5 text-[11px] font-bold text-sky-300 shadow-[4px_0_10px_-5px_rgba(2,8,20,0.65)] border-r border-sky-400/20 whitespace-nowrap';

  return (
    <div style={{ width: LABEL_W + totalTrackW, contain: 'layout style' }} className="text-xs">
      {/* Row 0: 7-Day Date Header Strip with Sticky Inner Labels */}
      <div className="flex h-8 border-b border-sky-400/25 bg-[#0B1C33]">
        <div style={{ width: LABEL_W }} className={`${stickyCell} bg-[#0B1C33]`}>
          日期
        </div>
        {dayGroups.map((dg) => (
          <div
            key={dg.date}
            style={{ width: dg.count * COL_W }}
            className={`flex shrink-0 items-center ${
              dg.dayIndex > 0 ? 'border-l-2 border-sky-400/50' : ''
            }`}
          >
            <span className="sticky left-[82px] inline-flex items-center gap-1.5 rounded-full bg-[#163254] px-2.5 py-0.5 text-[11px] font-extrabold text-white ring-1 ring-sky-400/35">
              <span>{dg.dayLabel}</span>
              <span className="text-sky-300 tabular-nums">{dg.shortDate}</span>
              <span className="text-[10px] font-medium text-slate-300">{dg.weekday}</span>
            </span>
          </div>
        ))}
      </div>

      {/* Row 1: 小时 */}
      <div className="flex h-10 border-b border-sky-400/20 bg-[#0E213A]">
        <div style={{ width: LABEL_W }} className={`${stickyCell} bg-[#0E213A]`}>
          小时
        </div>
        {items.map((row, idx) => {
          const isNow = idx === nowGlobalIdx;
          const hOfDay = idx % 24;
          const isMidnight = hOfDay === 0 && idx > 0;
          const isSunrise = hOfDay === sunriseHour;
          const isSunset = hOfDay === sunsetHour;
          return (
            <div
              key={row.index}
              style={{ width: COL_W }}
              className={`flex shrink-0 flex-col items-center justify-center tabular-nums ${
                isMidnight ? 'border-l-2 border-sky-400/45' : ''
              } ${isNow ? 'bg-sky-500/22' : ''}`}
            >
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                  isNow ? 'bg-sky-500 text-white' : isMidnight ? 'text-[#7DD3FC]' : 'text-white'
                }`}
              >
                {isNow ? '现在' : `${String(hOfDay).padStart(2, '0')}时`}
              </span>
              {(isSunrise || isSunset) && (
                <span className="mt-0.5 inline-flex items-center gap-0.5 text-[9px] font-bold text-[#FBBF24]">
                  {isSunrise ? <Sunrise className="h-2.5 w-2.5" /> : <Sunset className="h-2.5 w-2.5" />}
                  {isSunrise ? '日出' : '日落'}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Row 2: 天气 */}
      <div className="flex h-12 border-b border-sky-400/15">
        <div style={{ width: LABEL_W }} className={stickyCell}>
          天气
        </div>
        {items.map((row, idx) => {
          const isNow = idx === nowGlobalIdx;
          const isMidnight = idx % 24 === 0 && idx > 0;
          return (
            <div
              key={`w-${row.index}`}
              style={{ width: COL_W }}
              className={`flex shrink-0 flex-col items-center justify-center ${
                isMidnight ? 'border-l-2 border-sky-400/35' : ''
              } ${isNow ? 'bg-sky-500/15' : ''}`}
            >
              <WeatherIcon icon={row.icon} condition={row.condition} size={20} />
              <span className="mt-0.5 max-w-[52px] truncate text-[10px] text-slate-200">
                {row.condition}
              </span>
            </div>
          );
        })}
      </div>

      {/* Row 3: 气温°C + Continuous 7-Day Smooth SVG Temperature Curve */}
      <div className="flex border-b border-sky-400/15" style={{ height: TEMP_SVG_H }}>
        <div style={{ width: LABEL_W }} className={stickyCell}>
          气温°C
        </div>
        <div className="relative shrink-0" style={{ width: totalTrackW, height: TEMP_SVG_H }}>
          {nowGlobalIdx >= 0 && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 bg-sky-500/15"
              style={{ left: nowGlobalIdx * COL_W, width: COL_W }}
            />
          )}
          <svg
            width={totalTrackW}
            height={TEMP_SVG_H}
            viewBox={`0 0 ${totalTrackW} ${TEMP_SVG_H}`}
            className="block"
            aria-label="未来7天168小时气温走势曲线"
          >
            <defs>
              <linearGradient id={`tArea7d-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.3" />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id={`tLine7d-${uid}`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="33%" stopColor="#22D3EE" />
                <stop offset="66%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#FB923C" />
              </linearGradient>
            </defs>
            {/* Subtle midnight divider lines */}
            {dayGroups.slice(1).map((dg) => (
              <line
                key={`tm-${dg.dayIndex}`}
                x1={dg.startIndex * COL_W}
                x2={dg.startIndex * COL_W}
                y1={0}
                y2={TEMP_SVG_H}
                stroke="#38BDF8"
                strokeOpacity="0.35"
                strokeWidth="1.5"
              />
            ))}
            {tempArea && <path d={tempArea} fill={`url(#tArea7d-${uid})`} />}
            {tempLine && (
              <path
                d={tempLine}
                fill="none"
                stroke={`url(#tLine7d-${uid})`}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            )}
            {tempPoints.map((pt, idx) => {
              const isNow = idx === nowGlobalIdx;
              return (
                <g key={idx}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isNow ? 4 : 2.6}
                    fill={isNow ? '#38BDF8' : '#0F2440'}
                    stroke={isNow ? '#FFFFFF' : '#38BDF8'}
                    strokeWidth={isNow ? 2 : 1.5}
                  />
                  <text
                    x={pt.x}
                    y={Math.max(12, pt.y - 7)}
                    textAnchor="middle"
                    fill={isNow ? '#7DD3FC' : '#FFFFFF'}
                    fontSize="10.5"
                    fontWeight={isNow ? '800' : '700'}
                  >
                    {pt.temp.toFixed(0)}°
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Row 4: 体感°C */}
      <div className="flex h-8 border-b border-sky-400/15 bg-[#10243E]">
        <div style={{ width: LABEL_W }} className={`${stickyCell} bg-[#10243E]`}>
          体感°C
        </div>
        {items.map((row, idx) => (
          <div
            key={`fl-${row.index}`}
            style={{ width: COL_W }}
            className={`flex shrink-0 items-center justify-center text-[11px] text-slate-200 tabular-nums ${
              idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
            } ${idx === nowGlobalIdx ? 'bg-sky-500/15 font-bold text-white' : ''}`}
          >
            {row.feelsLike.toFixed(0)}°
          </div>
        ))}
      </div>

      {/* Row 5: 气压hPa */}
      <div className="flex h-8 border-b border-sky-400/15">
        <div style={{ width: LABEL_W }} className={stickyCell}>
          气压hPa
        </div>
        {items.map((row, idx) => (
          <div
            key={`pr-${row.index}`}
            style={{ width: COL_W }}
            className={`flex shrink-0 items-center justify-center gap-0.5 text-[11px] tabular-nums ${
              idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
            } ${idx === nowGlobalIdx ? 'bg-sky-500/15 font-bold text-white' : 'text-slate-100'}`}
          >
            <span>{Math.round(row.pressureHpa)}</span>
            {row.pressureDelta !== 0 && (
              <span
                className={`text-[9px] font-bold ${
                  row.pressureDelta > 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                }`}
              >
                {row.pressureDelta > 0 ? '▲' : '▼'}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* Row 6: 降水mm */}
      <div className="flex h-8 border-b border-sky-400/15 bg-[#10243E]">
        <div style={{ width: LABEL_W }} className={`${stickyCell} bg-[#10243E]`}>
          降水mm
        </div>
        {items.map((row, idx) => (
          <div
            key={`rn-${row.index}`}
            style={{ width: COL_W }}
            className={`flex shrink-0 items-center justify-center text-[11px] tabular-nums ${
              idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
            } ${row.precipitationMm > 0 ? 'font-bold text-sky-300' : 'text-slate-300'} ${
              idx === nowGlobalIdx ? 'bg-sky-500/15' : ''
            }`}
          >
            {row.precipitationMm > 0 ? row.precipitationMm.toFixed(1) : '0.0'}
          </div>
        ))}
      </div>

      {/* Row 7: 概率% */}
      <div className="flex h-8 border-b border-sky-400/15">
        <div style={{ width: LABEL_W }} className={stickyCell}>
          概率%
        </div>
        {items.map((row, idx) => (
          <div
            key={`pb-${row.index}`}
            style={{ width: COL_W }}
            className={`flex shrink-0 items-center justify-center px-1 py-1 ${
              idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
            }`}
          >
            <span
              className={`flex h-full w-full items-center justify-center rounded-md text-[10.5px] tabular-nums ${getBlueTint(
                row.precipProb
              )}`}
            >
              {row.precipProb}%
            </span>
          </div>
        ))}
      </div>

      {/* Row 8: 湿度% */}
      <div className="flex h-8 border-b border-sky-400/15 bg-[#10243E]">
        <div style={{ width: LABEL_W }} className={`${stickyCell} bg-[#10243E]`}>
          湿度%
        </div>
        {items.map((row, idx) => (
          <div
            key={`hm-${row.index}`}
            style={{ width: COL_W }}
            className={`flex shrink-0 items-center justify-center px-1 py-1 ${
              idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
            }`}
          >
            <span
              className={`flex h-full w-full items-center justify-center rounded-md text-[10.5px] tabular-nums ${getBlueTint(
                row.humidity
              )}`}
            >
              {Math.round(row.humidity)}%
            </span>
          </div>
        ))}
      </div>

      {/* Row 9: 风速km/h */}
      <div className="flex h-11 border-b border-sky-400/15">
        <div style={{ width: LABEL_W }} className={stickyCell}>
          风速km/h
        </div>
        {items.map((row, idx) => {
          const ws = getWindChipStyle(row.windSpeedKmh);
          const barPct = Math.max(20, Math.min(100, Math.round((row.windSpeedKmh / maxWindKmh) * 100)));
          return (
            <div
              key={`ws-${row.index}`}
              style={{ width: COL_W }}
              className={`flex shrink-0 flex-col items-center justify-center gap-1 px-1.5 ${
                idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
              } ${idx === nowGlobalIdx ? 'bg-sky-500/15' : ''}`}
            >
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${ws.badge}`}
              >
                {Math.round(row.windSpeedKmh)}
              </span>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0A182B]">
                <div className={`h-full rounded-full ${ws.bar}`} style={{ width: `${barPct}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Row 10: 风向 */}
      <div className="flex h-11 border-b border-sky-400/15 bg-[#10243E]">
        <div style={{ width: LABEL_W }} className={`${stickyCell} bg-[#10243E]`}>
          风向
        </div>
        {items.map((row, idx) => (
          <div
            key={`wd-${row.index}`}
            style={{ width: COL_W }}
            className={`flex shrink-0 flex-col items-center justify-center gap-0.5 ${
              idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
            } ${idx === nowGlobalIdx ? 'bg-sky-500/15' : ''}`}
          >
            <Navigation
              className="h-3 w-3 text-[#38BDF8]"
              style={{ transform: `rotate(${row.windDirDeg}deg)` }}
            />
            <span className="text-[9.5px] leading-none text-slate-200">
              {row.windDir.replace('风', '')} {row.windScale}级
            </span>
          </div>
        ))}
      </div>

      {/* Row 11: 阵风 */}
      <div className="flex h-8 border-b border-sky-400/15">
        <div style={{ width: LABEL_W }} className={stickyCell}>
          阵风
        </div>
        {items.map((row, idx) => (
          <div
            key={`gs-${row.index}`}
            style={{ width: COL_W }}
            className={`flex shrink-0 items-center justify-center text-[11px] font-semibold tabular-nums ${
              idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
            } ${
              row.windGustKmh >= 45
                ? 'font-bold text-[#F87171]'
                : row.windGustKmh >= 30
                  ? 'text-[#FBBF24]'
                  : 'text-slate-200'
            } ${idx === nowGlobalIdx ? 'bg-sky-500/15' : ''}`}
          >
            {Math.round(row.windGustKmh)}
          </div>
        ))}
      </div>

      {/* Row 12: 浪高m */}
      <div className="flex h-8 bg-[#10243E]">
        <div style={{ width: LABEL_W }} className={`${stickyCell} bg-[#10243E]`}>
          浪高m
        </div>
        {items.map((row, idx) => (
          <div
            key={`wv-${row.index}`}
            style={{ width: COL_W }}
            className={`flex shrink-0 items-center justify-center text-[11px] font-bold tabular-nums ${
              idx % 24 === 0 && idx > 0 ? 'border-l-2 border-sky-400/30' : ''
            } ${
              row.waveHeightM >= 2.0
                ? 'text-[#F87171]'
                : row.waveHeightM >= 1.2
                  ? 'text-[#FBBF24]'
                  : 'text-[#38BDF8]'
            } ${idx === nowGlobalIdx ? 'bg-sky-500/15' : ''}`}
          >
            {row.waveHeightM.toFixed(1)}
          </div>
        ))}
      </div>
    </div>
  );
});

export function HourlyWeatherMatrix({
  hourlyDetail7d,
  date,
  sunrise,
  sunset,
}: HourlyWeatherMatrixProps) {
  const uid = useId().replace(/:/g, '');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rafScrollRef = useRef<number | null>(null);
  const dragStateRef = useRef<{ active: boolean; startX: number; scrollLeft: number }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
  });

  const [dragging, setDragging] = useState(false);
  const [visibleDayIdx, setVisibleDayIdx] = useState(0);

  const nowParts = useBeijingNow();
  const sunriseHour = parseInt((sunrise || '06:30').slice(0, 2), 10);
  const sunsetHour = parseInt((sunset || '17:30').slice(0, 2), 10);

  // Group 168 items into 7 day segments
  const dayGroups = useMemo<DayGroupMeta[]>(() => {
    const groups: DayGroupMeta[] = [];
    for (let i = 0; i < hourlyDetail7d.length; i += 24) {
      const first = hourlyDetail7d[i];
      if (!first) continue;
      groups.push({
        dayIndex: first.dayIndex,
        date: first.date,
        dayLabel: first.dayLabel,
        shortDate: first.shortDate,
        weekday: first.weekday,
        startIndex: i,
        count: Math.min(24, hourlyDetail7d.length - i),
      });
    }
    return groups;
  }, [hourlyDetail7d]);

  const todayGroup = useMemo(
    () => dayGroups.find((g) => g.date === nowParts.dateStr) ?? null,
    [dayGroups, nowParts.dateStr]
  );

  const nowGlobalIdx = todayGroup ? todayGroup.startIndex + nowParts.hour : -1;

  const scrollToGlobalHour = useCallback((globalHourIdx: number, smooth: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    const targetLeft = Math.max(0, globalHourIdx * COL_W);
    el.scrollTo({
      left: targetLeft,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, []);

  const handleBackToNow = useCallback(
    (smooth = true) => {
      if (nowGlobalIdx >= 0) {
        scrollToGlobalHour(Math.max(0, nowGlobalIdx - 1), smooth);
        setVisibleDayIdx(todayGroup?.dayIndex ?? 0);
      } else {
        scrollToGlobalHour(6, smooth);
        setVisibleDayIdx(0);
      }
    },
    [nowGlobalIdx, todayGroup, scrollToGlobalHour]
  );

  const handleJumpToDay = (dg: DayGroupMeta) => {
    setVisibleDayIdx(dg.dayIndex);
    if (todayGroup && dg.dayIndex === todayGroup.dayIndex) {
      scrollToGlobalHour(Math.max(0, nowGlobalIdx - 1), true);
    } else {
      // Jump to 08:00 daytime fishing window of that future day (or day start if preferred)
      scrollToGlobalHour(dg.startIndex + 7, true);
    }
  };

  // Auto-scroll to current hour on mount or date change
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      handleBackToNow(false);
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  // Throttled scroll listener to highlight currently visible day capsule
  const handleScroll = () => {
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = window.requestAnimationFrame(() => {
      rafScrollRef.current = null;
      const el = scrollRef.current;
      if (!el) return;
      const approxHour = Math.floor((el.scrollLeft + COL_W * 2) / COL_W);
      const nextDay = Math.max(0, Math.min(dayGroups.length - 1, Math.floor(approxHour / 24)));
      setVisibleDayIdx((prev) => (prev === nextDay ? prev : nextDay));
    });
  };

  useEffect(() => {
    return () => {
      if (rafScrollRef.current !== null) {
        window.cancelAnimationFrame(rafScrollRef.current);
      }
    };
  }, []);

  // Desktop mouse drag-to-scroll handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || e.button !== 0) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
    };
    setDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || !dragStateRef.current.active) return;
    e.preventDefault();
    const dx = e.clientX - dragStateRef.current.startX;
    el.scrollLeft = dragStateRef.current.scrollLeft - dx;
  };

  const stopDragging = () => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    setDragging(false);
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-sky-400/20 bg-[#132946] shadow-[0_6px_24px_rgba(2,8,20,0.35)]">
      {/* Header + Back to Current Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/20 px-3.5 py-3 sm:px-4">
        <div>
          <h2 className="text-sm font-extrabold text-white">未来 7 天逐小时天气变化（168h）</h2>
          <p className="text-[11px] text-sky-300">连续 7 天无缝横滑 · 点击下方日期胶囊快速定位</p>
        </div>
        <button
          type="button"
          onClick={() => handleBackToNow(true)}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-[#6EE7B7] transition hover:bg-emerald-500/35 hover:text-white"
        >
          <LocateFixed className="h-3.5 w-3.5" />
          回到当前
        </button>
      </div>

      {/* 7-Day Quick Jump Capsule Strip */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-sky-400/15 bg-[#0F233F] px-3.5 py-2 sm:px-4">
        {dayGroups.map((dg) => {
          const active = dg.dayIndex === visibleDayIdx;
          return (
            <button
              key={dg.date}
              type="button"
              onClick={() => handleJumpToDay(dg)}
              className={`min-h-[34px] shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold transition tabular-nums ${
                active
                  ? 'border-sky-300 bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-xs'
                  : 'border-sky-400/20 bg-[#132946] text-slate-200 hover:border-sky-400/45 hover:text-white'
              }`}
            >
              {dg.dayLabel} <span className="opacity-85">{dg.shortDate}</span>
            </button>
          );
        })}
      </div>

      {/* Horizontally Scrollable 168-Column Matrix */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopDragging}
        onMouseLeave={stopDragging}
        className={`scrollbar-thin overflow-x-auto ${
          dragging ? 'cursor-grabbing select-none' : 'cursor-grab scroll-smooth'
        }`}
      >
        <MatrixGridBody
          items={hourlyDetail7d}
          dayGroups={dayGroups}
          nowGlobalIdx={nowGlobalIdx}
          sunriseHour={sunriseHour}
          sunsetHour={sunsetHour}
          uid={uid}
        />
      </div>
    </section>
  );
}
