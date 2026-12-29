import { useEffect, useState } from 'react';
import {
  Anchor,
  Clock,
  Compass,
  Edit3,
  Fish,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { FishingSpot, SpotAdviceResponse, Station } from '../../types/api';
import { apiClient } from '../../services/api';
import { buildOfflineSpotAdvice } from '../../services/fallback';
import { getBeijingNowParts } from '../../services/constants';
import {
  SafetyRedlineBanner,
  StatusNoticeBanner,
  getScoreTheme,
  getSuitabilityStyle,
} from '../ui/Badges';

interface SpotAdviceDrawerProps {
  spot: FishingSpot;
  selectedDate: string;
  stations: Station[];
  onClose: () => void;
  onEditSpot?: (spot: FishingSpot) => void;
  onDeleteSpot?: (spotId: string) => void;
}

export function SpotAdviceDrawer({
  spot,
  selectedDate,
  stations,
  onClose,
  onEditSpot,
  onDeleteSpot,
}: SpotAdviceDrawerProps) {
  const [advice, setAdvice] = useState<SpotAdviceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);
  const [selectedHourIdx, setSelectedHourIdx] = useState<number>(() => getBeijingNowParts().hour);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setOfflineNote(null);

    const payload = {
      name: spot.name,
      lat: spot.lat,
      lng: spot.lng,
      stationId: spot.stationId,
      methods: spot.methods,
      fishSpecies: spot.fishSpecies,
      date: selectedDate,
    };

    apiClient
      .getSpotAdvice(payload, controller.signal)
      .then((res) => {
        setAdvice(res);
        setOfflineNote(null);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const fallback = buildOfflineSpotAdvice(payload, stations);
        setAdvice(fallback);
        setOfflineNote(
          `${err instanceof Error ? err.message : '后端连接失败'}，当前展示前端离线推算钓点建议。`
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [spot, selectedDate, stations, reloadNonce]);

  const scoreTheme = advice ? getScoreTheme(advice.level, advice.score) : null;
  const safeHourIdx = advice?.hourly?.length
    ? Math.min(Math.max(0, selectedHourIdx), advice.hourly.length - 1)
    : 0;
  const activeHour = advice?.hourly?.[safeHourIdx];

  return (
    <div className="flex h-full flex-col bg-[#132946] text-slate-100">
      {/* Drawer Header */}
      <div className="flex items-start justify-between gap-3 border-b border-sky-400/20 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-extrabold text-white">{spot.name}</h3>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                spot.isPreset
                  ? 'bg-sky-500/25 text-sky-200'
                  : 'bg-amber-500/25 text-[#FDE68A]'
              }`}
            >
              {spot.isPreset ? '舟山经典点' : '我的自建点'}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-sky-300 tabular-nums">
            <span>
              {spot.lat.toFixed(4)}, {spot.lng.toFixed(4)}
            </span>
            {spot.terrain && <span>地形：{spot.terrain}</span>}
            {advice?.matchedStation && (
              <span className="inline-flex items-center gap-0.5 text-[#38BDF8]">
                <Compass className="h-3 w-3" />
                匹配 {advice.matchedStation.name}站 ({advice.matchedStation.distanceKm} km)
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!spot.isPreset && onEditSpot && (
            <button
              type="button"
              onClick={() => onEditSpot(spot)}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-sky-300 transition hover:bg-sky-500/20 hover:text-white"
              title="编辑钓点"
            >
              <Edit3 className="h-4 w-4" />
            </button>
          )}
          {!spot.isPreset && onDeleteSpot && (
            <button
              type="button"
              onClick={() => onDeleteSpot(spot.id)}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-sky-300 transition hover:bg-red-500/25 hover:text-red-300"
              title="删除钓点"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            disabled={loading}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-sky-300 transition hover:bg-sky-500/20 hover:text-white disabled:opacity-40"
            title="刷新钓点建议"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0D1E36] text-sky-200 transition hover:bg-sky-500/20 hover:text-white"
            title="关闭面板"
            aria-label="关闭专属渔情建议"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body with Safe-Area Bottom Padding */}
      <div className="scrollbar-thin safe-bottom-sheet flex-1 space-y-4 overflow-y-auto p-4">
        {/* Spot Notes & Tags */}
        <div className="rounded-xl border border-sky-400/20 bg-[#0D1E36] p-3 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {spot.methods.map((m) => (
              <span
                key={m}
                className="rounded-md bg-sky-500/20 px-2 py-0.5 font-semibold text-sky-200"
              >
                {m}
              </span>
            ))}
            {spot.fishSpecies.map((f) => (
              <span
                key={f}
                className="rounded-md bg-[#152E4F] px-2 py-0.5 text-slate-100 ring-1 ring-sky-400/20"
              >
                {f}
              </span>
            ))}
          </div>
          {spot.notes && <p className="mt-2 leading-relaxed text-slate-200">{spot.notes}</p>}
        </div>

        {offlineNote && (
          <StatusNoticeBanner
            message={offlineNote}
            onRetry={() => setReloadNonce((n) => n + 1)}
            loading={loading}
          />
        )}

        {loading && !advice ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-xl bg-[#0D1E36]" />
            <div className="h-32 animate-pulse rounded-xl bg-[#0D1E36]" />
          </div>
        ) : advice && scoreTheme ? (
          <>
            {advice.safetyAlert && (
              <SafetyRedlineBanner reasons={advice.safetyReasons} compact />
            )}

            {/* Exclusive Score & Golden Windows */}
            <div className="rounded-xl border border-sky-400/20 bg-[#0D1E36] p-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-white">
                    {advice.date} 专属渔情评估（{advice.season}）
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${scoreTheme.bg} ${scoreTheme.text} ${scoreTheme.border}`}
                    >
                      {scoreTheme.label}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div className={`text-3xl font-black leading-none tabular-nums ${scoreTheme.text}`}>
                    {advice.score}
                  </div>
                  <div className="mt-0.5 text-[10px] text-sky-300">专属评分</div>
                </div>
              </div>

              {advice.goldenWindows.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t border-sky-400/15 pt-3">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-[#FBBF24]">
                    <Sparkles className="h-3.5 w-3.5" />
                    该钓点今日黄金时段
                  </div>
                  {advice.goldenWindows.map((w, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 rounded-lg bg-amber-400/12 px-2.5 py-1.5 text-xs ring-1 ring-amber-400/25"
                    >
                      <span className="font-bold text-[#FDE68A] tabular-nums">
                        {w.start}–{w.end}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-slate-100">{w.reason}</span>
                      <span className="shrink-0 font-bold text-[#4ADE80] tabular-nums">
                        {w.peakScore}分
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Compact 24h Hourly Timeline */}
            {advice.hourly.length > 0 && (
              <div className="rounded-xl border border-sky-400/20 bg-[#0D1E36] p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs font-bold text-white">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-[#38BDF8]" />
                    逐小时评分（点击时段）
                  </span>
                  {activeHour && (
                    <span className="text-[11px] font-extrabold text-[#4ADE80] tabular-nums">
                      {activeHour.hour} · {activeHour.score}分
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-12 gap-1">
                  {advice.hourly.map((pt, idx) => {
                    const isSel = idx === safeHourIdx;
                    const theme = getScoreTheme(pt.safetyBlocked ? 'danger' : pt.level, pt.score);
                    return (
                      <button
                        key={pt.hour}
                        type="button"
                        onClick={() => setSelectedHourIdx(idx)}
                        className={`flex flex-col items-center rounded-md py-1 text-[10px] transition ${
                          isSel
                            ? 'bg-sky-500/25 ring-1 ring-sky-400'
                            : 'bg-[#132946] hover:bg-sky-500/15'
                        }`}
                      >
                        <div
                          className={`h-1.5 w-4 rounded-full ${
                            pt.safetyBlocked ? 'bg-[#F87171]' : theme.bar
                          }`}
                        />
                        <span className="mt-0.5 font-bold text-white tabular-nums">
                          {pt.score}
                        </span>
                        <span className="text-[9px] text-sky-300 tabular-nums">{idx}h</span>
                      </button>
                    );
                  })}
                </div>

                {activeHour && (
                  <div className="mt-2.5 rounded-lg bg-[#132946] px-3 py-2 text-[11px] text-slate-200">
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-bold text-sky-200 tabular-nums">
                      <span>{activeHour.hour}</span>
                      <span>
                        {activeHour.tidePhase} {activeHour.tideHeight.toFixed(2)}m
                      </span>
                      <span>
                        风{activeHour.windScale}级 / 浪{activeHour.waveHeightM.toFixed(1)}m
                      </span>
                    </div>
                    <p className="mt-1 text-slate-200">{activeHour.reason}</p>
                  </div>
                )}
              </div>
            )}

            {/* Method-Specific Advice */}
            {advice.methodAdvice.length > 0 && (
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-white">
                  <Anchor className="h-3.5 w-3.5 text-[#38BDF8]" />
                  钓法实战建议
                </h4>
                <div className="space-y-2">
                  {advice.methodAdvice.map((m) => (
                    <div
                      key={m.method}
                      className="rounded-xl border border-sky-400/20 bg-[#0D1E36] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{m.method}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${getSuitabilityStyle(m.verdict)}`}
                        >
                          {m.verdict}
                        </span>
                      </div>
                      <p className="mt-1 leading-relaxed text-slate-200">{m.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Species-Specific Advice */}
            {advice.speciesAdvice.length > 0 && (
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-white">
                  <Fish className="h-3.5 w-3.5 text-[#38BDF8]" />
                  目标鱼种攻略
                </h4>
                <div className="space-y-2">
                  {advice.speciesAdvice.map((sp) => (
                    <div
                      key={sp.fish}
                      className="rounded-xl border border-sky-400/20 bg-[#0D1E36] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{sp.fish}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${getSuitabilityStyle(sp.seasonMatch)}`}
                        >
                          {sp.seasonMatch}
                        </span>
                      </div>
                      <p className="mt-1 leading-relaxed text-slate-200">{sp.tip}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tips */}
            {advice.tips.length > 0 && (
              <div className="rounded-xl border border-sky-400/25 bg-sky-500/12 p-3 text-xs text-sky-100">
                <ul className="space-y-1">
                  {advice.tips.map((t, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#38BDF8]" />
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
