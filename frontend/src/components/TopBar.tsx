import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Database,
  Info,
  MapPin,
  Minus,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import type { DashboardMeta, Station } from '../types/api';
import { formatCoordShort, formatTimeAgoOrClock } from '../services/constants';
import { FONT_SIZE_OPTIONS, type FontSizeScale } from '../services/storage';
import { getSourceModeMeta } from './ui/Badges';

interface TopBarProps {
  stations: Station[];
  selectedStationId: string;
  onSelectStation: (stationId: string) => void;
  dashboardMeta?: DashboardMeta | null;
  loading: boolean;
  onRefresh: () => void;
  fontSizeScale: FontSizeScale;
  onChangeFontSize: (scale: FontSizeScale) => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  stations,
  selectedStationId,
  onSelectStation,
  dashboardMeta,
  loading,
  onRefresh,
  fontSizeScale,
  onChangeFontSize,
  settingsOpen,
  onToggleSettings,
  onOpenSettings,
}: TopBarProps) {
  const [stationSheetOpen, setStationSheetOpen] = useState(false);
  const [sourceSheetOpen, setSourceSheetOpen] = useState(false);
  const [fontPopoverOpen, setFontPopoverOpen] = useState(false);

  const fontRef = useRef<HTMLDivElement | null>(null);

  const currentStation =
    stations.find((s) => s.id === selectedStationId) ?? stations[0];
  const sourceMeta = dashboardMeta?.sourceMode
    ? getSourceModeMeta(dashboardMeta.sourceMode)
    : null;
  const official = dashboardMeta?.sources?.official;

  const currentFontIdx = Math.max(
    0,
    FONT_SIZE_OPTIONS.findIndex((o) => o.id === fontSizeScale)
  );
  const currentFontOpt = FONT_SIZE_OPTIONS[currentFontIdx] ?? FONT_SIZE_OPTIONS[0];

  useEffect(() => {
    if (!fontPopoverOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (fontRef.current && !fontRef.current.contains(e.target as Node)) {
        setFontPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [fontPopoverOpen]);

  // Lock background scroll while a mobile bottom sheet is open
  useEffect(() => {
    if (!stationSheetOpen && !sourceSheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [stationSheetOpen, sourceSheetOpen]);

  const stepFont = (delta: -1 | 1) => {
    const nextIdx = Math.max(0, Math.min(FONT_SIZE_OPTIONS.length - 1, currentFontIdx + delta));
    onChangeFontSize(FONT_SIZE_OPTIONS[nextIdx].id);
  };

  const officialMeters =
    official?.available && official.realtimeWaterLevelCm !== null
      ? (official.realtimeWaterLevelCm / 100).toFixed(2)
      : null;

  return (
    <>
      {/* Sleek Single-Row Sticky Header with Safe-Area Top */}
      <header className="safe-top sticky top-0 z-30 border-b border-sky-400/20 bg-[#0B1C33]/92 backdrop-blur-xl">
        <div className="mx-auto flex min-h-[56px] max-w-4xl items-center justify-between gap-2 px-3 py-1.5 sm:px-5">
          {/* Left: Station Selector Trigger + Source Indicator */}
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setStationSheetOpen(true);
                setFontPopoverOpen(false);
              }}
              className="group flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl px-1.5 py-1 text-left transition active:scale-[0.98] hover:bg-sky-400/12"
              aria-label="切换舟山潮汐站点"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-cyan-500 text-white shadow-[0_4px_12px_rgba(14,165,233,0.35)]">
                <MapPin className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <span className="truncate text-[15px] font-extrabold tracking-tight text-white">
                    {currentStation?.name ?? '岱山高亭'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                </div>
                {currentStation && (
                  <div className="flex items-center gap-1.5 truncate text-[10px] leading-tight text-sky-300 tabular-nums">
                    <span>{formatCoordShort(currentStation.lat, currentStation.lng)}</span>
                    {official?.available && officialMeters && (
                      <span className="hidden rounded bg-emerald-500/20 px-1 py-0.5 text-[9.5px] font-bold text-[#6EE7B7] sm:inline">
                        实测 {officialMeters}m
                      </span>
                    )}
                  </div>
                )}
              </div>
            </button>

            {/* Compact Data Source Status Trigger */}
            {sourceMeta && (
              <button
                type="button"
                onClick={() => {
                  setSourceSheetOpen(true);
                  setFontPopoverOpen(false);
                }}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[10.5px] font-bold transition hover:brightness-110 ${sourceMeta.className}`}
                title="查看数据源与舟山引航站实测水位说明"
                aria-label="数据源说明"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    official?.available
                      ? 'bg-[#4ADE80]'
                      : sourceMeta.icon === 'live'
                        ? 'bg-[#38BDF8]'
                        : sourceMeta.icon === 'fallback'
                          ? 'bg-[#FBBF24]'
                          : 'bg-slate-300'
                  }`}
                />
                <span className="hidden xs:inline sm:inline">{sourceMeta.label}</span>
                <Info className="h-3 w-3 opacity-80" />
              </button>
            )}
          </div>

          {/* Right: Aa Font Size + Manual Refresh + Settings Gear (all >= 40px touch targets) */}
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Aa Global Font Size Quick Switcher */}
            <div className="relative" ref={fontRef}>
              <button
                type="button"
                onClick={() => setFontPopoverOpen((v) => !v)}
                className={`flex h-10 min-w-[40px] items-center justify-center rounded-xl border px-2 text-xs font-extrabold tracking-tight transition ${
                  fontPopoverOpen || fontSizeScale !== 'sm'
                    ? 'border-sky-400/65 bg-sky-500/25 text-white'
                    : 'border-sky-400/25 bg-[#132946] text-sky-200 hover:border-sky-400/50 hover:bg-sky-500/20 hover:text-white'
                }`}
                title={`调节全局字体大小（当前：${currentFontOpt.label} ${currentFontOpt.percent}）`}
                aria-label="调节字体大小"
                aria-expanded={fontPopoverOpen}
              >
                Aa
              </button>

              {fontPopoverOpen && (
                <div className="absolute top-full right-0 z-50 mt-2 w-64 rounded-2xl border border-sky-400/35 bg-[#0F2440] p-3 shadow-[0_18px_40px_rgba(2,8,20,0.72)]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">全局字体大小</span>
                    <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10.5px] font-bold text-sky-300">
                      {currentFontOpt.label} · {currentFontOpt.percent}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => stepFont(-1)}
                      disabled={currentFontIdx <= 0}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/25 bg-[#152E4F] text-white transition hover:bg-sky-500/25 disabled:opacity-35"
                      aria-label="减小字号"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <div className="flex-1 text-center text-[11px] font-semibold text-sky-200 tabular-nums">
                      根字号 {currentFontOpt.px}px
                    </div>
                    <button
                      type="button"
                      onClick={() => stepFont(1)}
                      disabled={currentFontIdx >= FONT_SIZE_OPTIONS.length - 1}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/25 bg-[#152E4F] text-white transition hover:bg-sky-500/25 disabled:opacity-35"
                      aria-label="增大字号"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                    {FONT_SIZE_OPTIONS.map((opt) => {
                      const active = opt.id === fontSizeScale;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onChangeFontSize(opt.id)}
                          className={`min-h-[42px] rounded-xl border px-1 py-1.5 text-center transition ${
                            active
                              ? 'border-sky-400 bg-gradient-to-b from-sky-500 to-cyan-500 text-white shadow-xs'
                              : 'border-sky-400/20 bg-[#152E4F] text-slate-200 hover:border-sky-400/45 hover:text-white'
                          }`}
                        >
                          <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                          <div
                            className={`mt-0.5 text-[9.5px] leading-none tabular-nums ${
                              active ? 'text-sky-100' : 'text-sky-300'
                            }`}
                          >
                            {opt.percent}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/25 bg-[#132946] text-sky-200 transition hover:border-sky-400/50 hover:bg-sky-500/20 hover:text-white disabled:opacity-50"
              title="手动刷新数据"
              aria-label="手动刷新数据"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-sky-300' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onToggleSettings}
              className={`flex h-10 min-w-[40px] items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition ${
                settingsOpen
                  ? 'border-sky-400 bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                  : 'border-sky-400/25 bg-[#132946] text-sky-200 hover:border-sky-400/50 hover:bg-sky-500/20 hover:text-white'
              }`}
              title="数据源与 API 设置"
              aria-label="设置"
            >
              <Settings className="h-4 w-4" />
              <span className="hidden sm:inline">{settingsOpen ? '关闭' : '设置'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Bottom Sheet 1: Select Zhoushan Tide Station (Daishan #1, One-Handed Native Feel) */}
      {stationSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setStationSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="选择舟山潮汐站点"
        >
          <div
            className="animate-sheet-up safe-bottom-sheet scrollbar-thin max-h-[84dvh] w-full overflow-y-auto rounded-t-3xl border-t border-sky-400/35 bg-[#10243E] px-4 pt-2.5 shadow-[0_-12px_40px_rgba(2,8,20,0.75)] sm:max-w-md sm:rounded-3xl sm:border sm:pb-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag Handle */}
            <div className="mx-auto mb-2.5 h-1.5 w-11 rounded-full bg-sky-300/35 sm:hidden" />

            <div className="flex items-center justify-between border-b border-sky-400/20 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-white">选择舟山站点</h2>
                <p className="text-[11px] text-sky-300">舟山 7 大核心潮汐站 · 岱山高亭默认置顶</p>
              </div>
              <button
                type="button"
                onClick={() => setStationSheetOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#163254] text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
                aria-label="关闭站点选择器"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {stations.map((st, idx) => {
                const active = st.id === selectedStationId;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      onSelectStation(st.id);
                      setStationSheetOpen(false);
                    }}
                    className={`flex min-h-[56px] w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
                      active
                        ? 'border-sky-400 bg-gradient-to-r from-sky-500/25 to-cyan-500/20 text-white ring-1 ring-sky-400/50'
                        : 'border-sky-400/15 bg-[#152E4F] text-slate-100 hover:border-sky-400/40 hover:bg-[#1A3961]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-extrabold">
                        <span>{st.name}</span>
                        {idx === 0 && (
                          <span className="rounded-full bg-sky-500/30 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                            默认站点
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-sky-300 tabular-nums">
                        {st.area} · {formatCoordShort(st.lat, st.lng)}
                      </div>
                    </div>
                    {active && (
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-500 text-white">
                        <Check className="h-4 w-4" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet 2: Data Source Transparency & Official Measured Water Level */}
      {sourceSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setSourceSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="数据源与官方实测水位说明"
        >
          <div
            className="animate-sheet-up safe-bottom-sheet scrollbar-thin max-h-[84dvh] w-full overflow-y-auto rounded-t-3xl border-t border-sky-400/35 bg-[#10243E] px-4 pt-2.5 shadow-[0_-12px_40px_rgba(2,8,20,0.75)] sm:max-w-md sm:rounded-3xl sm:border sm:pb-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-2.5 h-1.5 w-11 rounded-full bg-sky-300/35 sm:hidden" />

            <div className="flex items-center justify-between border-b border-sky-400/20 pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 text-[#38BDF8]">
                  <Database className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-white">数据源与实测水位说明</h2>
                  {dashboardMeta?.updatedAt && (
                    <p className="text-[11px] text-sky-300 tabular-nums">
                      最近同步：{formatTimeAgoOrClock(dashboardMeta.updatedAt)}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSourceSheetOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#163254] text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
                aria-label="关闭数据源说明"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 space-y-2.5 text-xs">
              {/* Official Real-time Water Level */}
              <div
                className={`rounded-2xl border p-3.5 ${
                  official?.available
                    ? 'border-emerald-400/45 bg-emerald-500/15'
                    : 'border-sky-400/20 bg-[#152E4F]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-extrabold text-white">
                    <Radio className={`h-3.5 w-3.5 ${official?.available ? 'text-[#4ADE80]' : 'text-sky-300'}`} />
                    舟山引航站实测水位 (hai.tsphp.com)
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                      official?.available
                        ? 'bg-emerald-500/25 text-[#6EE7B7]'
                        : 'bg-slate-700/80 text-slate-200'
                    }`}
                  >
                    {official?.available ? '实时连通' : '暂未连通'}
                  </span>
                </div>
                {official?.available && officialMeters ? (
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-[#0B1C33]/80 px-3 py-2">
                    <span className="font-bold text-emerald-200">
                      {official.portName || '高亭港区'}
                    </span>
                    <span className="text-base font-black text-[#4ADE80] tabular-nums">
                      {officialMeters} m{' '}
                      <span className="text-xs font-semibold text-emerald-200">
                        ({official.realtimeWaterLevelCm} cm)
                      </span>
                    </span>
                    {official.observedAt && (
                      <span className="w-full text-[10.5px] text-sky-300 tabular-nums">
                        观测时间：{official.observedAt}（每 5 分钟更新 · 已自动校准主界面潮位与 7 天曲线）
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="mt-1.5 leading-relaxed text-slate-200">
                    {official?.note || '官方实时水位暂不可达时，自动以舟山半日潮调和推算模型平滑展示。'}
                  </p>
                )}
              </div>

              {/* Weather & Marine Source */}
              <div className="rounded-2xl border border-sky-400/20 bg-[#152E4F] p-3">
                <div className="text-[11px] font-bold text-sky-300">天气与海况源</div>
                <div className="mt-0.5 text-sm font-bold text-white">
                  {dashboardMeta?.sources.weather ?? 'Open-Meteo 免费全球气象模型'}
                </div>
              </div>

              {/* Tide Source */}
              <div className="rounded-2xl border border-sky-400/20 bg-[#152E4F] p-3">
                <div className="text-[11px] font-bold text-sky-300">潮汐预报源</div>
                <div className="mt-0.5 text-sm font-bold text-white">
                  {dashboardMeta?.sources.tide ?? '舟山半日潮调和推算模型'}
                </div>
              </div>

              {/* QWeather Upgrade Prompt */}
              <div className="rounded-2xl border border-sky-400/30 bg-sky-500/12 p-3.5 text-sky-100">
                <p className="leading-relaxed">
                  如需国内气象台级精细预报与港口官方潮汐表，可在设置页填入免费和风天气 API Key（仅保存在本机浏览器）。
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSourceSheetOpen(false);
                    onOpenSettings();
                  }}
                  className="mt-2.5 flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:brightness-110"
                >
                  <Settings className="h-3.5 w-3.5" />
                  前往设置页配置和风天气 Key
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
