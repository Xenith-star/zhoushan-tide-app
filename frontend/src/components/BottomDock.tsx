import { CalendarDays, CloudSun, Fish, MapPin, Waves, Wind } from 'lucide-react';

export type MainTab = 'weather' | 'tide' | 'fishing' | 'wind' | 'calendar' | 'spots';

interface BottomDockProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
}

/**
 * v1.4 Deep Ocean Glassmorphism Bottom Dock with >=44px thumb touch targets & safe-area-inset-bottom
 */
const NAV_ITEMS: Array<{ id: MainTab; label: string; icon: typeof Waves }> = [
  { id: 'weather', label: '天气', icon: CloudSun },
  { id: 'tide', label: '潮汐', icon: Waves },
  { id: 'fishing', label: '鱼情', icon: Fish },
  { id: 'wind', label: '风浪', icon: Wind },
  { id: 'calendar', label: '日历', icon: CalendarDays },
  { id: 'spots', label: '钓点', icon: MapPin },
];

export function BottomDock({ activeTab, onSelectTab }: BottomDockProps) {
  return (
    <div className="safe-bottom pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2.5 pb-2.5 sm:pb-4">
      <nav
        aria-label="主功能导航"
        className="pointer-events-auto mx-auto grid max-w-lg grid-cols-6 gap-1 rounded-2xl border border-sky-400/30 bg-[#0B1C33]/94 p-1.5 shadow-[0_12px_32px_rgba(2,8,20,0.65)] backdrop-blur-xl"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-all active:scale-95 ${
                active
                  ? 'bg-gradient-to-b from-sky-500 to-cyan-500 text-white shadow-[0_4px_14px_rgba(14,165,233,0.45)]'
                  : 'text-slate-200/90 hover:bg-sky-400/15 hover:text-white'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon className={`h-[18px] w-[18px] ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
              <span className={`text-[10.5px] leading-tight whitespace-nowrap ${active ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
