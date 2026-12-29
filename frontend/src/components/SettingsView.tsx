import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Save,
  ServerOff,
  Smartphone,
  Type,
} from 'lucide-react';
import type { DashboardResponse, HealthResponse } from '../types/api';
import { apiClient, isNativeApp, isStandaloneMode } from '../services/api';
import {
  APP_VERSION,
  checkForAppUpdate,
  type AppUpdateInfo,
} from '../services/updateChecker';
import {
  FONT_SIZE_OPTIONS,
  clearQWeatherConfig,
  loadApiBaseUrl,
  loadQWeatherConfig,
  saveApiBaseUrl,
  saveQWeatherConfig,
  type FontSizeScale,
} from '../services/storage';
import { formatTimeAgoOrClock } from '../services/constants';
import { SourceBadge } from './ui/Badges';

interface SettingsViewProps {
  dashboard: DashboardResponse | null;
  onConfigChanged: () => void;
  fontSizeScale: FontSizeScale;
  onChangeFontSize: (scale: FontSizeScale) => void;
  onFoundUpdate?: (info: AppUpdateInfo) => void;
  onClose?: () => void;
}

export function SettingsView({
  dashboard,
  onConfigChanged,
  fontSizeScale,
  onChangeFontSize,
  onFoundUpdate,
  onClose,
}: SettingsViewProps) {
  const [apiKey, setApiKey] = useState(() => loadQWeatherConfig().apiKey);
  const [apiHost, setApiHost] = useState(() => loadQWeatherConfig().apiHost);
  const [apiBaseUrl, setApiBaseUrl] = useState(() => loadApiBaseUrl());
  const [showKey, setShowKey] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<{ kind: 'ok' | 'info' | 'err'; text: string } | null>(null);

  const handleCheckUpdate = async () => {
    setUpdateChecking(true);
    setUpdateMessage(null);
    try {
      const res = await checkForAppUpdate({ force: true });
      if (res?.hasUpdate) {
        setUpdateMessage({ kind: 'ok', text: `发现新版本 v${res.latestVersion}，已弹出更新窗口。` });
        onFoundUpdate?.(res);
      } else {
        setUpdateMessage({
          kind: 'info',
          text: `当前已是最新版本 v${APP_VERSION}${res ? `（云端最新 v${res.latestVersion}）` : ''}。`,
        });
      }
    } catch (err) {
      setUpdateMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : '检查更新失败，请稍后重试',
      });
    } finally {
      setUpdateChecking(false);
    }
  };

  const checkHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await apiClient.getHealth();
      setHealth(res);
    } catch (err) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : '无法连接后端服务');
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveQWeatherConfig({ apiKey, apiHost });
    saveApiBaseUrl(apiBaseUrl);
    apiClient.clearLocalCache();
    const standalone = isStandaloneMode();
    setSaveFeedback(
      apiKey.trim()
        ? standalone
          ? '已保存和风天气 Key，手机端将直接连接和风天气刷新实况与鱼情（无需任何中转服务器）。'
          : '已保存接口与和风天气配置到本地，正在使用新配置刷新实况数据。'
        : standalone
          ? '配置已更新：当前处于手机端免服务器直连模式，自动直连免费实况与舟山引航站。'
          : '配置已更新：当前未填和风 Key，将使用免费实况兜底模式。'
    );
    onConfigChanged();
    void checkHealth();
  };

  const handleReset = () => {
    clearQWeatherConfig();
    saveApiBaseUrl('');
    apiClient.clearLocalCache();
    setApiKey('');
    setApiHost('');
    setApiBaseUrl('');
    setSaveFeedback(
      isNativeApp()
        ? '已恢复默认：手机端免服务器直连模式（Open-Meteo 实时天气 + 舟山引航站实测校准）。'
        : '已清空本地 Key 与自定义接口地址，恢复默认同域 + 免 Key 实况模式。'
    );
    onConfigChanged();
    void checkHealth();
  };

  const standaloneActive = isStandaloneMode();

  const official = dashboard?.meta.sources.official;
  const activeFontOpt =
    FONT_SIZE_OPTIONS.find((o) => o.id === fontSizeScale) ?? FONT_SIZE_OPTIONS[0];

  return (
    <div className="space-y-4 pb-6">
      {onClose && (
        <div className="flex items-center justify-between rounded-2xl border border-sky-400/25 bg-[#132946] px-4 py-3 shadow-[0_6px_20px_rgba(2,8,20,0.35)]">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-400/30 bg-[#0D1E36] px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回
            </button>
            <h1 className="text-sm font-extrabold text-white">设置与数据源</h1>
          </div>
          {dashboard && <SourceBadge mode={dashboard.meta.sourceMode} />}
        </div>
      )}

      {/* Global Font Size Adjustment Card (4 Levels + Live Preview) */}
      <section className="rounded-2xl border border-sky-400/25 bg-[#132946] p-5 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
              <Type className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-white">字体大小调节</h2>
              <p className="text-xs text-sky-300">
                实时调整全站文字比例并自动保存，也可随时点击顶部「Aa」快捷切换
              </p>
            </div>
          </div>
          <span className="rounded-full border border-sky-400/40 bg-sky-500/20 px-2.5 py-0.5 text-xs font-bold text-sky-200">
            当前：{activeFontOpt.label} ({activeFontOpt.percent})
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {FONT_SIZE_OPTIONS.map((opt) => {
            const active = opt.id === fontSizeScale;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeFontSize(opt.id)}
                className={`rounded-xl border px-3 py-2.5 text-center transition ${
                  active
                    ? 'border-sky-300 bg-gradient-to-b from-sky-500 to-cyan-600 text-white shadow-[0_4px_14px_rgba(14,165,233,0.38)]'
                    : 'border-sky-400/20 bg-[#0D1E36] text-slate-100 hover:border-sky-400/45 hover:bg-[#173357]'
                }`}
              >
                <div className="text-sm font-extrabold">{opt.label}</div>
                <div
                  className={`mt-0.5 text-xs tabular-nums ${
                    active ? 'text-sky-100' : 'text-sky-300'
                  }`}
                >
                  {opt.percent} · {opt.px}px
                </div>
              </button>
            );
          })}
        </div>

        {/* Live Font Size Preview Box */}
        <div className="mt-3.5 rounded-xl border border-sky-400/20 bg-[#0D1E36] p-3.5">
          <div className="text-[11px] font-semibold text-sky-300">实时文字效果预览</div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
            <span className="text-base font-extrabold text-white">岱山高亭 · 涨潮中 3.12m</span>
            <span className="rounded-full border border-green-400/45 bg-green-500/20 px-2 py-0.5 text-xs font-bold text-[#4ADE80]">
              有口 80分
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-200">
            今日气压稳定、微风轻浪，上午 10:00–14:00 鲫鱼与黑鲷鱼口活跃，适合海边及近岸作钓。
          </p>
        </div>
      </section>

      {/* QWeather Config Card */}
      <section className="rounded-2xl border border-sky-400/25 bg-[#132946] p-5 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-white">和风天气 API 配置（可选）</h2>
              <p className="text-xs text-sky-300">
                仅存于本机浏览器 localStorage，请求时通过 Header 透传，不留存任何服务器数据库
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-sky-400/40 bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200">
            {apiKey.trim() ? '已配置自定义 Key' : '免 Key 免费模式'}
          </span>
        </div>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-sky-200">
                和风天气 API Key（X-QWeather-Key）
              </label>
              <div className="relative mt-1.5">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    setSaveFeedback(null);
                  }}
                  placeholder="留空即使用 Open-Meteo 免费实况兜底"
                  className="w-full rounded-xl border border-sky-400/25 bg-[#0D1E36] py-2.5 pr-10 pl-3.5 text-sm text-white placeholder-slate-400 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/30"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-sky-300 hover:text-white"
                  aria-label={showKey ? '隐藏 Key' : '显示 Key'}
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-sky-200">
                专属 API Host（X-QWeather-Host，可选）
              </label>
              <input
                type="text"
                value={apiHost}
                onChange={(e) => {
                  setApiHost(e.target.value);
                  setSaveFeedback(null);
                }}
                placeholder="默认 devapi.qweather.com 或新版专属域名"
                className="mt-1.5 w-full rounded-xl border border-sky-400/25 bg-[#0D1E36] px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/30"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-sky-200">
                自定义后端中转地址（可选，安卓 App 留空即可免服务器直连）
              </label>
              <input
                type="url"
                value={apiBaseUrl}
                onChange={(e) => {
                  setApiBaseUrl(e.target.value);
                  setSaveFeedback(null);
                }}
                placeholder="默认留空（安卓端自动直连实况源；如需走自建云端/局域网可填 https://...）"
                className="mt-1.5 w-full rounded-xl border border-sky-400/25 bg-[#0D1E36] px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/30"
              />
            </div>
          </div>

          {saveFeedback && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{saveFeedback}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:brightness-110"
            >
              <Save className="h-3.5 w-3.5" />
              保存并刷新数据
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#0D1E36] px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-sky-500/20 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              一键清空恢复免 Key 模式
            </button>
          </div>
        </form>
      </section>

      {/* Backend Health & Data Sources */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-sky-400/25 bg-[#132946] p-5 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                <Activity className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-extrabold text-white">后端服务健康检查</h2>
            </div>
            <button
              type="button"
              onClick={() => void checkHealth()}
              disabled={healthLoading}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-[#0D1E36] px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
              检测
            </button>
          </div>

          <div className="mt-4 space-y-2.5 text-xs">
            {health ? (
              <>
                <div className="flex items-center justify-between rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2.5">
                  <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    {standaloneActive ? '手机端免服务器直连在线' : '后端服务在线'}
                  </span>
                  <span className="font-mono text-[11px] text-emerald-200">{health.service}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[#0D1E36] px-3.5 py-2.5">
                  <span className="text-sky-300">{standaloneActive ? '运行模式' : '服务端环境变量 Key'}</span>
                  <span className="font-semibold text-white">
                    {standaloneActive
                      ? 'App 原生直连（无需电脑主机/中转服）'
                      : health.hasServerQWeatherKey
                        ? '已配置'
                        : '未配置（使用前端或免费兜底）'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[#0D1E36] px-3.5 py-2.5">
                  <span className="text-sky-300">心跳时间</span>
                  <span className="font-semibold text-white tabular-nums">
                    {formatTimeAgoOrClock(health.timestamp)}
                  </span>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-amber-400/35 bg-amber-950/50 p-3.5 text-amber-100">
                <div className="flex items-center gap-2 font-bold">
                  <ServerOff className="h-4 w-4 text-[#FBBF24]" />
                  {healthLoading ? '正在连接 /api/health …' : '本地后端暂未连接'}
                </div>
                {healthError && <p className="mt-1 text-[11px] leading-relaxed">{healthError}</p>}
                <p className="mt-1.5 text-[11px] text-amber-200">
                  开发模式请确认后端已监听{' '}
                  <code className="rounded bg-[#0D1E36] px-1.5 py-0.5 text-sky-200">
                    http://localhost:3001
                  </code>
                  ，当前前端已自动启用离线参考模式。
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-sky-400/25 bg-[#132946] p-5 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                <Database className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-extrabold text-white">当前数据源与官方水位状态</h2>
            </div>
            {dashboard && <SourceBadge mode={dashboard.meta.sourceMode} />}
          </div>

          <div className="mt-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0D1E36] px-3.5 py-2.5">
              <span className="shrink-0 text-sky-300">天气与海况源</span>
              <span className="truncate font-semibold text-white">
                {dashboard?.meta.sources.weather ?? 'Open-Meteo 免费全球气象模型'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0D1E36] px-3.5 py-2.5">
              <span className="shrink-0 text-sky-300">潮汐预报源</span>
              <span className="truncate font-semibold text-white">
                {dashboard?.meta.sources.tide ?? '舟山半日潮调和推算模型'}
              </span>
            </div>
            <div
              className={`rounded-xl border px-3.5 py-2.5 ${
                official?.available
                  ? 'border-emerald-400/40 bg-emerald-500/12'
                  : 'border-sky-400/20 bg-[#0D1E36]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-white">
                  {official?.name ?? '舟山引航站实测水位 (hai.tsphp.com)'}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                    official?.available
                      ? 'bg-emerald-500/25 text-[#6EE7B7]'
                      : 'bg-slate-700/70 text-slate-200'
                  }`}
                >
                  {official?.available
                    ? official.realtimeWaterLevelCm !== null
                      ? `${official.portName || '高亭港区'} ${(official.realtimeWaterLevelCm / 100).toFixed(2)}m (${official.realtimeWaterLevelCm}cm)`
                      : '已连通'
                    : '未连通 / 调和推算中'}
                </span>
              </div>
              {official?.observedAt && (
                <div className="mt-1 text-[10.5px] font-semibold text-emerald-200 tabular-nums">
                  实测观测时间：{official.observedAt}（舟山引航站每 5 分钟更新）
                </div>
              )}
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                {official?.note ?? '舟山官方实时水位（hai.tsphp.com）为辅助实测校验源，超时自动降级，不影响主功能。'}
              </p>
            </div>
            <p className="rounded-xl border border-sky-400/20 bg-sky-500/10 px-3 py-2 text-[11px] leading-relaxed text-sky-200">
              提示：如需国内气象台级精细预报与港口官方潮汐表，可在上方填入免费和风天气 API Key，保存后自动优先切换为官方数据。
            </p>
          </div>
        </section>
      </div>

      {/* Serverless Deployment Guide + PWA Tip */}
      <section className="rounded-2xl border border-sky-400/25 bg-[#132946] p-5 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
            <Cloud className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-white">无服务器免费部署指南（免买域名 · 零数据库）</h2>
            <p className="text-xs text-sky-300">
              前端默认使用同域相对路径{' '}
              <code className="rounded bg-[#0D1E36] px-1 text-sky-200">/api/...</code>，可直接托管至免费 Serverless 平台
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
          <div className="rounded-xl border border-sky-400/20 bg-[#0D1E36] p-4">
            <h3 className="text-xs font-extrabold text-sky-300">方案 A：Vercel 一键部署（推荐）</h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-200">
              <li>将本项目仓库推送至 GitHub（支持私有仓库）。</li>
              <li>登录 Vercel 导入仓库，构建前端输出目录 <code className="rounded bg-[#152E4F] px-1 text-sky-200">frontend/dist</code>，并将 <code className="rounded bg-[#152E4F] px-1 text-sky-200">backend/api</code> 映射为 <code className="rounded bg-[#152E4F] px-1 text-sky-200">/api/*</code> Serverless Functions。</li>
              <li>可选配置 <code className="rounded bg-[#152E4F] px-1 text-sky-200">QWEATHER_API_KEY</code>，不填即可开箱使用免费实况兜底。</li>
              <li>部署完成后直接使用免费 HTTPS 域名 <code className="rounded bg-[#152E4F] px-1 text-sky-200">*.vercel.app</code> 访问。</li>
            </ol>
          </div>

          <div className="rounded-xl border border-sky-400/20 bg-[#0D1E36] p-4">
            <h3 className="text-xs font-extrabold text-sky-300">方案 B：Cloudflare Pages 部署</h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-200">
              <li>在 Cloudflare Pages 关联 Git 仓库，构建目录设为 <code className="rounded bg-[#152E4F] px-1 text-sky-200">frontend</code>，命令为 <code className="rounded bg-[#152E4F] px-1 text-sky-200">npm run build</code>，输出目录 <code className="rounded bg-[#152E4F] px-1 text-sky-200">dist</code>。</li>
              <li>将后端路由接入 Cloudflare Pages Functions（<code className="rounded bg-[#152E4F] px-1 text-sky-200">/api/*</code>）或独立 Worker 反代。</li>
              <li>自动获赠免费 HTTPS 域名 <code className="rounded bg-[#152E4F] px-1 text-sky-200">*.pages.dev</code>，无需自购域名与云服务器。</li>
              <li>所有私密钓点仅保存在浏览器本地，支持随时导出 JSON 备份。</li>
            </ol>
          </div>
        </div>

        <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-sky-400/25 bg-sky-500/12 px-3.5 py-2.5 text-xs text-sky-100">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
          <p className="leading-relaxed">
            <strong className="text-white">手机安装为桌面 App（PWA）：</strong>
            在 iPhone Safari 点击底部「分享 → 添加到主屏幕」，或在 Android Chrome 点击菜单「添加到主屏幕 / 安装应用」，即可全屏启动舟山潮汐渔情。
          </p>
        </div>
      </section>

      {/* App Version & Auto-Update Check Card */}
      <section className="rounded-2xl border border-sky-400/25 bg-[#132946] p-5 shadow-[0_6px_22px_rgba(2,8,20,0.35)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-extrabold text-white">应用版本与自动更新</h2>
                <span className="rounded-full border border-sky-400/40 bg-sky-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-200 tabular-nums">
                  v{APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-sky-300">
                安卓端打开时自动检测新版本并弹窗提醒 · 正式版固定签名支持无损覆盖安装
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCheckUpdate()}
            disabled={updateChecking}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:brightness-110 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${updateChecking ? 'animate-spin' : ''}`} />
            {updateChecking ? '检测中…' : '检查更新'}
          </button>
        </div>

        {updateMessage && (
          <div
            className={`mt-3 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
              updateMessage.kind === 'ok'
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                : updateMessage.kind === 'err'
                  ? 'border-amber-400/40 bg-amber-950/50 text-amber-200'
                  : 'border-sky-400/30 bg-[#0D1E36] text-sky-100'
            }`}
          >
            {updateMessage.text}
          </div>
        )}
      </section>

      {/* Disclaimer Footer */}
      <footer className="rounded-xl border border-sky-400/20 bg-[#0F2440]/85 px-4 py-3 text-[11px] leading-relaxed text-slate-300">
        {dashboard?.disclaimer ??
          '潮汐与海况数据仅供参考，不作为航海或下海安全依据，出钓前请以官方海洋预报及海事通告为准。'}
      </footer>
    </div>
  );
}
