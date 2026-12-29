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

  if (days.length === 0) return null;

  return (
    <section
      aria-label="未来7天日期与渔情选择"
      className="no-scrollbar overflow-x-auto rounded-2xl border border-sky-400/20 bg-[#132946] p-1.5 shadow-[0_6px_22px_rgba(2,8,20,0.32)]"
    >
      <div className="grid min-w-[336px] grid-cols-7 gap-1">
        {days.slice(0, 7).map((item) => {
          const active = item.date === selectedDate;
          const isToday = item.date === today;
          return (
            <button
              key={item.date}
              type="button"
              onClick={() => onSelectDate(item.date)}
              className={`flex flex-col items-center rounded-xl px-1 py-2 text-center transition ${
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
