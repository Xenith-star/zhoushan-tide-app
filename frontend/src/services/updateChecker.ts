import { Capacitor, CapacitorHttp } from '@capacitor/core';

export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : '1.2.0';

const REPO_OWNER = 'Xenith-star';
const REPO_NAME = 'zhoushan-tide-app';
const GITHUB_LATEST_API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`;
const JSDELIVR_VERSION_URL = `https://cdn.jsdelivr.net/gh/${REPO_OWNER}/${REPO_NAME}@master/version.json`;
const DEFAULT_RELEASE_PAGE = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/latest`;

const STORAGE_IGNORED_KEY = 'zs_update_ignored_version_v1';
const STORAGE_LAST_CHECK_KEY = 'zs_update_last_check_at_v1';
const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes cooldown for automatic startup checks

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string[];
  downloadUrl: string;
  mirrorDownloadUrl: string;
  releasePageUrl: string;
  publishedAt?: string;
  source: 'github-api' | 'jsdelivr-cdn';
}

export function normalizeVersion(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .trim();
}

/**
 * Returns > 0 if version `a` is newer than `b`, 0 if equal, < 0 if older.
 */
export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

export function getIgnoredUpdateVersion(): string {
  try {
    return normalizeVersion(localStorage.getItem(STORAGE_IGNORED_KEY) || '');
  } catch {
    return '';
  }
}

export function ignoreUpdateVersion(version: string): void {
  try {
    const clean = normalizeVersion(version);
    if (clean) localStorage.setItem(STORAGE_IGNORED_KEY, clean);
  } catch {
    // Ignore storage errors
  }
}

export function clearIgnoredUpdateVersion(): void {
  try {
    localStorage.removeItem(STORAGE_IGNORED_KEY);
  } catch {
    // Ignore
  }
}

function buildMirrorUrl(githubDownloadUrl: string): string {
  if (!githubDownloadUrl) return '';
  if (githubDownloadUrl.startsWith('https://github.com/')) {
    return `https://gh-proxy.org/${githubDownloadUrl}`;
  }
  return githubDownloadUrl;
}

function parseReleaseNotes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean).slice(0, 8);
  }
  if (typeof raw === 'string') {
    const lines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && !line.startsWith('>'))
      .map((line) => line.replace(/^[-*•]\s*/, '').replace(/\*\*/g, '').trim())
      .filter(Boolean);
    if (lines.length > 0) return lines.slice(0, 8);
  }
  return ['优化潮汐渔情体验与稳定性，建议升级到最新版本。'];
}

async function fetchJsonDirect(url: string, timeoutMs = 6000): Promise<Record<string, unknown>> {
  const isNative = (() => {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  })();

  if (isNative) {
    const res = await CapacitorHttp.get({
      url,
      headers: {
        Accept: 'application/json',
        'User-Agent': `ZhoushanTideApp/${APP_VERSION}`,
      },
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      responseType: 'json',
      shouldEncodeUrlParams: false,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    const parsed = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON');
    return parsed as Record<string, unknown>;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = await res.json();
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON');
    return parsed as Record<string, unknown>;
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchFromGitHubReleaseApi(): Promise<Omit<AppUpdateInfo, 'hasUpdate' | 'currentVersion'>> {
  const data = await fetchJsonDirect(GITHUB_LATEST_API, 6000);
  const tagName = String(data.tag_name || data.name || '');
  const latestVersion = normalizeVersion(tagName);
  if (!latestVersion) throw new Error('Missing release version');

  const assets = Array.isArray(data.assets) ? data.assets : [];
  const apkAsset = assets.find((a) => {
    if (!a || typeof a !== 'object') return false;
    const name = String((a as Record<string, unknown>).name || '').toLowerCase();
    return name.endsWith('.apk');
  }) as Record<string, unknown> | undefined;

  const downloadUrl =
    (apkAsset && typeof apkAsset.browser_download_url === 'string'
      ? apkAsset.browser_download_url
      : '') ||
    `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/v${latestVersion}/zhoushan-tide-v${latestVersion}.apk`;

  const releasePageUrl =
    typeof data.html_url === 'string' && data.html_url ? data.html_url : DEFAULT_RELEASE_PAGE;

  return {
    latestVersion,
    releaseNotes: parseReleaseNotes(data.body),
    downloadUrl,
    mirrorDownloadUrl: buildMirrorUrl(downloadUrl),
    releasePageUrl,
    publishedAt: typeof data.published_at === 'string' ? data.published_at : undefined,
    source: 'github-api',
  };
}

async function fetchFromJsDelivrManifest(): Promise<Omit<AppUpdateInfo, 'hasUpdate' | 'currentVersion'>> {
  const url = `${JSDELIVR_VERSION_URL}?t=${Math.floor(Date.now() / 60000)}`;
  const data = await fetchJsonDirect(url, 6000);
  const latestVersion = normalizeVersion(String(data.version || data.tag || ''));
  if (!latestVersion) throw new Error('Missing manifest version');

  const downloadUrl =
    typeof data.downloadUrl === 'string' && data.downloadUrl
      ? data.downloadUrl
      : `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/v${latestVersion}/zhoushan-tide-v${latestVersion}.apk`;

  const releasePageUrl =
    typeof data.releasePageUrl === 'string' && data.releasePageUrl
      ? data.releasePageUrl
      : DEFAULT_RELEASE_PAGE;

  return {
    latestVersion,
    releaseNotes: parseReleaseNotes(data.releaseNotes),
    downloadUrl,
    mirrorDownloadUrl: buildMirrorUrl(downloadUrl),
    releasePageUrl,
    publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : undefined,
    source: 'jsdelivr-cdn',
  };
}

/**
 * Checks whether a newer release is available on GitHub Releases (with jsDelivr CDN fallback).
 * - When `force` is false (auto-check on startup): respects 30-min cooldown & ignored version.
 * - When `force` is true (manual check in Settings): always checks live and ignores cooldown/ignore.
 */
export async function checkForAppUpdate(options: { force?: boolean } = {}): Promise<AppUpdateInfo | null> {
  const force = Boolean(options.force);

  if (!force) {
    try {
      const last = Number(localStorage.getItem(STORAGE_LAST_CHECK_KEY) || '0');
      if (last > 0 && Date.now() - last < AUTO_CHECK_INTERVAL_MS) {
        return null;
      }
    } catch {
      // Ignore
    }
  }

  let remote: Omit<AppUpdateInfo, 'hasUpdate' | 'currentVersion'> | null = null;
  try {
    remote = await fetchFromGitHubReleaseApi();
  } catch {
    try {
      remote = await fetchFromJsDelivrManifest();
    } catch {
      if (force) {
        throw new Error('暂时无法连接更新服务器，请检查手机网络后重试');
      }
      return null;
    }
  }

  try {
    localStorage.setItem(STORAGE_LAST_CHECK_KEY, String(Date.now()));
  } catch {
    // Ignore
  }

  const isNewer = compareSemver(remote.latestVersion, APP_VERSION) > 0;
  const ignored = getIgnoredUpdateVersion();
  const shouldPrompt = isNewer && (force || ignored !== remote.latestVersion);

  return {
    ...remote,
    currentVersion: APP_VERSION,
    hasUpdate: shouldPrompt,
  };
}
