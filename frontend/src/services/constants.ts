import type { FishingMethodTab, FishingSpot, Station } from '../types/api';

export const DEFAULT_STATION_ID = 'daishan';
export const DEFAULT_SPECIES_ID = 'crucian-carp';
export const DEFAULT_FISHING_METHOD: FishingMethodTab = '台钓';

export const FISHING_METHOD_TABS: FishingMethodTab[] = ['台钓', '路亚', '海钓', '全部'];

/**
 * 9 species order — Crucian Carp (鲫鱼) ranked #1 (SPEC v1.2 §9.2)
 */
export const SPECIES_ORDER: string[] = [
  'crucian-carp',
  'carp',
  'culter',
  'black-bream',
  'sea-bass',
  'rockfish',
  'hairtail',
  'red-bream',
  'croaker',
];

export const METHOD_SPECIES_IDS: Record<FishingMethodTab, string[]> = {
  台钓: ['crucian-carp', 'carp', 'culter'],
  路亚: ['culter', 'sea-bass', 'black-bream', 'hairtail'],
  海钓: ['black-bream', 'sea-bass', 'rockfish', 'hairtail', 'red-bream', 'croaker'],
  全部: SPECIES_ORDER,
};

/**
 * Zhoushan 7 core tide stations — Daishan Gaoting ranked #1 (SPEC v1.1 §8.1)
 */
export const DEFAULT_STATIONS: Station[] = [
  { id: 'daishan', name: '岱山高亭', area: '岱山', lat: 30.244, lng: 122.204 },
  { id: 'dinghai', name: '定海', area: '舟山本岛', lat: 30.008, lng: 122.106 },
  { id: 'shenjiamen', name: '沈家门', area: '普陀', lat: 29.946, lng: 122.301 },
  { id: 'shengsi', name: '嵊泗泗礁', area: '嵊泗', lat: 30.727, lng: 122.457 },
  { id: 'zhujiajian', name: '朱家尖', area: '普陀东沙', lat: 29.882, lng: 122.415 },
  { id: 'dongji', name: '东极庙子湖', area: '东极列岛', lat: 30.193, lng: 122.685 },
  { id: 'yangshan', name: '洋山港', area: '小洋山', lat: 30.625, lng: 122.065 },
];

export const STATION_ORDER: string[] = DEFAULT_STATIONS.map((s) => s.id);

export function sortStationsWithDaishanFirst(stations: Station[]): Station[] {
  const rank = new Map(STATION_ORDER.map((id, idx) => [id, idx]));
  return [...stations].sort((a, b) => {
    const ra = rank.has(a.id) ? (rank.get(a.id) as number) : 999;
    const rb = rank.has(b.id) ? (rank.get(b.id) as number) : 999;
    return ra - rb;
  });
}

export const STATION_TIME_OFFSETS_MIN: Record<string, number> = {
  daishan: 22,
  dinghai: 0,
  shenjiamen: -18,
  shengsi: 35,
  zhujiajian: -25,
  dongji: -40,
  yangshan: 55,
};

export const FISHING_METHODS = ['台钓', '岸钓', '矶钓', '船钓', '路亚', '赶海'] as const;

export const COMMON_FISH_SPECIES = [
  '鲫鱼',
  '鲤鱼',
  '翘嘴',
  '黑鲷',
  '海鲈鱼',
  '虎头鱼',
  '带鱼',
  '真鲷',
  '黄姑鱼',
  '白姑鱼',
  '石斑鱼',
  '马鲛鱼',
] as const;

export const SPECIES_IMAGE_MAP: Record<string, string> = {
  'crucian-carp': '/images/fish/crucian-carp.png',
  carp: '/images/fish/carp.png',
  culter: '/images/fish/culter.png',
  'black-bream': '/images/fish/black-bream.png',
  'sea-bass': '/images/fish/sea-bass.png',
  rockfish: '/images/fish/rockfish.png',
  hairtail: '/images/fish/hairtail.png',
  'red-bream': '/images/fish/red-bream.png',
  croaker: '/images/fish/croaker.png',
  鲫鱼: '/images/fish/crucian-carp.png',
  鲤鱼: '/images/fish/carp.png',
  翘嘴: '/images/fish/culter.png',
  黑鲷: '/images/fish/black-bream.png',
  海鲈鱼: '/images/fish/sea-bass.png',
  虎头鱼: '/images/fish/rockfish.png',
  带鱼: '/images/fish/hairtail.png',
  真鲷: '/images/fish/red-bream.png',
  黄姑鱼: '/images/fish/croaker.png',
};

export const FALLBACK_PRESET_SPOTS: FishingSpot[] = [
  {
    id: 'preset-daishan-gaoting',
    name: '岱山高亭防波堤',
    stationId: 'daishan',
    lat: 30.2425,
    lng: 122.2125,
    terrain: '防波堤',
    methods: ['岸钓', '矶钓', '赶海'],
    fishSpecies: ['黑鲷', '虎头鱼', '黄姑鱼', '带鱼'],
    notes: '岱山经典岸钓位，秋冬夜间带鱼与大黑鲷表现稳定',
    isPreset: true,
  },
  {
    id: 'preset-daishan-lulan',
    name: '岱山鹿栏晴沙北礁',
    stationId: 'daishan',
    lat: 30.312,
    lng: 122.2385,
    terrain: '沙礁结合',
    methods: ['赶海', '岸钓', '路亚'],
    fishSpecies: ['海鲈鱼', '黄姑鱼', '梭子蟹'],
    notes: '退大潮滩涂宽阔适合赶海，涨潮礁角适合搜鲈鱼',
    isPreset: true,
  },
  {
    id: 'preset-shenjiamen-breakwater',
    name: '沈家门鲁家峙防波堤',
    stationId: 'shenjiamen',
    lat: 29.9395,
    lng: 122.2975,
    terrain: '防波堤/码头',
    methods: ['岸钓', '路亚', '矶钓'],
    fishSpecies: ['黑鲷', '海鲈鱼', '虎头鱼', '带鱼'],
    notes: '交通便利，涨潮半潮后鱼口明显，注意船只过往涌浪',
    isPreset: true,
  },
  {
    id: 'preset-zhujiajian-wushitang',
    name: '朱家尖乌石塘南礁',
    stationId: 'zhujiajian',
    lat: 29.9112,
    lng: 122.4148,
    terrain: '礁石/深槽',
    methods: ['矶钓', '路亚'],
    fishSpecies: ['黑鲷', '海鲈鱼', '真鲷', '虎头鱼'],
    notes: '外侧深水礁带，活汛涨潮鱼口佳，东北大风时需谨慎下礁',
    isPreset: true,
  },
  {
    id: 'preset-zhujiajian-dongsha',
    name: '朱家尖东沙湾礁角',
    stationId: 'zhujiajian',
    lat: 29.8805,
    lng: 122.4232,
    terrain: '沙滩/礁角',
    methods: ['岸钓', '赶海', '路亚'],
    fishSpecies: ['黄姑鱼', '海鲈鱼', '梭子蟹'],
    notes: '退潮可赶海拾贝，涨潮初流两侧礁角适合远投和路亚',
    isPreset: true,
  },
  {
    id: 'preset-dinghai-changzhi',
    name: '定海长峙岛南岸堤坝',
    stationId: 'dinghai',
    lat: 29.9725,
    lng: 122.1768,
    terrain: '海堤/慢流区',
    methods: ['岸钓', '路亚'],
    fishSpecies: ['黑鲷', '白姑鱼', '海鲈鱼'],
    notes: '风浪相对平缓，适合新手与夜钓，涨落转流前后开口积极',
    isPreset: true,
  },
  {
    id: 'preset-dinghai-yancang',
    name: '定海盐仓西码头外堤',
    stationId: 'dinghai',
    lat: 30.0158,
    lng: 122.0542,
    terrain: '码头/急流区',
    methods: ['岸钓', '船钓'],
    fishSpecies: ['海鲈鱼', '黄姑鱼', '带鱼'],
    notes: '水流较急，适合重铅底钓与活虾漂流钓鲈鱼',
    isPreset: true,
  },
  {
    id: 'preset-dongji-miaozihu',
    name: '东极庙子湖东侧礁群',
    stationId: 'dongji',
    lat: 30.1942,
    lng: 122.6952,
    terrain: '外海深水礁',
    methods: ['矶钓', '船钓', '路亚'],
    fishSpecies: ['黑鲷', '真鲷', '石斑鱼', '海鲈鱼'],
    notes: '外海清水鱼种丰富，但受涌浪影响大，务必穿救生衣与钉鞋',
    isPreset: true,
  },
  {
    id: 'preset-shengsi-sijiao',
    name: '嵊泗泗礁南长涂礁带',
    stationId: 'shengsi',
    lat: 30.7132,
    lng: 122.4825,
    terrain: '外海矶礁',
    methods: ['矶钓', '船钓'],
    fishSpecies: ['黑鲷', '石斑鱼', '马鲛鱼', '虎头鱼'],
    notes: '水深流稳，春秋大物频出，需提前关注船班与阵风预报',
    isPreset: true,
  },
  {
    id: 'preset-yangshan-xiaoyangshan',
    name: '小洋山沈家湾外侧堤礁',
    stationId: 'yangshan',
    lat: 30.6318,
    lng: 122.0785,
    terrain: '岛礁/堤坝',
    methods: ['岸钓', '矶钓', '路亚'],
    fishSpecies: ['海鲈鱼', '黑鲷', '虎头鱼'],
    notes: '桥墩与礁带交错，涨落平潮前后海鲈鱼活跃度高',
    isPreset: true,
  },
];

/** Map center covering Daishan and the Zhoushan archipelago */
export const ZHOUSHAN_MAP_CENTER: [number, number] = [30.18, 122.25];

const BEIJING_OFFSET_MS = 8 * 3_600_000;

/** Return YYYY-MM-DD in Asia/Shanghai (UTC+8) offset by `offsetDays` */
export function getBeijingDateString(offsetDays = 0, nowMs: number = Date.now()): string {
  const bj = new Date(nowMs + BEIJING_OFFSET_MS + offsetDays * 86_400_000);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getBeijingMonthString(offsetMonths = 0): string {
  const today = getBeijingDateString(0);
  const [y, m] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + offsetMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function shiftMonthString(monthStr: string, deltaMonths: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getBeijingNowParts(nowMs: number = Date.now()): {
  dateStr: string;
  hour: number;
  minute: number;
  second: number;
  totalMinutes: number;
} {
  const bj = new Date(nowMs + BEIJING_OFFSET_MS);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bj.getUTCDate()).padStart(2, '0');
  const hour = bj.getUTCHours();
  const minute = bj.getUTCMinutes();
  const second = bj.getUTCSeconds();
  return {
    dateStr: `${y}-${m}-${d}`,
    hour,
    minute,
    second,
    totalMinutes: hour * 60 + minute,
  };
}

export function formatChineseDateFull(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 4, 0, 0));
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${m}月${d}日 ${weekdays[dt.getUTCDay()]}`;
}

export function formatTimeAgoOrClock(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const bj = new Date(date.getTime() + BEIJING_OFFSET_MS);
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mm = String(bj.getUTCMinutes()).padStart(2, '0');
  const ss = String(bj.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatCoordShort(lat: number, lng: number): string {
  return `${lat.toFixed(2)}°N ${lng.toFixed(2)}°E`;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestStation(
  lat: number,
  lng: number,
  stations: Station[] = DEFAULT_STATIONS
): { station: Station; distanceKm: number } {
  let best = stations[0] ?? DEFAULT_STATIONS[0];
  let bestDist = Infinity;
  for (const s of stations) {
    const d = haversineKm(lat, lng, s.lat, s.lng);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return { station: best, distanceKm: Math.round(bestDist * 10) / 10 };
}
