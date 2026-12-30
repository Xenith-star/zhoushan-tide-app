import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Download,
  Layers,
  List,
  LocateFixed,
  MapPinPlus,
  Upload,
  X,
} from 'lucide-react';
import type { FishingSpot, Station } from '../types/api';
import { exportCustomSpotsJson, parseImportedSpotsJson } from '../services/storage';
import { ZHOUSHAN_MAP_CENTER, getBeijingDateString } from '../services/constants';
import {
  distanceMeters,
  startProgressiveLocate,
  type UserLocation,
} from '../services/geolocation';
import { ZhoushanLeafletMap, type MapLayerType } from './map/ZhoushanLeafletMap';
import { SpotFormModal } from './map/SpotFormModal';
import { SpotAdviceDrawer } from './map/SpotAdviceDrawer';

interface SpotsMapViewProps {
  presetSpots: FishingSpot[];
  customSpots: FishingSpot[];
  stations: Station[];
  selectedDate: string;
  presetOfflineNotice: string | null;
  onSaveCustomSpot: (spot: FishingSpot) => void;
  onDeleteCustomSpot: (spotId: string) => void;
  onImportCustomSpots: (spots: FishingSpot[]) => void;
}

type SpotFilter = 'all' | 'preset' | 'custom';

export function SpotsMapView({
  presetSpots,
  customSpots,
  stations,
  selectedDate,
  presetOfflineNotice,
  onSaveCustomSpot,
  onDeleteCustomSpot,
  onImportCustomSpots,
}: SpotsMapViewProps) {
  const [layerType, setLayerType] = useState<MapLayerType>('amap-satellite');
  const [filter, setFilter] = useState<SpotFilter>('all');
  const [addMode, setAddMode] = useState(false);
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  const [showListPanel, setShowListPanel] = useState(false);

  const [pendingCoords, setPendingCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [editingSpot, setEditingSpot] = useState<FishingSpot | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [recenterToken, setRecenterToken] = useState(0);
  const [softRecenterToken, setSoftRecenterToken] = useState(0);
  const [resetZhoushanToken, setResetZhoushanToken] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoLocatedRef = useRef(false);
  const cancelLocateRef = useRef<(() => void) | null>(null);
  const allowAutoRecenterRef = useRef(true);
  const lastCenteredLocRef = useRef<UserLocation | null>(null);
  const initialFixAccuracyRef = useRef<number | undefined>(undefined);

  const allSpots = useMemo(() => [...presetSpots, ...customSpots], [presetSpots, customSpots]);

  const visibleSpots = useMemo(() => {
    if (filter === 'preset') return presetSpots;
    if (filter === 'custom') return customSpots;
    return allSpots;
  }, [allSpots, presetSpots, customSpots, filter]);

  const selectedSpot = useMemo(
    () => allSpots.find((s) => s.id === selectedSpotId) ?? null,
    [allSpots, selectedSpotId]
  );

  // Lock background scroll on narrow mobile screens when a Bottom Sheet is open
  useEffect(() => {
    const mobileSheetOpen = Boolean(selectedSpot || showListPanel);
    if (!mobileSheetOpen || window.innerWidth >= 1024) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [selectedSpot, showListPanel]);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const handleLocateMe = useCallback(
    (opts: { isAuto?: boolean } = {}) => {
      // Cancel any in-flight GPS convergence watch before starting a fresh one
      cancelLocateRef.current?.();
      cancelLocateRef.current = null;

      allowAutoRecenterRef.current = true;
      initialFixAccuracyRef.current = undefined;
      setLocating(true);

      // If user explicitly tapped the Locate button and we already have a location, immediately fly there while refreshing
      if (!opts.isAuto && userLocation) {
        setSelectedSpotId(null);
        setRecenterToken((t) => t + 1);
        lastCenteredLocRef.current = userLocation;
      }

      cancelLocateRef.current = startProgressiveLocate(
        {
          onUpdate: (loc, meta) => {
            setUserLocation(loc);

            if (meta.isFirstFix) {
              initialFixAccuracyRef.current = loc.accuracy;
              if (allowAutoRecenterRef.current) {
                setSelectedSpotId(null);
                setRecenterToken((t) => t + 1);
                lastCenteredLocRef.current = loc;
              }
              if (meta.isConverged && loc.accuracy) {
                showToast('ok', `已精准定位到当前位置（精度 ±${loc.accuracy}m）`);
              } else if (loc.accuracy) {
                showToast('ok', `已定位到当前位置（精度 ±${loc.accuracy}m，正在搜星优化…）`);
              } else {
                showToast('ok', '已定位到当前位置');
              }
            } else if (allowAutoRecenterRef.current && lastCenteredLocRef.current) {
              const movedM = distanceMeters(lastCenteredLocRef.current, loc);
              if (movedM >= 20) {
                setSoftRecenterToken((t) => t + 1);
                lastCenteredLocRef.current = loc;
              }
            }
          },
          onDone: (finalLoc, reason) => {
            cancelLocateRef.current = null;
            setLocating(false);
            const initAcc = initialFixAccuracyRef.current;
            const finalAcc = finalLoc.accuracy;
            if (
              reason === 'converged' &&
              finalAcc !== undefined &&
              initAcc !== undefined &&
              initAcc - finalAcc >= 10
            ) {
              showToast('ok', `已精准锁定当前位置（精度优化至 ±${finalAcc}m）`);
            } else if (
              reason === 'timeout-with-fix' &&
              finalAcc !== undefined &&
              initAcc !== undefined &&
              initAcc - finalAcc >= 15
            ) {
              showToast('ok', `定位精度已优化至 ±${finalAcc}m`);
            }
          },
          onError: (msg) => {
            cancelLocateRef.current = null;
            setLocating(false);
            if (opts.isAuto) {
              showToast('err', `${msg}（已默认展示舟山海域，可点右下角定位按钮重试）`);
            } else {
              showToast('err', msg);
            }
          },
        },
        { targetAccuracyM: 15, maxDurationMs: 12000 }
      );
    },
    [showToast, userLocation]
  );

  // Opening the Spots tab automatically locates the user's current position first;
  // Leaving the Spots tab immediately stops GPS watch to save battery.
  useEffect(() => {
    if (!autoLocatedRef.current) {
      autoLocatedRef.current = true;
      handleLocateMe({ isAuto: true });
    }
    return () => {
      cancelLocateRef.current?.();
      cancelLocateRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExportJson = () => {
    if (customSpots.length === 0) {
      showToast('err', '当前还没有自定义钓点可导出');
      return;
    }
    const content = exportCustomSpotsJson(customSpots);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zhoushan-spots-${getBeijingDateString(0)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ok', `已导出 ${customSpots.length} 个私人钓点备份`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const { spots, error } = parseImportedSpotsJson(text);
      if (error) {
        showToast('err', error);
        return;
      }
      onImportCustomSpots(spots);
      setFilter('all');
      showToast('ok', `成功导入 ${spots.length} 个自定义钓点`);
    } catch {
      showToast('err', '读取导入文件失败');
    }
  };

  const handleDeleteSpot = (spotId: string) => {
    const target = customSpots.find((s) => s.id === spotId);
    if (!target) return;
    if (!window.confirm(`确认删除自定义钓点「${target.name}」？`)) return;
    onDeleteCustomSpot(spotId);
    if (selectedSpotId === spotId) setSelectedSpotId(null);
    showToast('ok', `已删除钓点「${target.name}」`);
  };

  const handleSaveSpot = (spot: FishingSpot) => {
    onSaveCustomSpot(spot);
    setPendingCoords(null);
    setEditingSpot(null);
    setAddMode(false);
    setSelectedSpotId(spot.id);
    showToast('ok', editingSpot ? `已更新「${spot.name}」` : `已保存新钓点「${spot.name}」`);
  };

  const renderSpotListContent = () => (
    <div className="flex h-full flex-col bg-[#132946]">
      <div className="flex items-center justify-between border-b border-sky-400/20 px-4 py-3">
        <h3 className="text-sm font-extrabold text-white">
          钓点清单（{visibleSpots.length}）
        </h3>
        <button
          type="button"
          onClick={() => setShowListPanel(false)}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0D1E36] text-sky-200 hover:bg-sky-500/20 hover:text-white"
          aria-label="关闭钓点列表"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="scrollbar-thin safe-bottom-sheet flex-1 divide-y divide-sky-400/15 overflow-y-auto">
        {visibleSpots.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-300">
            当前筛选下暂无钓点，点击左上角「添加钓点」即可在地图标记。
          </div>
        ) : (
          visibleSpots.map((spot) => (
            <button
              key={spot.id}
              type="button"
              onClick={() => {
                setSelectedSpotId(spot.id);
                setShowListPanel(false);
              }}
              className="flex min-h-[56px] w-full items-start justify-between gap-2 px-4 py-3 text-left transition hover:bg-sky-500/15"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      spot.isPreset ? 'bg-[#38BDF8]' : 'bg-[#FBBF24]'
                    }`}
                  />
                  <span className="truncate text-sm font-bold text-white">
                    {spot.name}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-slate-300">
                  {spot.methods.slice(0, 3).map((m) => (
                    <span key={m} className="rounded bg-[#0D1E36] px-1.5 py-0.5 text-sky-200">
                      {m}
                    </span>
                  ))}
                  {spot.fishSpecies.slice(0, 3).map((f) => (
                    <span key={f} className="text-[#38BDF8]">
                      #{f}
                    </span>
                  ))}
                </div>
              </div>
              <span className="shrink-0 text-[11px] font-bold text-[#38BDF8]">看渔情 →</span>
            </button>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5 pb-2">
      {/* Compact One-Handed Map Controls Toolbar */}
      <section className="rounded-2xl border border-sky-400/20 bg-[#132946] p-2.5 shadow-[0_6px_22px_rgba(2,8,20,0.35)] sm:p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Primary Action + Filter */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setAddMode((v) => !v);
                setShowListPanel(false);
              }}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                addMode
                  ? 'bg-amber-500 text-white shadow-xs hover:bg-amber-600'
                  : 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-xs hover:brightness-110'
              }`}
            >
              {addMode ? <X className="h-4 w-4" /> : <MapPinPlus className="h-4 w-4" />}
              {addMode ? '退出添加' : '添加钓点'}
            </button>

            <div className="inline-flex rounded-xl border border-sky-400/20 bg-[#0D1E36] p-0.5 text-[11px] sm:text-xs">
              {(
                [
                  { id: 'all', label: `全部(${allSpots.length})` },
                  { id: 'preset', label: `经典(${presetSpots.length})` },
                  { id: 'custom', label: `自建(${customSpots.length})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`min-h-[36px] rounded-lg px-2 py-1 font-semibold transition sm:px-2.5 ${
                    filter === item.id
                      ? 'bg-sky-500/25 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Layer Switcher + Backup + List */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-0.5 rounded-xl border border-sky-400/20 bg-[#0D1E36] p-0.5 text-[11px] sm:text-xs">
              <Layers className="ml-1.5 h-3.5 w-3.5 text-sky-300" />
              {(
                [
                  { id: 'amap-satellite', label: '卫星' },
                  { id: 'amap-standard', label: '标准' },
                  { id: 'osm', label: 'OSM' },
                ] as const
              ).map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => setLayerType(layer.id)}
                  className={`min-h-[36px] rounded-lg px-2 py-1 font-bold transition ${
                    layerType === layer.id
                      ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {layer.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedSpotId(null);
                setShowListPanel((v) => !v);
              }}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                showListPanel
                  ? 'border-sky-400 bg-sky-500/25 text-white'
                  : 'border-sky-400/25 bg-[#0D1E36] text-sky-200 hover:bg-sky-500/20 hover:text-white'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              列表
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-sky-400/25 bg-[#0D1E36] px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20 hover:text-white"
              title="导出自建钓点 JSON 备份"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">导出</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-sky-400/25 bg-[#0D1E36] px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20 hover:text-white"
              title="导入 JSON 备份恢复自建钓点"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">导入</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>
        </div>

        {/* Add Mode Banner */}
        {addMode && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-950/60 px-3 py-2 text-xs text-amber-100">
            <span>
              <strong className="text-white">点击地图任意位置</strong>即可标记新钓点。
            </span>
            <button
              type="button"
              onClick={() => setAddMode(false)}
              className="shrink-0 font-bold text-[#FBBF24] underline"
            >
              取消
            </button>
          </div>
        )}

        {presetOfflineNotice && (
          <div className="mt-2 rounded-xl border border-sky-400/25 bg-sky-500/12 px-3 py-1.5 text-[11px] text-sky-200">
            {presetOfflineNotice}
          </div>
        )}

        {toast && (
          <div
            className={`mt-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
              toast.type === 'ok'
                ? 'border-emerald-400/40 bg-emerald-500/18 text-emerald-200'
                : 'border-red-400/45 bg-red-500/20 text-red-200'
            }`}
          >
            {toast.text}
          </div>
        )}
      </section>

      {/* Map + Desktop Side Panel Layout */}
      <div className="relative overflow-hidden rounded-2xl border border-sky-400/25 bg-[#132946] shadow-[0_8px_28px_rgba(2,8,20,0.45)]">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Full-Viewport Friendly Mobile Map Area */}
          <div
            className={`relative h-[calc(100dvh-235px)] min-h-[420px] lg:h-[68vh] lg:min-h-[540px] ${
              selectedSpot || showListPanel ? 'lg:col-span-7 xl:col-span-8' : 'lg:col-span-12'
            }`}
          >
            <ZhoushanLeafletMap
              spots={visibleSpots}
              selectedSpotId={selectedSpotId}
              layerType={layerType}
              addMode={addMode}
              userLocation={userLocation}
              recenterToken={recenterToken}
              softRecenterToken={softRecenterToken}
              resetZhoushanToken={resetZhoushanToken}
              onUserMapInteract={() => {
                allowAutoRecenterRef.current = false;
              }}
              onSelectSpot={(spot) => {
                allowAutoRecenterRef.current = false;
                setSelectedSpotId(spot.id);
                setShowListPanel(false);
              }}
              onMapPickLocation={(lat, lng) => {
                allowAutoRecenterRef.current = false;
                setEditingSpot(null);
                setPendingCoords({ lat, lng });
              }}
            />

            {/* Floating Legend positioned Top-Left (keeps Bottom-Left 100% clear for Metric Scale Bar!) */}
            <div className="pointer-events-none absolute top-3 left-3 z-[400] flex items-center gap-2.5 rounded-xl border border-sky-400/35 bg-[#0B1C33]/88 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-md backdrop-blur-md">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-[#3B82F6] ring-2 ring-blue-300/60" />
                我的位置
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-[#38BDF8]" />
                预置点
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-[#FBBF24]" />
                自建点
              </span>
            </div>

            {/* Floating Map GPS & Zhoushan Quick-Jump Buttons (Right-side above Leaflet Zoom controls) */}
            <div className="absolute right-2.5 bottom-24 z-[400] flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  allowAutoRecenterRef.current = false;
                  setSelectedSpotId(null);
                  setResetZhoushanToken((t) => t + 1);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/35 bg-[#0F2440]/95 text-sky-200 shadow-[0_6px_18px_rgba(2,8,20,0.55)] backdrop-blur-md transition active:scale-95 hover:border-sky-400 hover:bg-sky-500/25 hover:text-white"
                title="回到舟山海域全景"
                aria-label="回到舟山海域全景"
              >
                <Compass className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleLocateMe({ isAuto: false })}
                className={`flex h-10 w-10 items-center justify-center rounded-xl border shadow-[0_6px_18px_rgba(2,8,20,0.55)] backdrop-blur-md transition active:scale-95 ${
                  userLocation
                    ? 'border-sky-300/70 bg-gradient-to-br from-sky-500 to-cyan-500 text-white'
                    : 'border-sky-400/35 bg-[#0F2440]/95 text-sky-200 hover:border-sky-400 hover:bg-sky-500/25 hover:text-white'
                }`}
                title={locating ? '正在搜星优化精度（点击重新居中）' : '定位到我的当前位置'}
                aria-label="定位到我的当前位置"
              >
                <LocateFixed className={`h-4 w-4 ${locating ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Desktop Side Panel (lg+) */}
          {selectedSpot && (
            <div className="hidden border-l border-sky-400/20 lg:col-span-5 lg:block lg:h-[68vh] lg:min-h-[540px] xl:col-span-4">
              <SpotAdviceDrawer
                spot={selectedSpot}
                selectedDate={selectedDate}
                stations={stations}
                onClose={() => setSelectedSpotId(null)}
                onEditSpot={(sp) => {
                  setPendingCoords(null);
                  setEditingSpot(sp);
                }}
                onDeleteSpot={handleDeleteSpot}
              />
            </div>
          )}

          {!selectedSpot && showListPanel && (
            <div className="hidden border-l border-sky-400/20 lg:col-span-5 lg:block lg:h-[68vh] lg:min-h-[540px] xl:col-span-4">
              {renderSpotListContent()}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Native Bottom Sheet for Spot Advice Drawer (< lg) */}
      {selectedSpot && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-[2px] lg:hidden"
          onClick={() => setSelectedSpotId(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedSpot.name} 专属渔情建议`}
        >
          <div
            className="animate-sheet-up flex h-[82dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-sky-400/35 bg-[#132946] shadow-[0_-12px_40px_rgba(2,8,20,0.78)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 justify-center bg-[#132946] pt-2.5 pb-1">
              <div className="h-1.5 w-11 rounded-full bg-sky-300/40" />
            </div>
            <div className="min-h-0 flex-1">
              <SpotAdviceDrawer
                spot={selectedSpot}
                selectedDate={selectedDate}
                stations={stations}
                onClose={() => setSelectedSpotId(null)}
                onEditSpot={(sp) => {
                  setPendingCoords(null);
                  setEditingSpot(sp);
                }}
                onDeleteSpot={handleDeleteSpot}
              />
            </div>
          </div>
        </div>
      )}

      {/* Mobile Native Bottom Sheet for Spot List (< lg) */}
      {!selectedSpot && showListPanel && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-[2px] lg:hidden"
          onClick={() => setShowListPanel(false)}
          role="dialog"
          aria-modal="true"
          aria-label="舟山钓点清单"
        >
          <div
            className="animate-sheet-up flex h-[74dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-sky-400/35 bg-[#132946] shadow-[0_-12px_40px_rgba(2,8,20,0.78)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 justify-center bg-[#132946] pt-2.5 pb-1">
              <div className="h-1.5 w-11 rounded-full bg-sky-300/40" />
            </div>
            <div className="min-h-0 flex-1">{renderSpotListContent()}</div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {(pendingCoords || editingSpot) && (
        <SpotFormModal
          initialLat={pendingCoords?.lat ?? editingSpot?.lat ?? ZHOUSHAN_MAP_CENTER[0]}
          initialLng={pendingCoords?.lng ?? editingSpot?.lng ?? ZHOUSHAN_MAP_CENTER[1]}
          editingSpot={editingSpot}
          stations={stations}
          onSave={handleSaveSpot}
          onClose={() => {
            setPendingCoords(null);
            setEditingSpot(null);
          }}
        />
      )}
    </div>
  );
}
