import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import type { CalendarResponse, Station, TideClass } from '../../types/api';
import { apiClient } from '../../services/api';
import { buildOfflineCalendar } from '../../services/derive';
import {
  getBeijingMonthString,
  shiftMonthString,
} from '../../services/constants';
import { useBeijingNow } from '../../hooks/useBeijingNow';

interface CalendarPageProps {
  stationId: string;
  stations: Station[];
  selectedDate: string;
  onSelectDateAndGoTide: (date: string) => void;
}

type CalendarDisplayMode = 'calendar' | 'range';

const WEEKDAY_HEADERS = ['日', '一', '二', '三', '四', '五', '六'];

function getTideClassColor(tc: TideClass): {
  pillBg: string;
  barBg: string;
  text: string;
} {
  if (tc === '大潮') {
    return {
      pillBg: 'bg-[#EF6C6C] text-white',
      barBg: 'bg-[#EF6C6C]',
      text: 'text-[#FCA5A5]',
    };
  }
  if (tc === '中潮') {
    return {
      pillBg: 'bg-[#3B82F6] text-white',
      barBg: 'bg-[#60A5FA]',
      text: 'text-[#93C5FD]',
    };
  }
  return {
    pillBg: 'bg-[#10B981] text-white',
    barBg: 'bg-[#34D399]',
    text: 'text-[#6EE7B7]',
  };
}

export function CalendarPage({
  stationId,
  stations,
  selectedDate,
  onSelectDateAndGoTide,
}: CalendarPageProps) {
  const { dateStr: today } = useBeijingNow();
  const currentMonth = getBeijingMonthString(0);

  const [month, setMonth] = useState<string>(() => selectedDate.slice(0, 7) || currentMonth);
  const [mode, setMode] = useState<CalendarDisplayMode>('calendar');
  const [calendarData, setCalendarData] = useState<CalendarResponse>(() =>
    buildOfflineCalendar(stationId, selectedDate.slice(0, 7) || currentMonth, stations)
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [usingFallback, setUsingFallback] = useState<boolean>(false);

  useEffect(() => {
    const controller = new AbortController();
    const localFallback = buildOfflineCalendar(stationId, month, stations);
    setCalendarData(localFallback);
    setLoading(true);

    apiClient
      .getCalendar(stationId, month, controller.signal)
      .then((res) => {
        if (res && Array.isArray(res.days) && res.days.length > 0) {
          setCalendarData(res);
          setUsingFallback(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setUsingFallback(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [stationId, month, stations]);

  const [yearNum, monthNum] = month.split('-').map(Number);

  const leadingEmpty = useMemo(() => {
    const first = calendarData.days[0];
    if (!first) return 0;
    return Math.max(0, Math.min(6, first.weekday));
  }, [calendarData.days]);

  const maxRangeInMonth = useMemo(() => {
    return Math.max(3.6, ...calendarData.days.map((d) => d.tidalRange));
  }, [calendarData.days]);

  const stats = useMemo(() => {
    let spring = 0;
    let medium = 0;
    let neap = 0;
    let maxDay = calendarData.days[0];
    for (const d of calendarData.days) {
      if (d.tideClass === '大潮') spring++;
      else if (d.tideClass === '中潮') medium++;
      else neap++;
      if (!maxDay || d.tidalRange > maxDay.tidalRange) maxDay = d;
    }
    return { spring, medium, neap, maxDay };
  }, [calendarData.days]);

  return (
    <div className="space-y-3.5">
      {/* Main Monthly Tide Calendar Card */}
      <section className="rounded-2xl border border-sky-400/20 bg-[#132946] p-4 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonthString(m, -1))}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-sky-400/25 bg-[#0D1E36] text-sky-200 transition hover:border-sky-400/50 hover:bg-sky-500/20 hover:text-white"
              aria-label="上个月"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="min-w-[108px] text-center">
              <div className="text-sm font-extrabold text-white tabular-nums">
                {yearNum}年{monthNum}月
              </div>
              <div className="text-[10.5px] text-sky-300">
                {calendarData.stationName}
                {loading ? ' · 加载中' : usingFallback ? ' · 本地推算' : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonthString(m, 1))}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-sky-400/25 bg-[#0D1E36] text-sky-200 transition hover:border-sky-400/50 hover:bg-sky-500/20 hover:text-white"
              aria-label="下个月"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {month !== currentMonth && (
              <button
                type="button"
                onClick={() => setMonth(currentMonth)}
                className="ml-1 rounded-lg bg-sky-500/20 px-2 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/35 hover:text-white"
              >
                本月
              </button>
            )}
          </div>

          <div className="inline-flex rounded-xl border border-sky-400/20 bg-[#0D1E36] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('calendar')}
              className={`rounded-lg px-3 py-1 font-bold transition ${
                mode === 'calendar'
                  ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              日历
            </button>
            <button
              type="button"
              onClick={() => setMode('range')}
              className={`rounded-lg px-3 py-1 font-bold transition ${
                mode === 'range'
                  ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              潮差
            </button>
          </div>
        </div>

        {/* Legend Row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-y border-sky-400/15 py-2 text-[11px]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-100">
              <span className="h-2.5 w-2.5 rounded-full bg-[#EF6C6C]" />
              大潮
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-slate-100">
              <span className="h-2.5 w-2.5 rounded-full bg-[#3B82F6]" />
              中潮
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-slate-100">
              <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
              小潮
            </span>
          </div>
          <span className="text-[10.5px] text-sky-300">点击任意日期查看当日潮汐</span>
        </div>

        {/* Weekday Headers */}
        <div className="mt-2.5 grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-300">
          {WEEKDAY_HEADERS.map((w, idx) => (
            <div
              key={w}
              className={`py-1 ${idx === 0 || idx === 6 ? 'text-[#38BDF8]' : ''}`}
            >
              周{w}
            </div>
          ))}
        </div>

        {/* 7-Column Calendar Grid */}
        <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-1.5">
          {Array.from({ length: leadingEmpty }, (_, i) => (
            <div key={`empty-${i}`} className="min-h-[76px] sm:min-h-[84px]" />
          ))}

          {calendarData.days.map((item) => {
            const isToday = item.date === today;
            const isSelected = item.date === selectedDate;
            const colors = getTideClassColor(item.tideClass);
            const isSpecialLunar =
              item.lunarDay === '初一' ||
              item.lunarDay === '十五' ||
              item.lunarDay.includes('月');
            const rangePct = Math.max(
              22,
              Math.min(100, Math.round((item.tidalRange / maxRangeInMonth) * 100))
            );

            return (
              <button
                key={item.date}
                type="button"
                onClick={() => onSelectDateAndGoTide(item.date)}
                className={`group flex min-h-[76px] flex-col items-center justify-between rounded-xl border px-1 py-1.5 text-center transition sm:min-h-[84px] ${
                  isSelected
                    ? 'border-sky-400 bg-sky-500/22 ring-1 ring-sky-400/60'
                    : 'border-sky-400/15 bg-[#0D1E36] hover:border-sky-400/45 hover:bg-[#173357]'
                }`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold tabular-nums ${
                    isToday
                      ? 'bg-gradient-to-b from-sky-400 to-cyan-500 text-white shadow-xs'
                      : 'text-white group-hover:text-sky-200'
                  }`}
                >
                  {item.day}
                </span>

                <span
                  className={`max-w-full truncate text-[9.5px] leading-none ${
                    isSpecialLunar ? 'font-bold text-[#FBBF24]' : 'text-sky-300'
                  }`}
                >
                  {item.lunarDay}
                </span>

                {mode === 'calendar' ? (
                  <span
                    className={`w-full max-w-[46px] rounded-full py-0.5 text-[9.5px] font-extrabold leading-none ${colors.pillBg}`}
                  >
                    {item.tideClass}
                  </span>
                ) : (
                  <div className="w-full px-0.5">
                    <div className={`text-[9.5px] font-bold leading-none tabular-nums ${colors.text}`}>
                      {item.tidalRange.toFixed(1)}m
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#081426]">
                      <div
                        className={`h-full rounded-full ${colors.barBg}`}
                        style={{ width: `${rangePct}%` }}
                      />
                    </div>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Compact Monthly Tide Summary */}
      <section className="rounded-2xl border border-sky-400/20 bg-[#132946] p-4 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="mb-2.5 flex items-center gap-1.5 text-xs font-extrabold text-white">
          <CalendarDays className="h-4 w-4 text-[#38BDF8]" />
          <span>{monthNum} 月潮汛统计</span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          <div className="rounded-xl border border-red-400/30 bg-red-500/15 px-2 py-2.5">
            <div className="text-[10.5px] text-red-200">大潮天数</div>
            <div className="mt-0.5 text-base font-extrabold text-[#FCA5A5] tabular-nums">
              {stats.spring}天
            </div>
          </div>
          <div className="rounded-xl border border-sky-400/30 bg-sky-500/15 px-2 py-2.5">
            <div className="text-[10.5px] text-sky-200">中潮天数</div>
            <div className="mt-0.5 text-base font-extrabold text-[#7DD3FC] tabular-nums">
              {stats.medium}天
            </div>
          </div>
          <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-2 py-2.5">
            <div className="text-[10.5px] text-emerald-200">小潮天数</div>
            <div className="mt-0.5 text-base font-extrabold text-[#6EE7B7] tabular-nums">
              {stats.neap}天
            </div>
          </div>
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/15 px-2 py-2.5">
            <div className="text-[10.5px] text-amber-200">最大潮差</div>
            <div className="mt-0.5 text-sm font-extrabold text-[#FDE68A] tabular-nums">
              {stats.maxDay ? `${stats.maxDay.tidalRange.toFixed(1)}m` : '--'}
            </div>
            {stats.maxDay && (
              <div className="text-[10px] text-amber-100 tabular-nums">{stats.maxDay.day}日</div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
