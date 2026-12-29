import { Download, ExternalLink, ShieldCheck, Sparkles, X, Zap } from 'lucide-react';
import type { AppUpdateInfo } from '../services/updateChecker';

interface UpdateModalProps {
  info: AppUpdateInfo;
  onDismiss: () => void;
  onIgnoreVersion: (version: string) => void;
}

export function UpdateModal({ info, onDismiss, onIgnoreVersion }: UpdateModalProps) {
  const openDownload = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-3 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onDismiss}
      role="dialog"
      aria-modal="true"
      aria-label="发现新版本"
    >
      <div
        className="animate-sheet-up safe-bottom-sheet w-full max-w-md overflow-hidden rounded-3xl border border-sky-400/35 bg-[#10243E] shadow-[0_20px_50px_rgba(2,8,20,0.82)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative border-b border-sky-400/20 bg-gradient-to-r from-sky-500/25 via-cyan-500/15 to-[#10243E] px-5 pt-5 pb-4">
          <button
            type="button"
            onClick={onDismiss}
            className="absolute top-3.5 right-3.5 flex h-9 w-9 items-center justify-center rounded-xl bg-[#163254]/90 text-sky-200 transition hover:bg-sky-500/30 hover:text-white"
            aria-label="关闭更新提示"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-cyan-500 text-white shadow-[0_6px_18px_rgba(14,165,233,0.45)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-white">发现新版本</h2>
                <span className="rounded-full bg-emerald-500/25 px-2 py-0.5 text-[11px] font-extrabold text-[#6EE7B7] tabular-nums">
                  v{info.latestVersion}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-sky-200 tabular-nums">
                当前版本 v{info.currentVersion} → 最新版 v{info.latestVersion}
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4">
          <div>
            <div className="text-xs font-bold text-sky-300">更新内容</div>
            <ul className="scrollbar-thin mt-2 max-h-44 space-y-1.5 overflow-y-auto pr-1 text-xs leading-relaxed text-slate-100">
              {info.releaseNotes.map((line, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#38BDF8]" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/12 px-3 py-2 text-[11px] leading-relaxed text-emerald-100">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#4ADE80]" />
            <span>同签名正式版安装包，下载后直接覆盖安装即可，已收藏的钓点与设置全部保留。</span>
          </div>

          {/* Primary & Fallback Download Actions */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => openDownload(info.mirrorDownloadUrl || info.downloadUrl)}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-[0_6px_18px_rgba(14,165,233,0.4)] transition active:scale-[0.99] hover:brightness-110"
            >
              <Zap className="h-4 w-4" />
              立即更新（国内加速直链）
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openDownload(info.downloadUrl)}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#152E4F] px-3 py-1.5 text-xs font-bold text-sky-100 transition hover:border-sky-400/50 hover:bg-[#1B3B64]"
              >
                <Download className="h-3.5 w-3.5" />
                GitHub 官方直链
              </button>
              <button
                type="button"
                onClick={() => openDownload(info.releasePageUrl)}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#152E4F] px-3 py-1.5 text-xs font-bold text-sky-100 transition hover:border-sky-400/50 hover:bg-[#1B3B64]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                查看发布页
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-sky-400/15 pt-3 text-xs">
            <button
              type="button"
              onClick={() => onIgnoreVersion(info.latestVersion)}
              className="rounded-lg px-2 py-1 text-slate-400 transition hover:bg-sky-500/10 hover:text-slate-200"
            >
              忽略此版本
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg px-3 py-1 font-semibold text-sky-200 transition hover:bg-sky-500/15 hover:text-white"
            >
              稍后再说
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
