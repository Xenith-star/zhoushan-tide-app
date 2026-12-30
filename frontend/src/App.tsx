import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  DashboardResponse,
  FishingMethodTab,
  FishingSpot,
  Station,
  WeekSummaryItem,
} from './types/api';
import { apiClient, isNativeApp } from './services/api';
import {
  checkForAppUpdate,
  ignoreUpdateVersion,
  type AppUpdateInfo,
} from './services/updateChecker';
import {
  DEFAULT_FISHING_METHOD,
  DEFAULT_SPECIES_ID,
  DEFAULT_STATIONS,
  FALLBACK_PRESET_SPOTS,
  METHOD_SPECIES_IDS,
  getBeijingDateString,
  sortStationsWithDaishanFirst,
} from './services/constants';
import {
  applyFontSizeScale,
  loadCustomSpots,
  loadFontSizeScale,
  loadSelectedStation,
  saveCustomSpots,
  saveFontSizeScale,
  saveSelectedStation,
  type FontSizeScale,
} from './services/storage';
import { buildOfflineDashboard } from './services/fallback';
import { buildDerivedWeekSummary } from './services/derive';
import { TopBar } from './components/TopBar';
import { WeekDateStrip } from './components/WeekDateStrip';
import { BottomDock, type MainTab } from './components/BottomDock';
import { TidePage } from './components/pages/TidePage';
import { WindWavePage } from './components/pages/WindWavePage';
import { WeatherPage } from './components/pages/WeatherPage';
import { FishingPage } from './components/pages/FishingPage';
import { CalendarPage } from './components/pages/CalendarPage';
import { SpotsMapView } from './components/SpotsMapView';
import { SettingsView } from './components/SettingsView';
import { UpdateModal } from './components/UpdateModal';
import { StatusNoticeBanner } from './components/ui/Badges';

const AUTO_REFRESH_MS = 5 * 60 * 1000;

const DAILY_TABS = new Set<MainTab>(['weather', 'tide', 'wind', 'fishing']);

interface ErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#081426] p-6">
          <div className="max-w-md rounded-2xl border border-sky-400/30 bg-[#132946] p-6 text-center shadow-xl">
            <h1 className="text-base font-extrabold text-white">页面渲染出现异常</h1>
            <p className="mt-2 text-xs text-sky-200">
              请点击下方按钮重新加载「舟山潮汐渔情」，您的自定义钓点数据安全保存在本地浏览器中。
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 px-4 py-2 text-xs font-bold text-white hover:brightness-110"
            >
              重新加载
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ZhoushanAppContent() {
  // Default homepage = 天气 ('weather')
  const [activeTab, setActiveTab] = useState<MainTab>('weather');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  // Global 4-level font size scale (persisted in localStorage)
  const [fontSizeScale, setFontSizeScale] = useState<FontSizeScale>(() => loadFontSizeScale());

  // Globally synced method & species state (default: 台钓 + 鲫鱼)
  const [selectedMethod, setSelectedMethod] = useState<FishingMethodTab>(DEFAULT_FISHING_METHOD);
  const [selectedSpeciesId, setSelectedSpeciesId] = useState<string>(DEFAULT_SPECIES_ID);

  const [stations, setStations] = useState<Station[]>(DEFAULT_STATIONS);
  const [selectedStationId, setSelectedStationId] = useState<string>(() => loadSelectedStation());
  const [selectedDate, setSelectedDate] = useState<string>(() => getBeijingDateString(0));

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState<boolean>(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [cachedWeekStrip, setCachedWeekStrip] = useState<{
    stationId: string;
    days: WeekSummaryItem[];
  } | null>(null);

  const [presetSpots, setPresetSpots] = useState<FishingSpot[]>(FALLBACK_PRESET_SPOTS);
  const [presetOfflineNotice, setPresetOfflineNotice] = useState<string | null>(null);
  const [customSpots, setCustomSpots] = useState<FishingSpot[]>(() => loadCustomSpots());

  const [refreshNonce, setRefreshNonce] = useState(0);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);

  // Automatic silent update check on native Android launch (2.5s delay so startup stays instant)
  useEffect(() => {
    if (!isNativeApp()) return;
    let active = true;
    const timer = window.setTimeout(() => {
      checkForAppUpdate({ force: false })
        .then((res) => {
          if (active && res?.hasUpdate) {
            setUpdateInfo(res);
          }
        })
        .catch(() => {
          // Silent failure on offline startup
        });
    }, 2500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  // Keep root html fontSize synced whenever fontSizeScale changes
  useEffect(() => {
    applyFontSizeScale(fontSizeScale);
  }, [fontSizeScale]);

  const handleChangeFontSize = useCallback((scale: FontSizeScale) => {
    setFontSizeScale(scale);
    saveFontSizeScale(scale);
    applyFontSizeScale(scale);
  }, []);

  // Load stations list from backend, always enforcing Daishan Gaoting #1
  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .getStations(controller.signal)
      .then((res) => {
        if (Array.isArray(res.stations) && res.stations.length > 0) {
          setStations(sortStationsWithDaishanFirst(res.stations));
        }
      })
      .catch(() => {
        // Keep DEFAULT_STATIONS (Daishan first)
      });
    return () => controller.abort();
  }, [refreshNonce]);

  // Load preset spots from backend (falls back to built-in 10 Zhoushan spots)
  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .getPresetSpots(controller.signal)
      .then((res) => {
        if (Array.isArray(res.spots) && res.spots.length > 0) {
          setPresetSpots(res.spots.map((s) => ({ ...s, isPreset: true })));
          setPresetOfflineNotice(null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPresetOfflineNotice(
            '后端服务暂未连接，当前展示内置 10 个舟山经典预置钓点（自建钓点功能完全可用）。'
          );
        }
      });
    return () => controller.abort();
  }, [refreshNonce]);

  // Fetch dashboard data for selected station & date
  useEffect(() => {
    const controller = new AbortController();
    setDashboardLoading(true);

    apiClient
      .getDashboard(selectedStationId, selectedDate, controller.signal)
      .then((res) => {
        setDashboard(res);
        setDashboardError(null);
        setCachedWeekStrip((prev) => {
          const backendList =
            Array.isArray(res.forecast15d) && res.forecast15d.length >= 15
              ? res.forecast15d.slice(0, 15)
              : Array.isArray(res.weekSummary) && res.weekSummary.length >= 7
                ? res.weekSummary
                : null;

          if (
            prev &&
            prev.stationId === selectedStationId &&
            prev.days.length >= 15 &&
            prev.days.some((d) => d.date === selectedDate)
          ) {
            return {
              stationId: selectedStationId,
              days: prev.days.map((d) =>
                d.date === res.meta.date
                  ? {
                      ...d,
                      icon: res.weather.icon,
                      condition: res.weather.condition,
                      tideType: res.tide.tideType,
                      score: res.fishing.overallScore,
                    }
                  : d
              ),
            };
          }

          if (backendList && backendList.length >= 15) {
            return { stationId: selectedStationId, days: backendList };
          }
          return {
            stationId: selectedStationId,
            days: buildDerivedWeekSummary(selectedStationId, selectedDate, res, 15),
          };
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const offlineData = buildOfflineDashboard(selectedStationId, selectedDate, stations);
        setDashboard(offlineData);
        setCachedWeekStrip((prev) => {
          if (
            prev &&
            prev.stationId === selectedStationId &&
            prev.days.length >= 15 &&
            prev.days.some((d) => d.date === selectedDate)
          ) {
            return prev;
          }
          return {
            stationId: selectedStationId,
            days: buildDerivedWeekSummary(selectedStationId, selectedDate, offlineData, 15),
          };
        });
        const detail = err instanceof Error ? err.message : '后端连接异常';
        setDashboardError(
          `${detail}。已自动切换为前端离线半日潮参考模式，点击右上角可随时重试连接实时数据。`
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setDashboardLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedStationId, selectedDate, refreshNonce, stations]);

  // Auto-refresh every 5 minutes
  useEffect(() => {
    const timer = window.setInterval(() => {
      setRefreshNonce((n) => n + 1);
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const weekDays = useMemo(() => {
    if (
      cachedWeekStrip &&
      cachedWeekStrip.stationId === selectedStationId &&
      cachedWeekStrip.days.some((d) => d.date === selectedDate)
    ) {
      return cachedWeekStrip.days;
    }
    return buildDerivedWeekSummary(selectedStationId, selectedDate, dashboard, 15);
  }, [cachedWeekStrip, selectedStationId, selectedDate, dashboard]);

  const handleSelectStation = useCallback((stationId: string) => {
    setSelectedStationId(stationId);
    saveSelectedStation(stationId);
    setCachedWeekStrip(null);
  }, []);

  const handleManualRefresh = useCallback(() => {
    apiClient.clearLocalCache();
    setRefreshNonce((n) => n + 1);
  }, []);

  const handleSelectMethod = useCallback(
    (method: FishingMethodTab) => {
      setSelectedMethod(method);
      const allowed = METHOD_SPECIES_IDS[method] ?? METHOD_SPECIES_IDS['全部'];
      if (!allowed.includes(selectedSpeciesId) && allowed.length > 0) {
        setSelectedSpeciesId(allowed[0]);
      }
    },
    [selectedSpeciesId]
  );

  const handleSelectSpecies = useCallback((speciesId: string, method?: FishingMethodTab) => {
    setSelectedSpeciesId(speciesId);
    if (method) {
      setSelectedMethod(method);
    }
  }, []);

  const handleSelectTab = useCallback((tab: MainTab) => {
    setActiveTab(tab);
    setSettingsOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSelectDateAndGoTide = useCallback((date: string) => {
    setSelectedDate(date);
    setActiveTab('tide');
    setSettingsOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSaveCustomSpot = useCallback((spot: FishingSpot) => {
    setCustomSpots((prev) => {
      const exists = prev.some((s) => s.id === spot.id);
      const next = exists
        ? prev.map((s) => (s.id === spot.id ? { ...spot, isPreset: false } : s))
        : [{ ...spot, isPreset: false }, ...prev];
      saveCustomSpots(next);
      return next;
    });
  }, []);

  const handleDeleteCustomSpot = useCallback((spotId: string) => {
    setCustomSpots((prev) => {
      const next = prev.filter((s) => s.id !== spotId);
      saveCustomSpots(next);
      return next;
    });
  }, []);

  const handleImportCustomSpots = useCallback((imported: FishingSpot[]) => {
    setCustomSpots((prev) => {
      const map = new globalThis.Map<string, FishingSpot>();
      for (const s of prev) map.set(s.id, s);
      for (const s of imported) map.set(s.id, { ...s, isPreset: false });
      const next = Array.from(map.values());
      saveCustomSpots(next);
      return next;
    });
  }, []);

  const showWeekStrip = !settingsOpen && DAILY_TABS.has(activeTab);

  return (
    <div className="safe-main-pb min-h-screen overflow-x-clip bg-gradient-to-b from-[#081426] via-[#0B1C34] to-[#0E223D] text-[#F1F5F9]">
      {/* Sticky Single-Row Deep Ocean Top Header (Bottom Sheet Station Picker + Source Info + Aa Font) */}
      <TopBar
        stations={stations}
        selectedStationId={selectedStationId}
        onSelectStation={handleSelectStation}
        dashboardMeta={dashboard?.meta}
        loading={dashboardLoading}
        onRefresh={handleManualRefresh}
        fontSizeScale={fontSizeScale}
        onChangeFontSize={handleChangeFontSize}
        settingsOpen={settingsOpen}
        onToggleSettings={() => setSettingsOpen((v) => !v)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main Content Area */}
      <main
        className={`mx-auto px-3.5 pt-3.5 sm:px-5 ${
          activeTab === 'spots' && !settingsOpen ? 'max-w-6xl' : 'max-w-4xl'
        }`}
      >
        {settingsOpen ? (
          <SettingsView
            dashboard={dashboard}
            onConfigChanged={handleManualRefresh}
            fontSizeScale={fontSizeScale}
            onChangeFontSize={handleChangeFontSize}
            onFoundUpdate={(info) => setUpdateInfo(info)}
            onClose={() => setSettingsOpen(false)}
          />
        ) : (
          <div className="space-y-3.5">
            {showWeekStrip && (
              <WeekDateStrip
                days={weekDays}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
              />
            )}

            {showWeekStrip && dashboardError && (
              <StatusNoticeBanner
                message={dashboardError}
                onRetry={handleManualRefresh}
                loading={dashboardLoading}
              />
            )}

            {DAILY_TABS.has(activeTab) ? (
              dashboard ? (
                <>
                  {activeTab === 'weather' && (
                    <WeatherPage
                      dashboard={dashboard}
                      selectedMethod={selectedMethod}
                      selectedSpeciesId={selectedSpeciesId}
                      onSelectMethod={handleSelectMethod}
                      onSelectSpecies={handleSelectSpecies}
                      onJumpToFishing={() => handleSelectTab('fishing')}
                    />
                  )}
                  {activeTab === 'tide' && (
                    <TidePage
                      dashboard={dashboard}
                      onOpenSettings={() => setSettingsOpen(true)}
                    />
                  )}
                  {activeTab === 'wind' && <WindWavePage dashboard={dashboard} />}
                  {activeTab === 'fishing' && (
                    <FishingPage
                      dashboard={dashboard}
                      selectedMethod={selectedMethod}
                      selectedSpeciesId={selectedSpeciesId}
                      onSelectMethod={handleSelectMethod}
                      onSelectSpecies={handleSelectSpecies}
                    />
                  )}
                </>
              ) : (
                <div className="space-y-3.5">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-44 animate-pulse rounded-2xl border border-sky-400/20 bg-[#132946]/80"
                    />
                  ))}
                </div>
              )
            ) : activeTab === 'calendar' ? (
              <CalendarPage
                stationId={selectedStationId}
                stations={stations}
                selectedDate={selectedDate}
                onSelectDateAndGoTide={handleSelectDateAndGoTide}
              />
            ) : (
              <SpotsMapView
                presetSpots={presetSpots}
                customSpots={customSpots}
                stations={stations}
                selectedDate={selectedDate}
                presetOfflineNotice={presetOfflineNotice}
                onSaveCustomSpot={handleSaveCustomSpot}
                onDeleteCustomSpot={handleDeleteCustomSpot}
                onImportCustomSpots={handleImportCustomSpots}
              />
            )}
          </div>
        )}
      </main>

      {/* Bottom Floating Deep Ocean Glassmorphism 6-Tab Dock */}
      <BottomDock activeTab={activeTab} onSelectTab={handleSelectTab} />

      {/* In-App Auto-Update Modal */}
      {updateInfo && (
        <UpdateModal
          info={updateInfo}
          onDismiss={() => setUpdateInfo(null)}
          onIgnoreVersion={(ver) => {
            ignoreUpdateVersion(ver);
            setUpdateInfo(null);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ZhoushanAppContent />
    </AppErrorBoundary>
  );
}
