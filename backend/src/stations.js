/**
 * 舟山 7 大核心潮汐站点元数据（与 docs/SPEC.md 第 3 节、第 8.1 节一致）
 * 顺序（v1.1）：岱山高亭置顶 → 定海 → 沈家门 → 嵊泗泗礁 → 朱家尖 → 东极庙子湖 → 洋山港
 * tideOffsetMin：潮时偏移（分钟，相对定海）
 * rangeFactor：潮差相对定海的比例系数（调和模型使用）
 */
export const STATIONS = [
  {
    id: 'daishan',
    name: '岱山高亭',
    area: '岱山',
    lat: 30.244,
    lng: 122.204,
    tideOffsetMin: 22,
    rangeFactor: 1.0,
  },
  {
    id: 'dinghai',
    name: '定海',
    area: '舟山本岛',
    lat: 30.008,
    lng: 122.106,
    tideOffsetMin: 0,
    rangeFactor: 1.0,
  },
  {
    id: 'shenjiamen',
    name: '沈家门',
    area: '普陀',
    lat: 29.946,
    lng: 122.301,
    tideOffsetMin: -18,
    rangeFactor: 0.94,
  },
  {
    id: 'shengsi',
    name: '嵊泗泗礁',
    area: '嵊泗',
    lat: 30.727,
    lng: 122.457,
    tideOffsetMin: 35,
    rangeFactor: 1.06,
  },
  {
    id: 'zhujiajian',
    name: '朱家尖',
    area: '普陀东沙',
    lat: 29.882,
    lng: 122.415,
    tideOffsetMin: -25,
    rangeFactor: 1.02,
  },
  {
    id: 'dongji',
    name: '东极庙子湖',
    area: '东极列岛',
    lat: 30.193,
    lng: 122.685,
    tideOffsetMin: -40,
    rangeFactor: 1.04,
  },
  {
    id: 'yangshan',
    name: '洋山港',
    area: '小洋山',
    lat: 30.625,
    lng: 122.065,
    tideOffsetMin: 55,
    rangeFactor: 1.1,
  },
];

/** v1.1：默认站点改为岱山高亭 */
export const DEFAULT_STATION_ID = 'daishan';

/** 对外返回的站点字段（严格按契约） */
export function publicStation(st) {
  return { id: st.id, name: st.name, area: st.area, lat: st.lat, lng: st.lng };
}

export function publicStations() {
  return STATIONS.map(publicStation);
}

export function getStation(id) {
  if (typeof id !== 'string') return null;
  return STATIONS.find((s) => s.id === id.trim().toLowerCase()) || null;
}

/** 球面距离（km） */
export function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** 根据经纬度匹配最近的舟山站点 */
export function findNearestStation(lat, lng) {
  let best = STATIONS[0];
  let bestDist = Infinity;
  for (const st of STATIONS) {
    const d = distanceKm(lat, lng, st.lat, st.lng);
    if (d < bestDist) {
      bestDist = d;
      best = st;
    }
  }
  return { station: best, distanceKm: Math.round(bestDist * 10) / 10 };
}
