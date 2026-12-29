import { AlertTriangle, CheckCircle2, CloudOff, Radio, ShieldAlert } from 'lucide-react';
import type { FishingLevel, SourceMode } from '../../types/api';

export function getSourceModeMeta(mode: SourceMode | string): {
  label: string;
  className: string;
  icon: 'live' | 'fallback' | 'offline';
} {
  switch (mode) {
    case 'qweather':
      return {
        label: '和风实况',
        className: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
        icon: 'live',
      };
    case 'fallback-live':
      return {
        label: '免费实况',
        className: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
        icon: 'live',
      };
    case 'fallback-offline':
      return {
        label: '后端离线',
        className: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
        icon: 'fallback',
      };
    default:
      return {
        label: '本地离线',
        className: 'bg-slate-600/40 text-slate-200 border-slate-400/35',
        icon: 'offline',
      };
  }
}

export function SourceBadge({ mode }: { mode: SourceMode | string }) {
  const info = getSourceModeMeta(mode);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${info.className}`}
    >
      {info.icon === 'live' ? (
        <Radio className="h-3 w-3" />
      ) : info.icon === 'fallback' ? (
        <AlertTriangle className="h-3 w-3" />
      ) : (
        <CloudOff className="h-3 w-3" />
      )}
      {info.label}
    </span>
  );
}

/**
 * Unified v1.3 Fishing Score Theme (deep-ocean high-contrast):
 * - 爆护 (>=84 / excellent): bright emerald green (#10B981 / #34D399)
 * - 有口 (>=72 / good): vibrant green (#22C55E / #4ADE80)
 * - 一般 (>=58 / fair): bright amber (#FBBF24)
 * - 偏弱 (<58 / poor): warm orange (#FB923C)
 * - 谨慎 (danger / <=25): coral red (#F87171)
 */
export function getScoreTheme(level: FishingLevel | string, score: number): {
  text: string;
  bg: string;
  border: string;
  bar: string;
  ring: string;
  fishColor: string;
  label: string;
} {
  if (level === 'danger' || score <= 37) {
    return {
      text: 'text-[#F87171]',
      bg: 'bg-red-500/20',
      border: 'border-red-400/45',
      bar: 'bg-[#F87171]',
      ring: '#F87171',
      fishColor: '#F87171',
      label: '谨慎出钓',
    };
  }
  if (level === 'excellent' || score >= 84) {
    return {
      text: 'text-[#34D399]',
      bg: 'bg-emerald-500/20',
      border: 'border-emerald-400/45',
      bar: 'bg-[#10B981]',
      ring: '#10B981',
      fishColor: '#34D399',
      label: '爆护窗口',
    };
  }
  if (level === 'good' || score >= 72) {
    return {
      text: 'text-[#4ADE80]',
      bg: 'bg-green-500/20',
      border: 'border-green-400/45',
      bar: 'bg-[#22C55E]',
      ring: '#22C55E',
      fishColor: '#4ADE80',
      label: '有口推荐',
    };
  }
  if (level === 'fair' || score >= 58) {
    return {
      text: 'text-[#FBBF24]',
      bg: 'bg-amber-500/20',
      border: 'border-amber-400/40',
      bar: 'bg-[#FBBF24]',
      ring: '#FBBF24',
      fishColor: '#FBBF24',
      label: '一般可钓',
    };
  }
  return {
    text: 'text-[#FB923C]',
    bg: 'bg-orange-500/20',
    border: 'border-orange-400/40',
    bar: 'bg-[#FB923C]',
    ring: '#FB923C',
    fishColor: '#FB923C',
    label: '鱼口偏弱',
  };
}

export function getSpeciesRatingTheme(label: string, score: number): {
  text: string;
  pill: string;
  bar: string;
  fishColor: string;
  danger: boolean;
} {
  if (label === '谨慎' || score <= 37) {
    return {
      text: 'text-[#F87171]',
      pill: 'bg-red-500/20 text-[#FCA5A5] border-red-400/45',
      bar: 'bg-[#F87171]',
      fishColor: '#F87171',
      danger: true,
    };
  }
  if (label === '爆护' || score >= 84) {
    return {
      text: 'text-[#34D399]',
      pill: 'bg-emerald-500/20 text-[#6EE7B7] border-emerald-400/45',
      bar: 'bg-[#10B981]',
      fishColor: '#34D399',
      danger: false,
    };
  }
  if (label === '有口' || score >= 72) {
    return {
      text: 'text-[#4ADE80]',
      pill: 'bg-green-500/20 text-[#86EFAC] border-green-400/45',
      bar: 'bg-[#22C55E]',
      fishColor: '#4ADE80',
      danger: false,
    };
  }
  if (label === '一般' || score >= 58) {
    return {
      text: 'text-[#FBBF24]',
      pill: 'bg-amber-500/20 text-[#FDE68A] border-amber-400/40',
      bar: 'bg-[#FBBF24]',
      fishColor: '#FBBF24',
      danger: false,
    };
  }
  return {
    text: 'text-[#FB923C]',
    pill: 'bg-orange-500/20 text-[#FDBA74] border-orange-400/40',
    bar: 'bg-[#FB923C]',
    fishColor: '#FB923C',
    danger: false,
  };
}

export function getSuitabilityStyle(suitability: string): string {
  if (suitability.includes('禁') || suitability.includes('不建议') || suitability.includes('危') || suitability.includes('停') || suitability.includes('谨慎')) {
    return 'bg-red-500/20 text-[#FCA5A5] border-red-400/45';
  }
  if (
    suitability.includes('爆护') ||
    suitability.includes('强烈') ||
    suitability.includes('推荐') ||
    suitability.includes('主攻') ||
    suitability === '极高' ||
    suitability === '高'
  ) {
    return 'bg-emerald-500/20 text-[#6EE7B7] border-emerald-400/45';
  }
  if (suitability.includes('有口') || suitability.includes('适宜') || suitability.includes('适合') || suitability === '中') {
    return 'bg-green-500/20 text-[#86EFAC] border-green-400/45';
  }
  return 'bg-amber-500/20 text-[#FDE68A] border-amber-400/35';
}

export function SafetyRedlineBanner({
  reasons,
  compact = false,
}: {
  reasons: string[];
  compact?: boolean;
}) {
  return (
    <div
      role="alert"
      className={`rounded-2xl border border-red-400/50 bg-gradient-to-r from-red-950/90 via-red-900/75 to-[#1F1630] text-red-100 shadow-[0_6px_22px_rgba(220,38,38,0.28)] ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/25 text-[#FCA5A5] ring-1 ring-red-400/40">
          <ShieldAlert className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-extrabold tracking-tight text-white sm:text-base">
              安全红线警示：不建议出海 / 下礁
            </h3>
            <span className="rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-bold text-white">
              高风险海况
            </span>
          </div>
          {reasons.length > 0 ? (
            <ul className="mt-1.5 space-y-1 text-xs text-red-100 sm:text-sm">
              {reasons.map((reason, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#FCA5A5]" />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-red-100 sm:text-sm">
              当前风浪、能见度或气象预警触发安全红线，请暂停涉海与矶钓活动。
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function StatusNoticeBanner({
  message,
  onRetry,
  loading,
}: {
  message: string;
  onRetry: () => void;
  loading?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-amber-400/35 bg-amber-950/55 px-4 py-3 text-xs text-amber-100 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" />
        <p className="leading-relaxed">{message}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        disabled={loading}
        className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border border-amber-400/45 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/35 disabled:opacity-50 sm:self-center"
      >
        {loading ? '正在重连…' : '重试连接'}
      </button>
    </div>
  );
}

export function OkPill({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
      <CheckCircle2 className="h-3.5 w-3.5" />
      {text}
    </span>
  );
}
