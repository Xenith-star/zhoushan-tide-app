import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Clock, Compass, LocateFixed, Minus } from 'lucide-react';
import type { TideData, TideMultiDayData, TideMultiDayDay } from '../types/api';
import { parseTimeToMinutes } from '../services/derive';
import { useBeijingNow } from '../hooks/useBeijingNow';

interface TideChartProps {
  tide: TideData;
  multiDay: TideMultiDayData;
  date: string;
}

const TOTAL_HOURS = 168; // Continuous 7 days
const TOTAL_SLOTS = 672; // 0..671 => 00:00 Day 0 .. 23:45 Day 6 (167.75h, 15-min steps)
const HOUR_W = 25; // Compact 25px/hr => 4200px plot width (10-12h visible on a 375px phone screen!)
const VIEW_H = 420; // Tall vertical scale matching h-[400px] sm:h-[450px]
const PAD = { top: 56, right: 24, bottom: 36, left: 14 };
const PLOT_W = TOTAL_HOURS * HOUR_W; // 4200
const CANVAS_W = PLOT_W + PAD.left + PAD.right; // 4238
const PLOT_H = VIEW_H - PAD.top - PAD.bottom; // 328

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/**
 * Catmull-Rom 1D interpolation across all 169 hourly anchor points (0h..168h)
 */
function interpolateHeight168(hourlyHeights: number[], hourFloat: number): number {
  const n = hourlyHeights.length;
  if (n === 0) return 2.0;
  if (n === 1) return hourlyHeights[0];

  const clamped = Math.max(0, Math.min(n - 1, hourFloat));
  const i1 = Math.min(n - 2, Math.floor(clamped));
  const u = clamped - i1;
  const p0 = hourlyHeights[Math.max(0, i1 - 1)];
  const p1 = hourlyHeights[i1];
  const p2 = hourlyHeights[Math.min(n - 1, i1 + 1)];
  const p3 = hourlyHeights[Math.min(n - 1, i1 + 2)];

  const u2 = u * u;
  const u3 = u2 * u;
  const val =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  return Math.max(0.05, Math.round(val * 100) / 100);
}

function formatSlotHM(slotIndex: number): string {
  const minInDay = (Math.max(0, Math.min(TOTAL_SLOTS - 1, slotIndex)) * 15) % 1440;
  const hh = String(Math.floor(minInDay / 60)).padStart(2, '0');
  const mm = String(minInDay % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatMinutesGap(diffMin: number): string {
  const safe = Math.max(1, Math.round(diffMin));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return h > 0 ? `${h}时${String(m).padStart(2, '0')}分` : `${m}分`;
}

interface ExtremeDotItem {
  dayIndex: number;
  date: string;
  type: 'high' | 'low';
  time: string;
  hourFloat: number;
  height: number;
  minutesTotal: number;
  x: number;
  y: number;
}

interface SunMarkerItem {
  dayIndex: number;
  kind: 'sunrise' | 'sunset';
  time: string;
  x: number;
}

/**
 * Memoized static 7-day SVG layers (zero heavy filters!) so dragging the 672-slot
 * 15-minute scrubber ONLY updates the 3-element yellow cursor — locked 60fps!
 */
const TideStaticLayers = memo(function TideStaticLayers({
  uid,
  days,
  yTicks,
  minH,
  maxH,
  xTicks,
  risingBands,
  sunMarkers,
  areaPath,
  linePath,
  extremeDots,
  nowPoint,
}: {
  uid: string;
  days: TideMultiDayDay[];
  yTicks: number[];
  minH: number;
  maxH: number;
  xTicks: number[];
  risingBands: Array<{ x1: number; x2: number; rising: boolean }>;
  sunMarkers: SunMarkerItem[];
  areaPath: string;
  linePath: string;
  extremeDots: ExtremeDotItem[];
  nowPoint: { x: number; y: number } | null;
}) {
  return (
    <>
      <defs>
        <linearGradient id={`tideArea7d-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.44" />
          <stop offset="60%" stopColor="#0EA5E9" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#0284C7" stopOpacity="0.02" />
        </linearGradient>
      </defs>

      {/* Rising vs Falling Subtle Zone Shading */}
      {risingBands.map((b, i) => (
        <rect
          key={i}
          x={b.x1}
          y={PAD.top}
          width={Math.max(0, b.x2 - b.x1)}
          height={PLOT_H}
          fill={b.rising ? '#38BDF8' : '#081426'}
          fillOpacity={b.rising ? '0.075' : '0.28'}
        />
      ))}

      {/* 0.5m Horizontal Fine Gridlines */}
      {yTicks.map((val, i) => {
        const y = PAD.top + (1 - (val - minH) / Math.max(0.5, maxH - minH)) * PLOT_H;
        const isInt = Math.abs(val - Math.round(val)) < 0.01;
        return (
          <line
            key={i}
            x1={0}
            x2={CANVAS_W}
            y1={y}
            y2={y}
            stroke="#38BDF8"
            strokeOpacity={isInt ? '0.24' : '0.1'}
            strokeDasharray={i === 0 ? undefined : isInt ? '5 5' : '2 5'}
            strokeWidth={isInt ? '1.1' : '0.9'}
          />
        );
      })}

      {/* Every 4-Hour Vertical Grid & X-Axis Labels (00:00 / 04:00 / 08:00 / 12:00 / 16:00 / 20:00) */}
      {xTicks.map((h) => {
        const x = PAD.left + (h / TOTAL_HOURS) * PLOT_W;
        const isMidnight = h > 0 && h < TOTAL_HOURS && h % 24 === 0;
        const hourOfDay = h % 24;
        const dayObj = days[Math.min(6, Math.floor(h / 24))];
        const labelText =
          h === TOTAL_HOURS
            ? '24:00'
            : isMidnight && dayObj
              ? `${dayObj.shortDate} 00:00`
              : `${String(hourOfDay).padStart(2, '0')}:00`;
        return (
          <g key={h}>
            <line
              x1={x}
              x2={x}
              y1={PAD.top}
              y2={PAD.top + PLOT_H}
              stroke={isMidnight ? '#7DD3FC' : '#38BDF8'}
              strokeOpacity={isMidnight ? '0.6' : '0.14'}
              strokeDasharray={isMidnight ? '6 4' : undefined}
              strokeWidth={isMidnight ? '1.6' : '1'}
            />
            <text
              x={x}
              y={VIEW_H - 12}
              textAnchor="middle"
              fill={isMidnight ? '#7DD3FC' : '#E2E8F0'}
              fontSize={isMidnight ? '11' : '10.5'}
              fontWeight={isMidnight ? '800' : '600'}
            >
              {labelText}
            </text>
          </g>
        );
      })}

      {/* Top Day Banners for All 7 Days */}
      {days.slice(0, 7).map((d) => {
        const startX = PAD.left + ((d.dayIndex * 24) / TOTAL_HOURS) * PLOT_W;
        const bannerW = 140;
        return (
          <g key={`day-banner-${d.date}`}>
            {d.dayIndex > 0 && (
              <line
                x1={startX}
                x2={startX}
                y1={6}
                y2={PAD.top}
                stroke="#7DD3FC"
                strokeOpacity="0.65"
                strokeWidth="1.5"
              />
            )}
            <rect
              x={startX + 6}
              y={7}
              width={bannerW}
              height={21}
              rx="10.5"
              fill="#163254"
              stroke="#38BDF8"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <text
              x={startX + 6 + bannerW / 2}
              y={21}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="10.5"
              fontWeight="800"
            >
              {d.label} {d.shortDate} · {d.tideType.replace('活汛·', '').replace('死汛·', '')}
            </text>
          </g>
        );
      })}

      {/* Sunrise & Sunset Warm Vertical Dashed Lines across all 7 Days */}
      {sunMarkers.map((s) => {
        const isRise = s.kind === 'sunrise';
        return (
          <g key={`${s.dayIndex}-${s.kind}`}>
            <line
              x1={s.x}
              x2={s.x}
              y1={PAD.top - 4}
              y2={PAD.top + PLOT_H}
              stroke={isRise ? '#FBBF24' : '#FB923C'}
              strokeWidth="1.25"
              strokeDasharray="4 4"
              strokeOpacity="0.75"
            />
            <circle cx={s.x} cy={PAD.top - 10} r="3.6" fill={isRise ? '#FBBF24' : '#FB923C'} />
            <text
              x={isRise ? s.x + 6 : s.x - 6}
              y={PAD.top - 7}
              textAnchor={isRise ? 'start' : 'end'}
              fill={isRise ? '#FDE68A' : '#FDBA74'}
              fontSize="9.5"
              fontWeight="700"
            >
              {isRise ? '日出' : '日落'} {s.time}
            </text>
          </g>
        );
      })}

      {/* Seamless 168h Tide Area Fill & Thick Bright Cyan Curve */}
      {areaPath && <path d={areaPath} fill={`url(#tideArea7d-${uid})`} />}
      {linePath && (
        <path
          d={linePath}
          fill="none"
          stroke="#38BDF8"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {/* Live Beijing Current Time Vertical Marker */}
      {nowPoint && (
        <g>
          <line
            x1={nowPoint.x}
            x2={nowPoint.x}
            y1={32}
            y2={PAD.top + PLOT_H}
            stroke="#34D399"
            strokeWidth="1.8"
            strokeDasharray="4 3"
          />
          <circle cx={nowPoint.x} cy={nowPoint.y} r="11" fill="#34D399" fillOpacity="0.25" />
          <circle
            cx={nowPoint.x}
            cy={nowPoint.y}
            r="5"
            fill="#34D399"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
          <rect
            x={Math.min(CANVAS_W - 42, Math.max(6, nowPoint.x - 19))}
            y={31}
            width="38"
            height="17"
            rx="8.5"
            fill="#10B981"
          />
          <text
            x={Math.min(CANVAS_W - 23, Math.max(25, nowPoint.x))}
            y={43}
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="10"
            fontWeight="800"
          >
            现在
          </text>
        </g>
      )}

      {/* Compact Non-Colliding Full / Low Extreme Dots & Capsules across all 7 Days */}
      {extremeDots.map((ex, idx) => {
        const isHigh = ex.type === 'high';
        const pillW = 76;
        const pillH = 19;
        const clampedX = Math.min(
          CANVAS_W - pillW / 2 - 6,
          Math.max(pillW / 2 + 6, ex.x)
        );
        const pillY = isHigh
          ? Math.max(PAD.top + 2, ex.y - 28)
          : Math.min(PAD.top + PLOT_H - pillH - 2, ex.y + 11);
        return (
          <g key={`${ex.dayIndex}-${ex.type}-${ex.time}-${idx}`}>
            <circle
              cx={ex.x}
              cy={ex.y}
              r="5"
              fill={isHigh ? '#38BDF8' : '#0F2440'}
              stroke={isHigh ? '#FFFFFF' : '#7DD3FC'}
              strokeWidth="2.1"
            />
            <rect
              x={clampedX - pillW / 2}
              y={pillY}
              width={pillW}
              height={pillH}
              rx="9.5"
              fill={isHigh ? '#0284C7' : '#1E3A5F'}
              stroke={isHigh ? '#7DD3FC' : '#60A5FA'}
              strokeWidth="1.1"
            />
            <text
              x={clampedX}
              y={pillY + 13}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="9.5"
              fontWeight="700"
            >
              {isHigh ? '满' : '干'} {ex.time} {ex.height.toFixed(1)}m
            </text>
          </g>
        );
      })}
    </>
  );
});

export function TideChart({ tide, multiDay, date }: TideChartProps) {
  const uid = useId().replace(/:/g, '');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    scrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, scrollLeft: 0, moved: false });

  const nowParts = useBeijingNow();

  const todayDayIndex = useMemo(
    () => multiDay.days.findIndex((d) => d.date === nowParts.dateStr),
    [multiDay.days, nowParts.dateStr]
  );
  const hasToday = todayDayIndex >= 0;
  const nowHourFloat = hasToday ? todayDayIndex * 24 + nowParts.totalMinutes / 60 : -1;
  const currentSlot = hasToday
    ? Math.min(TOTAL_SLOTS - 1, Math.max(0, Math.round((nowHourFloat * 60) / 15)))
    : 36;

  const [selectedSlot, setSelectedSlot] = useState<number>(() => currentSlot);
  const [dragging, setDragging] = useState(false);

  const {
    slots,
    minH,
    maxH,
    yTicks,
    linePath,
    areaPath,
    extremeDots,
    nowPoint,
    risingBands,
    sunMarkers,
  } = useMemo(() => {
    const rawHourly =
      multiDay.hourly.length >= 169
        ? multiDay.hourly.slice(0, 169).map((p) => p.height)
        : Array.from({ length: 169 }, (_, i) => {
            const src = multiDay.hourly[i] ?? tide.hourly[i % Math.max(1, tide.hourly.length)];
            return src ? src.height : tide.currentHeight;
          });

    const allHeights = [...rawHourly, ...multiDay.extremes.map((e) => e.height)];
    const rawMin = allHeights.length ? Math.min(...allHeights) : 0;
    const rawMax = allHeights.length ? Math.max(...allHeights) : 4;

    const minVal = Math.max(0, Math.floor((rawMin - 0.35) * 2) / 2);
    const maxVal = Math.ceil((rawMax + 0.55) * 2) / 2;
    const span = Math.max(1.0, maxVal - minVal);

    const ticks: number[] = [];
    for (let v = minVal; v <= maxVal + 0.001; v += 0.5) {
      ticks.push(Math.round(v * 10) / 10);
    }

    const xForHour = (h: number) =>
      PAD.left + (Math.min(TOTAL_HOURS, Math.max(0, h)) / TOTAL_HOURS) * PLOT_W;
    const yForHeight = (val: number) => PAD.top + (1 - (val - minVal) / span) * PLOT_H;

    // 672 fifteen-minute interpolated probe slots (0.00h .. 167.75h)
    const slotList = Array.from({ length: TOTAL_SLOTS }, (_, sIdx) => {
      const hourF = sIdx * 0.25;
      const dayIndex = Math.min(6, Math.floor(hourF / 24));
      const hVal = interpolateHeight168(rawHourly, hourF);
      const hPrev = interpolateHeight168(rawHourly, Math.max(0, hourF - 0.25));
      const hNext = interpolateHeight168(rawHourly, Math.min(TOTAL_HOURS, hourF + 0.25));
      const dt = Math.min(TOTAL_HOURS, hourF + 0.25) - Math.max(0, hourF - 0.25) || 0.5;
      const rateMh = Math.round(((hNext - hPrev) / dt) * 100) / 100;
      const trend: 'rising' | 'falling' | 'slack' =
        Math.abs(rateMh) < 0.08 ? 'slack' : rateMh > 0 ? 'rising' : 'falling';

      return {
        slot: sIdx,
        dayIndex,
        minutesTotal: sIdx * 15,
        hourFloat: hourF,
        time: formatSlotHM(sIdx),
        height: hVal,
        heightCm: Math.round(hVal * 100),
        rateMh,
        trend,
        x: xForHour(hourF),
        y: yForHeight(hVal),
      };
    });

    // Smooth lightweight curve using all 169 hourly anchors (0h..168h) — crisp, fast, seamless tail!
    const curvePts: Array<{ x: number; y: number }> = [];
    for (let h = 0; h <= TOTAL_HOURS; h += 1) {
      curvePts.push({ x: xForHour(h), y: yForHeight(rawHourly[h] ?? tide.currentHeight) });
    }
    const line = buildSmoothPath(curvePts);
    const plotBottom = VIEW_H - PAD.bottom;
    const area =
      curvePts.length > 1
        ? `${line} L ${curvePts[curvePts.length - 1].x.toFixed(1)} ${plotBottom.toFixed(1)} L ${curvePts[0].x.toFixed(1)} ${plotBottom.toFixed(1)} Z`
        : '';

    const bands: Array<{ x1: number; x2: number; rising: boolean }> = [];
    let bandStart = 0;
    let bandRising = slotList[0]?.rateMh >= 0;
    for (let i = 1; i < slotList.length; i++) {
      const currRising = slotList[i].rateMh >= 0;
      if (currRising !== bandRising || i === slotList.length - 1) {
        bands.push({
          x1: slotList[bandStart].x,
          x2: i === slotList.length - 1 ? xForHour(TOTAL_HOURS) : slotList[i].x,
          rising: bandRising,
        });
        bandStart = i;
        bandRising = currRising;
      }
    }

    const exDots: ExtremeDotItem[] = multiDay.extremes
      .filter((e) => e.hourFloat >= 0 && e.hourFloat <= TOTAL_HOURS)
      .map((e) => ({
        ...e,
        minutesTotal: Math.round(e.hourFloat * 60),
        x: xForHour(e.hourFloat),
        y: yForHeight(e.height),
      }))
      .sort((a, b) => a.hourFloat - b.hourFloat);

    const nowPt = hasToday
      ? {
          x: xForHour(nowHourFloat),
          y: yForHeight(interpolateHeight168(rawHourly, nowHourFloat)),
        }
      : null;

    const suns: SunMarkerItem[] = [];
    for (const d of multiDay.days.slice(0, 7)) {
      const srMin = parseTimeToMinutes(d.sunrise, -1);
      const ssMin = parseTimeToMinutes(d.sunset, -1);
      if (srMin >= 0) {
        suns.push({
          dayIndex: d.dayIndex,
          kind: 'sunrise',
          time: d.sunrise,
          x: xForHour(d.dayIndex * 24 + srMin / 60),
        });
      }
      if (ssMin >= 0) {
        suns.push({
          dayIndex: d.dayIndex,
          kind: 'sunset',
          time: d.sunset,
          x: xForHour(d.dayIndex * 24 + ssMin / 60),
        });
      }
    }

    return {
      slots: slotList,
      minH: minVal,
      maxH: maxVal,
      yTicks: ticks,
      linePath: line,
      areaPath: area,
      extremeDots: exDots,
      nowPoint: nowPt,
      risingBands: bands,
      sunMarkers: suns,
    };
  }, [multiDay, tide.hourly, tide.currentHeight, hasToday, nowHourFloat]);

  const active = slots[Math.min(TOTAL_SLOTS - 1, Math.max(0, selectedSlot))] ?? slots[0];
  const activeDay = multiDay.days[active?.dayIndex ?? 0] ?? multiDay.days[0];

  const scrollToX = useCallback((targetX: number, smooth: boolean, alignRatio = 0.32) => {
    const el = scrollRef.current;
    if (!el) return;
    const viewW = el.clientWidth || 290;
    const left = Math.max(0, Math.min(CANVAS_W - viewW, targetX - viewW * alignRatio));
    el.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Auto-center "Now" on mount or selected date change
  useEffect(() => {
    const targetSlot = hasToday ? currentSlot : 36;
    setSelectedSlot(targetSlot);
    const targetX = slots[targetSlot]?.x ?? PAD.left;
    const raf = window.requestAnimationFrame(() => {
      scrollToX(targetX, false, 0.32);
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const handleBackToNow = () => {
    const target = hasToday ? currentSlot : 36;
    setSelectedSlot(target);
    scrollToX(slots[target]?.x ?? PAD.left, true, 0.32);
  };

  const handleJumpToDay = (dayIdx: number) => {
    if (dayIdx === todayDayIndex && hasToday) {
      handleBackToNow();
      return;
    }
    const targetSlot = Math.min(TOTAL_SLOTS - 1, dayIdx * 96 + 32); // 08:00 of that day
    setSelectedSlot(targetSlot);
    const dayStartX = PAD.left + ((dayIdx * 24) / TOTAL_HOURS) * PLOT_W;
    scrollToX(dayStartX, true, 0.04);
  };

  // Desktop mouse drag-to-scroll (cleanly separated from click-to-select)
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || e.button !== 0) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
    setDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 5) {
      dragRef.current.moved = true;
    }
    el.scrollLeft = dragRef.current.scrollLeft - dx;
  };

  const stopDrag = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);
  };

  // Tap/Click anywhere on curve selects exact 15-min slot across 168h
  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const ratio = (relX - PAD.left) / PLOT_W;
    const idx = Math.round(Math.min(1, Math.max(0, ratio)) * (TOTAL_SLOTS - 1));
    setSelectedSlot(idx);
  };

  const handleSliderChange = (nextSlot: number) => {
    setSelectedSlot(nextSlot);
    const pt = slots[nextSlot];
    const el = scrollRef.current;
    if (pt && el) {
      const margin = 44;
      if (pt.x < el.scrollLeft + margin || pt.x > el.scrollLeft + el.clientWidth - margin) {
        scrollToX(pt.x, true, 0.42);
      }
    }
  };

  const telemetry = useMemo(() => {
    if (!active) return { nextLabel: '--', fishingTip: '轻点曲线或拖动下方滑块查看潮段建议' };
    const nextEx = extremeDots.find((e) => e.minutesTotal > active.minutesTotal);
    let nextLabel = '已达第 7 天末段';
    let minToNext = 999;
    let nextType: 'high' | 'low' = 'high';

    if (nextEx) {
      minToNext = nextEx.minutesTotal - active.minutesTotal;
      nextType = nextEx.type;
      const exDay = multiDay.days[nextEx.dayIndex];
      const dayPrefix =
        nextEx.dayIndex !== active.dayIndex && exDay ? `${exDay.label}` : '';
      nextLabel = `距${dayPrefix}${nextEx.type === 'high' ? '满潮' : '干潮'} ${formatMinutesGap(minToNext)} (${nextEx.time})`;
    }

    const nearHigh = extremeDots.some(
      (e) => e.type === 'high' && Math.abs(e.minutesTotal - active.minutesTotal) <= 75
    );
    const nearLow = extremeDots.some(
      (e) => e.type === 'low' && Math.abs(e.minutesTotal - active.minutesTotal) <= 75
    );

    let fishingTip = '常规流水段，注意按流速配铅';
    if (nearLow && active.trend !== 'rising') {
      fishingTip = '干潮前后窗口 · 适合赶海与近礁转流守口';
    } else if (nearHigh) {
      fishingTip = '满潮转流窗口 · 岸钓/矶钓黄金鱼口期';
    } else if (active.trend === 'rising' && active.rateMh >= 0.35) {
      fishingTip = '涨潮黄金流段 · 鱼群随活水靠岸积极觅食';
    } else if (active.trend === 'rising') {
      fishingTip = '涨潮初流上升期 · 推荐搜边与打窝诱鱼';
    } else if (active.trend === 'falling' && Math.abs(active.rateMh) >= 0.35) {
      fishingTip = '落潮中段走水快 · 建议选回流湾或加重铅坠';
    } else if (active.trend === 'falling' && nextType === 'low' && minToNext <= 120) {
      fishingTip = '临近低潮退滩 · 赶海准备窗口，注意防滑';
    } else if (active.trend === 'slack') {
      fishingTip = '平潮缓流窗口 · 鱼口轻缓，适合细线探礁底';
    }

    return { nextLabel, fishingTip };
  }, [active, extremeDots, multiDay.days]);

  // Every 4-hour ticks across 0..168h (00:00 / 04:00 / 08:00 / 12:00 / 16:00 / 20:00 — crisp & non-overlapping!)
  const xTicks = useMemo(() => {
    const list: number[] = [];
    for (let h = 0; h <= TOTAL_HOURS; h += 4) {
      list.push(h);
    }
    return list;
  }, []);

  const d0 = multiDay.days[0];
  const d2 = multiDay.days[2];
  const d4 = multiDay.days[4];
  const d6 = multiDay.days[6];

  return (
    <section className="rounded-2xl border border-sky-400/25 bg-[#132946] p-3.5 shadow-[0_8px_28px_rgba(2,8,20,0.4)] sm:p-5">
      {/* Header + Back to Now */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-white sm:text-base">
            未来 7 天潮汐曲线（168h）
          </h2>
          <p className="text-[11px] text-sky-300">
            一屏看清完整涨落周期（10–12h）· 左右顺滑浏览连续 7 天
          </p>
        </div>

        <button
          type="button"
          onClick={handleBackToNow}
          className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-[#6EE7B7] transition hover:bg-emerald-500/35 hover:text-white"
        >
          <LocateFixed className="h-3.5 w-3.5" />
          回到现在
        </button>
      </div>

      {/* Horizontally Swipeable 7-Day Quick Jump Capsule Strip */}
      <div className="no-scrollbar mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {multiDay.days.slice(0, 7).map((d) => {
          const isSelectedDay = active?.dayIndex === d.dayIndex;
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => handleJumpToDay(d.dayIndex)}
              className={`min-h-[34px] shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold transition tabular-nums ${
                isSelectedDay
                  ? 'border-sky-300 bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-xs'
                  : 'border-sky-400/20 bg-[#0D1E36] text-slate-200 hover:border-sky-400/50 hover:text-white'
              }`}
            >
              {d.label} <span className="opacity-85">{d.shortDate}</span>
            </button>
          );
        })}
      </div>

      {/* Live 168h 15-Minute Telemetry HUD (Day + Weekday + ShortDate + Time!) */}
      {active && activeDay && (
        <div className="mt-2.5 rounded-xl border border-sky-400/25 bg-[#0D1E36] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="rounded-lg bg-gradient-to-r from-sky-500 to-cyan-500 px-2 py-0.5 text-xs font-extrabold text-white tabular-nums">
                {activeDay.weekday && activeDay.label !== activeDay.weekday
                  ? `${activeDay.label}·${activeDay.weekday}`
                  : activeDay.label}{' '}
                {activeDay.shortDate} {active.time}
              </span>
              <span className="text-xl font-black tracking-tight text-white tabular-nums">
                {active.height.toFixed(2)}
                <span className="ml-0.5 text-xs font-semibold text-sky-300">m</span>
              </span>
              <span className="text-xs font-semibold text-slate-300 tabular-nums">
                ({active.heightCm} cm)
              </span>
              <span
                className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                  active.trend === 'rising'
                    ? 'border-sky-400/40 bg-sky-500/20 text-[#38BDF8]'
                    : active.trend === 'falling'
                      ? 'border-emerald-400/40 bg-emerald-500/20 text-[#34D399]'
                      : 'border-slate-500/40 bg-slate-700/60 text-slate-200'
                }`}
              >
                {active.trend === 'rising' ? (
                  <ArrowUpRight className="h-3 w-3" />
                ) : active.trend === 'falling' ? (
                  <ArrowDownRight className="h-3 w-3" />
                ) : (
                  <Minus className="h-3 w-3" />
                )}
                {active.rateMh >= 0 ? `+${active.rateMh.toFixed(2)}` : active.rateMh.toFixed(2)} m/h
              </span>
            </div>

            <div className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-200 tabular-nums">
              <Clock className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span>{telemetry.nextLabel}</span>
            </div>
          </div>

          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#FDE68A]">
            <Compass className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
            <span>{telemetry.fishingTip}</span>
          </div>
        </div>
      )}

      {/* Split Layout: Compact Clip-Free Left Y-Axis (54px/58px) + Tall 400px/450px 7-Day Compact-X Canvas */}
      <div className="mt-3 flex overflow-hidden rounded-xl border border-sky-400/20 bg-[#0B1C33]">
        {/* Clip-Free Fixed Left Y-Axis Column (54px mobile / 58px desktop, native crisp HTML!) */}
        <div
          className="relative z-10 h-[400px] w-[54px] shrink-0 overflow-visible border-r border-sky-400/25 bg-[#0F2440] shadow-[4px_0_12px_-4px_rgba(2,8,20,0.6)] select-none sm:h-[450px] sm:w-[58px]"
          aria-hidden="true"
        >
          {yTicks.map((val, i) => {
            const y = PAD.top + (1 - (val - minH) / Math.max(0.5, maxH - minH)) * PLOT_H;
            const topPct = (y / VIEW_H) * 100;
            const isInt = Math.abs(val - Math.round(val)) < 0.01;
            return (
              <span
                key={i}
                style={{ top: `${topPct}%` }}
                className={`absolute right-1.5 left-0.5 -translate-y-1/2 text-right leading-none whitespace-nowrap tabular-nums ${
                  isInt
                    ? 'text-[11px] font-bold text-[#F8FAFC]'
                    : 'text-[10px] font-medium text-[#93C5FD]'
                }`}
              >
                {val.toFixed(1)}m
              </span>
            );
          })}
        </div>

        {/* Wide 168-Hour Compact-X (25px/h => 4238px) Tall-Y (400/450px) Scrollable Canvas */}
        <div
          ref={scrollRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDrag}
          onMouseLeave={stopDrag}
          className={`scrollbar-thin flex-1 overflow-x-auto ${
            dragging ? 'cursor-grabbing select-none' : 'cursor-grab scroll-smooth'
          }`}
        >
          <div style={{ width: CANVAS_W }}>
            <svg
              width={CANVAS_W}
              viewBox={`0 0 ${CANVAS_W} ${VIEW_H}`}
              preserveAspectRatio="none"
              onClick={handleSvgClick}
              className="block h-[400px] w-full sm:h-[450px]"
              role="img"
              aria-label="未来7天168小时连续潮汐曲线图"
            >
              <TideStaticLayers
                uid={uid}
                days={multiDay.days}
                yTicks={yTicks}
                minH={minH}
                maxH={maxH}
                xTicks={xTicks}
                risingBands={risingBands}
                sunMarkers={sunMarkers}
                areaPath={areaPath}
                linePath={linePath}
                extremeDots={extremeDots}
                nowPoint={nowPoint}
              />

              {/* Lightweight Selected 168h 15-Minute Probe Cursor */}
              {active && (
                <g>
                  <line
                    x1={active.x}
                    x2={active.x}
                    y1={PAD.top}
                    y2={PAD.top + PLOT_H}
                    stroke="#FBBF24"
                    strokeWidth="1.8"
                    strokeOpacity="0.9"
                  />
                  <circle cx={active.x} cy={active.y} r="9.5" fill="#FBBF24" fillOpacity="0.26" />
                  <circle
                    cx={active.x}
                    cy={active.y}
                    r="5"
                    fill="#FBBF24"
                    stroke="#FFFFFF"
                    strokeWidth="2.1"
                  />
                </g>
              )}
            </svg>
          </div>
        </div>
      </div>

      {/* 168-Hour Precision 15-Minute Scrubber Slider (0..671) */}
      <div className="mt-3 rounded-xl border border-sky-400/20 bg-[#0D1E36] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
          <span className="text-sky-300">168h 精确时刻探针（每 15 分钟）</span>
          <span className="font-bold text-[#FBBF24] tabular-nums">
            {activeDay?.label} {activeDay?.shortDate} {active?.time ?? '00:00'}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={TOTAL_SLOTS - 1}
          step={1}
          value={selectedSlot}
          onChange={(e) => handleSliderChange(Number(e.target.value))}
          aria-label="精确选择未来7天每15分钟潮汐时刻"
          className="mt-2 h-2 w-full cursor-pointer appearance-none rounded-lg bg-[#1C385E] accent-[#38BDF8]"
        />
        <div className="mt-1.5 flex items-center justify-between text-[10px] font-semibold text-sky-300 tabular-nums">
          <span>{d0 ? `${d0.label} ${d0.shortDate}` : '第1天'}</span>
          <span>{d2 ? `${d2.label} ${d2.shortDate}` : '第3天'}</span>
          <span>{d4 ? `${d4.label} ${d4.shortDate}` : '第5天'}</span>
          <span>{d6 ? `${d6.label} ${d6.shortDate}` : '第7天'}</span>
        </div>
      </div>

      {/* Legend */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-0.5 text-[10.5px] text-sky-300">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-3.5 rounded-xs border border-sky-400/40 bg-sky-400/20" />
            涨潮区
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-3.5 rounded-xs border border-slate-500/40 bg-[#081426]" />
            落潮区
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#FBBF24]" />
            日出 / 日落 / 探针
          </span>
        </div>
        <span>7天 168h 紧凑长卷 · 0.5m 网格</span>
      </div>
    </section>
  );
}
