/**
 * 轻量 HTTP 请求工具：带全程硬超时（含响应体读取），任何异常都抛出由调用方兜底。
 */

async function runWithTimeout(url, options, timeoutMs, reader) {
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
  return runWithTimeout(url, options, timeoutMs, null);
}

export async function fetchJsonWithTimeout(url, { timeoutMs = 5000, headers = {} } = {}) {
  return runWithTimeout(url, { headers }, timeoutMs, (res) => res.json());
}

export async function fetchTextWithTimeout(url, { timeoutMs = 4000, headers = {} } = {}) {
  return runWithTimeout(url, { headers }, timeoutMs, (res) => res.text());
}
