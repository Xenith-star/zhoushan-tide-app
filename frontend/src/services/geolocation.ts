import { Capacitor } from '@capacitor/core';
import { Geolocation, type CallbackID, type Position } from '@capacitor/geolocation';

export interface UserLocation {
  lat: number;
  lng: number;
  accuracy?: number;
  timestamp: number;
}

export interface ProgressiveLocateUpdateMeta {
  isFirstFix: boolean;
  improved: boolean;
  isConverged: boolean;
}

export type LocateDoneReason = 'converged' | 'timeout-with-fix' | 'fallback';

export interface ProgressiveLocateCallbacks {
  onUpdate: (loc: UserLocation, meta: ProgressiveLocateUpdateMeta) => void;
  onDone?: (loc: UserLocation, reason: LocateDoneReason) => void;
  onError?: (message: string) => void;
}

export interface ProgressiveLocateOptions {
  /** Stop watching early once accuracy reaches or beats this threshold (meters) */
  targetAccuracyM?: number;
  /** Maximum time to keep satellite/GPS watch alive before stopping (ms) */
  maxDurationMs?: number;
}

const PI = Math.PI;
const AXIS = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

/**
 * 将原始 GPS（WGS-84）坐标转换为高德地图使用的 GCJ-02 火星坐标，
 * 避免在国内高德卫星/标准底图上出现 ~500m 偏移。
 */
export function wgs84ToGcj02(lat: number, lng: number): { lat: number; lng: number } {
  if (outOfChina(lat, lng)) return { lat, lng };
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((AXIS * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((AXIS / sqrtMagic) * Math.cos(radLat) * PI);
  return {
    lat: lat + dLat,
    lng: lng + dLng,
  };
}

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function toUserLocation(coords: { latitude: number; longitude: number; accuracy?: number | null }, timestamp?: number): UserLocation {
  const acc =
    typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy) && coords.accuracy > 0
      ? Math.round(coords.accuracy)
      : undefined;
  return {
    lat: roundCoord(coords.latitude),
    lng: roundCoord(coords.longitude),
    accuracy: acc,
    timestamp: timestamp || Date.now(),
  };
}

/** Approximate great-circle distance in meters between two WGS-84 points */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = ((b.lat - a.lat) * PI) / 180;
  const dLng = ((b.lng - a.lng) * PI) / 180;
  const meanLat = (((a.lat + b.lat) / 2) * PI) / 180;
  const x = dLng * Math.cos(meanLat);
  return Math.sqrt(dLat * dLat + x * x) * 6_371_000;
}

function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function formatGeolocationError(err: unknown): string {
  if (err && typeof err === 'object') {
    const code = (err as { code?: number | string }).code;
    const message = String((err as { message?: string }).message ?? '');
    if (code === 1 || /denied|permission/i.test(message) || /OS-PLUG-GLOC-0003/i.test(String(code))) {
      return '定位权限未开启，请在系统设置中允许位置访问';
    }
    if (/disabled|settings/i.test(message) || /OS-PLUG-GLOC-0007|OS-PLUG-GLOC-0008/i.test(String(code))) {
      return '手机定位服务未开启，请先打开系统位置开关';
    }
    if (code === 3 || /timeout/i.test(message) || /OS-PLUG-GLOC-0010/i.test(String(code))) {
      return '定位超时，请移至开阔处或检查手机定位开关';
    }
  }
  return '暂时无法获取当前位置，请确认手机定位已开启';
}

function getBrowserSinglePosition(enableHighAccuracy: boolean, timeout: number, maximumAge: number): Promise<UserLocation> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('当前环境不支持定位功能'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(toUserLocation(pos.coords, pos.timestamp)),
      (err) => reject(new Error(formatGeolocationError(err))),
      { enableHighAccuracy, timeout, maximumAge }
    );
  });
}

async function ensureNativePermissions(): Promise<void> {
  const perm = await Geolocation.checkPermissions();
  if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
    const req = await Geolocation.requestPermissions({
      permissions: ['location', 'coarseLocation'],
    });
    if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
      throw new Error('定位权限被拒绝，请在手机应用权限中允许位置访问');
    }
  }
}

/**
 * 渐进式高精度定位（WGS-84）：
 * 1. maximumAge = 0，拒绝陈旧缓存的粗略基站位置；
 * 2. 通过 watchPosition 持续收敛卫星（GPS/北斗）信号：首帧秒出，随后最多 12 秒内实时收紧精度；
 * 3. 一旦精度达到 <= targetAccuracyM（默认 15m）自动停表省电；
 * 4. 安卓原生显式开启 enableLocationFallback，若 GMS 异常自动降级到 WebView 定位；
 * 5. 返回 cancel() 清理函数，页面切换或再次点击定位时立即关闭 GPS。
 */
export function startProgressiveLocate(
  callbacks: ProgressiveLocateCallbacks,
  options: ProgressiveLocateOptions = {}
): () => void {
  const targetAccuracyM = options.targetAccuracyM ?? 15;
  const maxDurationMs = options.maxDurationMs ?? 12000;

  let stopped = false;
  let bestFix: UserLocation | null = null;
  let nativeWatchId: CallbackID | null = null;
  let browserWatchId: number | null = null;
  let deadlineTimer: number | null = null;

  const clearWatches = () => {
    if (deadlineTimer !== null) {
      window.clearTimeout(deadlineTimer);
      deadlineTimer = null;
    }
    if (nativeWatchId !== null) {
      const id = nativeWatchId;
      nativeWatchId = null;
      void Geolocation.clearWatch({ id }).catch(() => {});
    }
    if (browserWatchId !== null) {
      const id = browserWatchId;
      browserWatchId = null;
      try {
        navigator.geolocation?.clearWatch(id);
      } catch {
        // ignore
      }
    }
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearWatches();
  };

  const handleCandidateFix = (candidate: UserLocation) => {
    if (stopped) return;

    const isFirstFix = bestFix === null;
    let shouldEmit = false;
    let improved = false;

    if (isFirstFix) {
      bestFix = candidate;
      shouldEmit = true;
      improved = true;
    } else if (bestFix) {
      const prevAcc = bestFix.accuracy ?? Number.POSITIVE_INFINITY;
      const nextAcc = candidate.accuracy ?? Number.POSITIVE_INFINITY;
      const movedM = distanceMeters(bestFix, candidate);

      if (nextAcc < prevAcc - 1) {
        bestFix = candidate;
        shouldEmit = true;
        improved = true;
      } else if (nextAcc <= targetAccuracyM + 5 && movedM >= 3) {
        bestFix = candidate;
        shouldEmit = true;
        improved = false;
      }
    }

    const isConverged =
      bestFix?.accuracy !== undefined && bestFix.accuracy <= targetAccuracyM;

    if (shouldEmit && bestFix) {
      callbacks.onUpdate(bestFix, { isFirstFix, improved, isConverged });
    }

    if (isConverged && bestFix) {
      const finalFix = bestFix;
      stop();
      callbacks.onDone?.(finalFix, 'converged');
    }
  };

  const startBrowserWatch = () => {
    if (stopped) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      stop();
      callbacks.onError?.('当前环境不支持定位功能');
      return;
    }

    try {
      browserWatchId = navigator.geolocation.watchPosition(
        (pos) => handleCandidateFix(toUserLocation(pos.coords, pos.timestamp)),
        (err) => {
          if (stopped) return;
          if (err.code === err.PERMISSION_DENIED) {
            stop();
            callbacks.onError?.(formatGeolocationError(err));
          }
          // Non-fatal timeout/unavailable: wait for deadline fallback
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: maxDurationMs,
        }
      );
    } catch (err) {
      stop();
      callbacks.onError?.(formatGeolocationError(err));
    }
  };

  const runDeadlineFallback = async () => {
    if (stopped) return;
    clearWatches();

    if (bestFix) {
      const finalFix = bestFix;
      stopped = true;
      callbacks.onDone?.(finalFix, 'timeout-with-fix');
      return;
    }

    // No high-accuracy fix before deadline: try one quick network/coarse fix
    try {
      let fallbackLoc: UserLocation;
      if (isNativePlatform()) {
        try {
          const pos = await Geolocation.getCurrentPosition({
            enableHighAccuracy: false,
            timeout: 5500,
            maximumAge: 10000,
            enableLocationFallback: true,
          });
          fallbackLoc = toUserLocation(pos.coords, pos.timestamp);
        } catch {
          fallbackLoc = await getBrowserSinglePosition(false, 5000, 10000);
        }
      } else {
        fallbackLoc = await getBrowserSinglePosition(false, 5000, 10000);
      }
      if (stopped) return;
      bestFix = fallbackLoc;
      stopped = true;
      callbacks.onUpdate(fallbackLoc, {
        isFirstFix: true,
        improved: true,
        isConverged: false,
      });
      callbacks.onDone?.(fallbackLoc, 'fallback');
    } catch (err) {
      if (stopped) return;
      stopped = true;
      callbacks.onError?.(formatGeolocationError(err));
    }
  };

  deadlineTimer = window.setTimeout(() => {
    void runDeadlineFallback();
  }, maxDurationMs);

  if (isNativePlatform()) {
    void (async () => {
      try {
        await ensureNativePermissions();
        if (stopped) return;

        const watchId = await Geolocation.watchPosition(
          {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: maxDurationMs,
            interval: 1500,
            minimumUpdateInterval: 1000,
            enableLocationFallback: true,
          },
          (position: Position | null, err?: unknown) => {
            if (stopped) return;
            if (position) {
              handleCandidateFix(toUserLocation(position.coords, position.timestamp));
              return;
            }
            if (err) {
              const msg = formatGeolocationError(err);
              if (msg.includes('权限') || msg.includes('位置开关')) {
                stop();
                callbacks.onError?.(msg);
              }
            }
          }
        );

        if (stopped) {
          void Geolocation.clearWatch({ id: watchId }).catch(() => {});
          return;
        }
        nativeWatchId = watchId;
      } catch (err) {
        if (stopped) return;
        const msg = formatGeolocationError(err);
        if (msg.includes('权限') || msg.includes('位置开关')) {
          stop();
          callbacks.onError?.(msg);
          return;
        }
        // GMS / plugin failure on domestic ROMs -> seamlessly fall back to WebView geolocation
        startBrowserWatch();
      }
    })();
  } else {
    startBrowserWatch();
  }

  return stop;
}

/**
 * 一次性 Promise 封装（保留兼容调用）
 */
export function getCurrentUserLocation(): Promise<UserLocation> {
  return new Promise((resolve, reject) => {
    let latest: UserLocation | null = null;
    startProgressiveLocate(
      {
        onUpdate: (loc) => {
          latest = loc;
        },
        onDone: (loc) => resolve(loc),
        onError: (msg) => {
          if (latest) resolve(latest);
          else reject(new Error(msg));
        },
      },
      { targetAccuracyM: 25, maxDurationMs: 9000 }
    );
  });
}
