import { useEffect, useRef, useState } from 'react';
import type { WeekSummaryItem } from '../types/api';
import { useBeijingNow } from '../hooks/useBeijingNow';
import { WeatherIcon } from './ui/WeatherIcon';

interface WeekDateStripProps {
  days: WeekSummaryItem[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
}

function scorePillClass(score: number, active: boolean): string {
  if (active) {
    return 'bg-white/25 text-white';
  }
  if (score <= 37) {
    return 'bg-red-500/25 text-[#FCA5A5]';
  }
  if (score >= 80) {
    return 'bg-emerald-500/25 text-[#4ADE80]';
  }
  if (score >= 68) {
    return 'bg-yellow-400/25 text-[#FDE047]';
  }
  if (score >= 52) {
    return 'bg-orange-500/25 text-[#FB923C]';
  }
  return 'bg-orange-600/25 text-[#FF7A59]';
}

export function WeekDateStrip({ days, selectedDate, onSelectDate }: WeekDateStripProps) {
  const { dateStr: today } = useBeijingNow();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dragRef = useRef({ active: false, startX: 0, scrollLeft: 0, moved: false });
  const [dragging, setDragging] = useState(false);

  const visibleDays = days.slice(0, 15);

  // Smoothly scroll active date pill into view when date changes externally (e.g. from Calendar)
  useEffect(() => {
    const btn = itemRefs.current[selectedDate];
    if (btn && scrollRef.current) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [selectedDate]);

  if (visibleDays.length === 0) return null;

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
    if (Math.abs(dx) > 5) dragRef.current.moved = true;
    el.scrollLeft = dragRef.current.scrollLeft - dx;
  };

  const stopDrag = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);
  };

  return (
    <section
      aria-label="未来15天日期与渔情选择"
      className="relative overflow-hidden rounded-2xl border border-sky-400/20 bg-[#132946] px-1.5 pt-1.5 pb-1 shadow-[0_6px_22px_rgba(2,8,20,0.32)]"
    >
      <div
        ref={scrollRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopDrag}
        onMouseLeave={stopDrag}
        className={`scrollbar-thin flex gap-1 overflow-x-auto pb-1.5 ${
          dragging ? 'cursor-grabbing select-none' : 'cursor-grab'
        }`}
      >
        {visibleDays.map((item) => {
          const active = item.date === selectedDate;
          const isToday = item.date === today;
          return (
            <button
              key={item.date}
              ref={(el) => {
                itemRefs.current[item.date] = el;
              }}
              type="button"
              onClick={() => {
                if (dragRef.current.moved) {
                  dragRef.current.moved = false;
                  return;
                }
                onSelectDate(item.date);
              }}
              className={`flex min-w-[54px] shrink-0 flex-col items-center rounded-xl px-1.5 py-2 text-center transition sm:min-w-[66px] ${
                active
                  ? 'bg-gradient-to-b from-sky-500 to-cyan-600 text-white shadow-[0_4px_14px_rgba(14,165,233,0.4)]'
                  : 'bg-transparent text-slate-100 hover:bg-sky-400/12'
              }`}
            >
              <span
                className={`text-[11px] font-bold leading-none whitespace-nowrap ${
                  active ? 'text-white' : isToday ? 'text-sky-300' : 'text-slate-100'
                }`}
              >
                {item.label}
              </span>
              <span
                className={`mt-1 text-[10px] leading-none tabular-nums ${
                  active ? 'text-sky-100' : 'text-sky-300'
                }`}
              >
                {item.shortDate}
              </span>
              <div className="my-1.5 flex h-6 w-6 items-center justify-center">
                <WeatherIcon icon={item.icon} condition={item.condition} size={22} />
              </div>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${scorePillClass(
                  item.score,
                  active
                )}`}
              >
                {item.score}分
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
