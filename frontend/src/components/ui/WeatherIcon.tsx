import { useId } from 'react';

export type WeatherKind = 'sunny' | 'partly-cloudy' | 'overcast' | 'rain' | 'thunder' | 'fog';

export function resolveWeatherKind(icon?: string, condition?: string): WeatherKind {
  const s = `${icon ?? ''} ${condition ?? ''}`.toLowerCase();
  if (s.includes('thunder') || s.includes('storm') || s.includes('雷')) {
    return 'thunder';
  }
  if (s.includes('rain') || s.includes('shower') || s.includes('drizzle') || s.includes('雨')) {
    return 'rain';
  }
  if (s.includes('fog') || s.includes('mist') || s.includes('haze') || s.includes('雾') || s.includes('霾')) {
    return 'fog';
  }
  if (s.includes('overcast') || s.includes('阴')) {
    return 'overcast';
  }
  if (s.includes('cloud') || s.includes('多云') || s.includes('少云')) {
    return 'partly-cloudy';
  }
  if (s.includes('sun') || s.includes('clear') || s.includes('晴')) {
    return 'sunny';
  }
  return 'partly-cloudy';
}

interface WeatherIconProps {
  icon?: string;
  condition?: string;
  size?: number;
  className?: string;
}

/**
 * Crisp multi-color SVG weather icons (晴 / 多云 / 阴 / 雨 / 雷阵雨 / 雾)
 */
export function WeatherIcon({ icon, condition, size = 24, className = '' }: WeatherIconProps) {
  const uid = useId().replace(/:/g, '');
  const kind = resolveWeatherKind(icon, condition);

  if (kind === 'sunny') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label={condition || '晴'}
      >
        <defs>
          <radialGradient id={`sun-${uid}`} cx="40%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="65%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#EA580C" />
          </radialGradient>
        </defs>
        <g stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round">
          <line x1="18" y1="3.5" x2="18" y2="7.2" />
          <line x1="18" y1="28.8" x2="18" y2="32.5" />
          <line x1="3.5" y1="18" x2="7.2" y2="18" />
          <line x1="28.8" y1="18" x2="32.5" y2="18" />
          <line x1="7.7" y1="7.7" x2="10.4" y2="10.4" />
          <line x1="25.6" y1="25.6" x2="28.3" y2="28.3" />
          <line x1="28.3" y1="7.7" x2="25.6" y2="10.4" />
          <line x1="10.4" y1="25.6" x2="7.7" y2="28.3" />
        </g>
        <circle cx="18" cy="18" r="8.2" fill={`url(#sun-${uid})`} />
        <circle cx="15.5" cy="15.2" r="2.2" fill="#FEF9C3" fillOpacity="0.65" />
      </svg>
    );
  }

  if (kind === 'partly-cloudy') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label={condition || '多云'}
      >
        <defs>
          <radialGradient id={`pcsun-${uid}`} cx="40%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="100%" stopColor="#F59E0B" />
          </radialGradient>
          <linearGradient id={`pccloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#E0F2FE" />
            <stop offset="100%" stopColor="#93C5FD" />
          </linearGradient>
        </defs>
        {/* Warm sun peeking top-right */}
        <g stroke="#FBBF24" strokeWidth="1.9" strokeLinecap="round">
          <line x1="23.5" y1="4.5" x2="23.5" y2="6.8" />
          <line x1="31.5" y1="12.5" x2="29.2" y2="12.5" />
          <line x1="29.2" y1="6.8" x2="27.6" y2="8.4" />
          <line x1="17.8" y1="6.8" x2="19.4" y2="8.4" />
        </g>
        <circle cx="23.5" cy="13" r="6" fill={`url(#pcsun-${uid})`} />
        {/* Soft sky-blue cloud */}
        <path
          d="M10.5 28.5H25.2C28.4 28.5 31 26 31 22.9C31 20.1 28.9 17.8 26.2 17.4C25.3 13.7 22 11 18 11C13.6 11 10 14.3 9.6 18.6C6.9 19.1 5 21.3 5 24C5 26.5 7.4 28.5 10.5 28.5Z"
          fill={`url(#pccloud-${uid})`}
          stroke="#60A5FA"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (kind === 'overcast') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label={condition || '阴'}
      >
        <defs>
          <linearGradient id={`ovback-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>
          <linearGradient id={`ovfront-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F1F5F9" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>
        </defs>
        <path
          d="M15 21.5H28.5C30.8 21.5 32.5 19.8 32.5 17.6C32.5 15.6 31 14 29 13.7C28.3 10.9 25.8 8.8 22.8 8.8C19.5 8.8 16.8 11.3 16.5 14.5"
          fill={`url(#ovback-${uid})`}
        />
        <path
          d="M9.5 28.5H24.8C27.9 28.5 30.5 26 30.5 23C30.5 20.2 28.4 18 25.7 17.6C24.8 14 21.6 11.4 17.7 11.4C13.3 11.4 9.7 14.7 9.4 18.9C6.8 19.4 5 21.6 5 24.1C5 26.6 7 28.5 9.5 28.5Z"
          fill={`url(#ovfront-${uid})`}
          stroke="#64748B"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (kind === 'rain') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label={condition || '小雨'}
      >
        <defs>
          <linearGradient id={`rncloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="100%" stopColor="#60A5FA" />
          </linearGradient>
        </defs>
        <path
          d="M9.8 22.5H25.2C28.2 22.5 30.5 20.3 30.5 17.5C30.5 15 28.6 12.9 26 12.6C25.2 9.3 22.2 6.8 18.5 6.8C14.4 6.8 11 9.8 10.6 13.7C8 14.2 6 16.2 6 18.7C6 20.9 7.7 22.5 9.8 22.5Z"
          fill={`url(#rncloud-${uid})`}
          stroke="#3B82F6"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <g stroke="#0284C7" strokeWidth="2.2" strokeLinecap="round">
          <line x1="12.5" y1="26" x2="10.8" y2="30.8" />
          <line x1="18.5" y1="25.5" x2="16.8" y2="31.5" />
          <line x1="24.5" y1="26" x2="22.8" y2="30.8" />
        </g>
      </svg>
    );
  }

  if (kind === 'thunder') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label={condition || '雷阵雨'}
      >
        <defs>
          <linearGradient id={`thcloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#94A3B8" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
        </defs>
        <path
          d="M9.8 21.8H25.5C28.3 21.8 30.5 19.7 30.5 17C30.5 14.6 28.6 12.6 26.1 12.3C25.3 9 22.3 6.6 18.7 6.6C14.6 6.6 11.2 9.6 10.8 13.4C8.1 13.9 6 15.9 6 18.3C6 20.3 7.7 21.8 9.8 21.8Z"
          fill={`url(#thcloud-${uid})`}
        />
        <path
          d="M19.5 17.5L15 25H18.8L16.8 32L23.5 23.2H19.4L21.5 17.5H19.5Z"
          fill="#FBBF24"
          stroke="#D97706"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
        <line x1="11.5" y1="25.5" x2="10.2" y2="29.5" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
        <line x1="26" y1="25.5" x2="24.7" y2="29.5" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  // fog
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-label={condition || '雾'}
    >
      <circle cx="18" cy="14" r="6" fill="#FDE68A" fillOpacity="0.85" />
      <path
        d="M10.5 18.5H25.5C27.5 18.5 29 17 29 15.2C29 13.5 27.6 12.1 25.9 12C25.2 9.6 23 7.8 20.3 7.8C17.2 7.8 14.7 10.1 14.5 13C12.3 13.2 10.5 14.9 10.5 17.1V18.5Z"
        fill="#E0F2FE"
        stroke="#7DD3FC"
        strokeWidth="1"
      />
      <g strokeLinecap="round" strokeWidth="2.4">
        <line x1="6" y1="22.5" x2="28" y2="22.5" stroke="#7DD3FC" />
        <line x1="9" y1="26.5" x2="30" y2="26.5" stroke="#38BDF8" />
        <line x1="7" y1="30.5" x2="25" y2="30.5" stroke="#94A3B8" />
      </g>
    </svg>
  );
}

/**
 * Small crisp fish icon for fishing activity level indicators.
 * Only active slots receive the semantic color (emerald/green/amber/orange/red);
 * inactive slots stay muted slate so e.g. 谨慎 (1 fish) renders 1 red + 2 dim, NEVER 3 red!
 */
export function FishMiniIcon({
  active = true,
  danger = false,
  color,
  size = 15,
}: {
  active?: boolean;
  danger?: boolean;
  color?: string;
  size?: number;
}) {
  const fill = !active
    ? '#334155'
    : danger
      ? '#F87171'
      : (color ?? '#4ADE80');
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
      <path
        d="M21 12C18.2 8.6 14.4 7 10.6 7C8 7 5.8 8.3 4.2 10.3L2 8.2V15.8L4.2 13.7C5.8 15.7 8 17 10.6 17C14.4 17 18.2 15.4 21 12Z"
        fill={fill}
      />
      <circle cx="15.8" cy="11.2" r="1.2" fill="#0B1C33" />
    </svg>
  );
}
