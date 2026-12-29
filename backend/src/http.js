/**
 * 轻量 HTTP 请求工具：带全程硬超时（含响应体读取），任何异常都抛出由调用方兜底。
 * 支持通过 setHttpTransport 注入原生传输层（如 CapacitorHttp），使手机端 APK 脱离后端直接联网。
 */

let customTransport = null;

/**
 * 注册自定义 HTTP 传输函数（仅在手机原生 App 直连模式下使用）：
 * fn({ url, headers, timeoutMs, responseType: 'json' | 'text' }) => Promise<any>
 */
export function setHttpTransport(fn) {
  customTransport = typeof fn === 'function' ? fn : null;
}

async function runWithTimeout(url, options, timeoutMs, reader, responseType = 'json') {
  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), timeoutMs);
  abortTimer.unref?.();
  let raceTimer;
  const timeoutRace = new Promise((_, reject) => {
    raceTimer = setTimeout(() => {
      controller.abort();
      reject(new Error(`timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    raceTimer.unref?.();
  });
  try {
    const work = (async () => {
      if (customTransport && reader) {
        return customTransport({
          url,
          headers: options?.headers || {},
          timeoutMs,
          responseType,
        });
      }
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (!reader) return res;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return reader(res);
    })();
    return await Promise.race([work, timeoutRace]);
  } catch (err) {
    throw new Error(err?.name === 'AbortError' ? `timeout after ${timeoutMs}ms` : String(err?.message || err));
  } finally {
    clearTimeout(abortTimer);
    clearTimeout(raceTimer);
  }
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  return runWithTimeout(url, options, timeoutMs, null, 'raw');
}

export async function fetchJsonWithTimeout(url, { timeoutMs = 5000, headers = {} } = {}) {
  return runWithTimeout(url, { headers }, timeoutMs, (res) => res.json(), 'json');
}

export async function fetchTextWithTimeout(url, { timeoutMs = 4000, headers = {} } = {}) {
  return runWithTimeout(url, { headers }, timeoutMs, (res) => res.text(), 'text');
}
