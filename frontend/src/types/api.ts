export type SourceMode = 'qweather' | 'fallback-live' | 'fallback-offline' | 'client-offline';

export type TideTrend = 'rising' | 'falling' | 'slack';

export type FishingLevel = 'excellent' | 'good' | 'fair' | 'poor' | 'danger';

export type TideClass = '大潮' | '中潮' | '小潮';

export type FishingMethodTab = '台钓' | '路亚' | '海钓' | '全部';

export type SpeciesRatingLabel = '爆护' | '有口' | '一般' | '偏弱' | '谨慎';

export interface HealthResponse {
  ok: boolean;
  service: string;
  hasServerQWeatherKey: boolean;
  timestamp: string;
}

export interface Station {
  id: string;
  name: string;
  area: string;
  lat: number;
  lng: number;
}

export interface StationsResponse {
  stations: Station[];
}

export interface OfficialSourceStatus {
  available: boolean;
  name: string;
  portName?: string;
  realtimeWaterLevelCm: number | null;
  observedAt?: string;
  note: string;
}

export interface DashboardMeta {
  stationId: string;
  stationName: string;
  date: string;
  updatedAt: string;
  sourceMode: SourceMode | string;
  sources: {
    tide: string;
    weather: string;
    official: OfficialSourceStatus;
  };
}

export interface TideNextEvent {
  type: 'high' | 'low';
  label: string;
  time: string;
  height: number;
  countdownMinutes: number;
}

export interface TideExtreme {
  type: 'high' | 'low';
  time: string;
  height: number;
}

export interface TideHourlyPoint {
  hour: string;
  height: number;
  trend: TideTrend | string;
}

export interface TideMultiDayDay {
  dayIndex: number;
  date: string;
  label: string;
  shortDate: string;
  weekday?: string;
  sunrise: string;
  sunset: string;
  tideType: string;
}

export interface TideMultiDayHourlyPoint {
  index: number;
  dayIndex: number;
  date: string;
  hour: string;
  height: number;
  trend: TideTrend | string;
}

export interface TideMultiDayExtreme {
  dayIndex: number;
  date: string;
  type: 'high' | 'low';
  time: string;
  hourFloat: number;
  height: number;
}

export interface TideMultiDayData {
  days: TideMultiDayDay[];
  hourly: TideMultiDayHourlyPoint[];
  extremes: TideMultiDayExtreme[];
}

export interface TideCalibration {
  applied: boolean;
  offsetM: number;
  portName: string | null;
  observedHeightM: number | null;
  observedAt: string | null;
  rawModelHeightM: number;
}

export interface TideData {
  currentHeight: number;
  unit: string;
  trend: TideTrend | string;
  trendLabel: string;
  tideType: string;
  tidalRange: number;
  nextEvent: TideNextEvent;
  extremes: TideExtreme[];
  hourly: TideHourlyPoint[];
  multiDay?: TideMultiDayData;
  calibration?: TideCalibration | null;
}

export interface WeatherWarning {
  id?: string;
  title?: string;
  typeName?: string;
  level?: string;
  text?: string;
}

export interface AstronomyData {
  lunarDate: string;
  lunarDayShort: string;
  moonAgeDays: number;
  moonIlluminationPct: number;
  moonDistanceKm: number;
  moonrise: string;
  moonset: string;
  dawn: string;
  sunrise: string;
  solarNoon: string;
  sunset: string;
  dusk: string;
  daylightMinutes: number;
  nightMinutes: number;
}

export interface WeatherData {
  temp: number;
  feelsLike: number;
  condition: string;
  icon: string;
  windDir: string;
  windDirDeg?: number;
  windSpeedMs: number;
  windGustMs: number;
  windScale: number;
  pressureHpa: number;
  pressureChange24h: number;
  humidity: number;
  precipitationMm: number;
  visibilityKm: number;
  sunrise: string;
  sunset: string;
  moonPhase: string;
  rainNotice?: string;
  astronomy?: AstronomyData;
  warnings: Array<string | WeatherWarning>;
}

export interface MarineData {
  waveHeightM: number;
  wavePeriodS: number;
  waterTempC: number;
}

export interface HourlyDetailExtreme {
  type: 'high' | 'low';
  time: string;
  height: number;
}

export interface HourlyDetailPoint {
  hour: string;
  temp: number;
  feelsLike?: number;
  humidity: number;
  condition: string;
  icon: string;
  pressureHpa: number;
  pressureDelta: number;
  windDir: string;
  windDirDeg: number;
  windSpeedMs: number;
  windSpeedKmh: number;
  windGustMs: number;
  windGustKmh: number;
  windScale: number;
  precipitationMm: number;
  precipProb?: number;
  waveHeightM: number;
  wavePeriodS: number;
  waveLabel: string;
  waterTempC: number;
  waterTempDelta?: number;
  dissolvedOxygenMgL?: number;
  dissolvedOxygenDelta?: number;
  tempComfort?: string;
  tideHeight: number;
  tideRateMh: number;
  tideTrend: TideTrend | string;
  isExtreme: HourlyDetailExtreme | null;
}

export interface HourlyDetail7dItem extends HourlyDetailPoint {
  index: number;
  dayIndex: number;
  date: string;
  dayLabel: string;
  shortDate: string;
  weekday: string;
}

export interface GoldenWindow {
  start: string;
  end: string;
  peakScore: number;
  reason: string;
}

export interface RecommendedMethod {
  method: string;
  suitability: string;
  tip: string;
}

export interface TargetFish {
  name: string;
  activity: string;
  bait: string;
  depth: string;
}

export interface SpeciesFactorBreakdown {
  pressure: number;
  temp: number;
  oxygen: number;
  tideFlow: number;
  solunar: number;
  wind: number;
}

export interface SpeciesForecastItem {
  id: string;
  name: string;
  image: string;
  category: string;
  methods?: string[];
  score: number;
  currentHourScore?: number | null;
  dayAvgScore?: number;
  peakScore?: number;
  activity: string;
  ratingLabel?: SpeciesRatingLabel | string;
  fishIcons?: 1 | 2 | 3;
  bait: string;
  depth: string;
  reason: string;
  goldenWindows?: GoldenWindow[];
  factorBreakdown?: SpeciesFactorBreakdown;
  algorithmNote?: string;
  hourlyScores: number[];
}

export interface FishingHourlyPoint {
  hour: string;
  score: number;
  level: FishingLevel | string;
  tidePhase: string;
  tideHeight: number;
  windSpeedMs: number;
  windScale: number;
  waveHeightM: number;
  pressureHpa: number;
  safetyBlocked: boolean;
  reason: string;
}

export interface FishingData {
  overallScore: number;
  overallLevel: FishingLevel | string;
  overallLabel: string;
  safetyAlert: boolean;
  safetyReasons: string[];
  season: string;
  goldenWindows: GoldenWindow[];
  recommendedMethods: RecommendedMethod[];
  targetFish: TargetFish[];
  speciesForecast?: SpeciesForecastItem[];
  summaryTips: string[];
  hourly: FishingHourlyPoint[];
  weekSummary?: WeekSummaryItem[];
  forecast15d?: WeekSummaryItem[];
}

export interface WeekSummaryItem {
  date: string;
  label: string;
  weekday: string;
  shortDate: string;
  lunarDay: string;
  icon: string;
  condition: string;
  tideType: string;
  score: number;
}

export interface DashboardResponse {
  meta: DashboardMeta;
  tide: TideData;
  weather: WeatherData;
  marine: MarineData;
  fishing: FishingData;
  hourlyDetail?: HourlyDetailPoint[];
  hourlyDetail7d?: HourlyDetail7dItem[];
  weekSummary?: WeekSummaryItem[];
  forecast15d?: WeekSummaryItem[];
  disclaimer: string;
}

export interface CalendarDayItem {
  date: string;
  day: number;
  weekday: number;
  lunarDay: string;
  tideClass: TideClass;
  tidalRange: number;
  maxHigh: number;
  minLow: number;
}

export interface CalendarResponse {
  stationId: string;
  stationName: string;
  month: string;
  days: CalendarDayItem[];
}

export interface FishingSpot {
  id: string;
  name: string;
  stationId?: string;
  lat: number;
  lng: number;
  terrain?: string;
  methods: string[];
  fishSpecies: string[];
  notes: string;
  isPreset: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PresetSpotsResponse {
  spots: FishingSpot[];
}

export interface SpotAdviceRequest {
  name: string;
  lat: number;
  lng: number;
  stationId?: string;
  methods: string[];
  fishSpecies: string[];
  date?: string;
}

export interface SpotMethodAdvice {
  method: string;
  verdict: string;
  detail: string;
}

export interface SpotSpeciesAdvice {
  fish: string;
  seasonMatch: string;
  tip: string;
}

export interface SpotAdviceResponse {
  spotName: string;
  matchedStation: {
    id: string;
    name: string;
    distanceKm: number;
  };
  date: string;
  season: string;
  score: number;
  level: FishingLevel | string;
  safetyAlert: boolean;
  safetyReasons: string[];
  goldenWindows: GoldenWindow[];
  methodAdvice: SpotMethodAdvice[];
  speciesAdvice: SpotSpeciesAdvice[];
  hourly: FishingHourlyPoint[];
  tips: string[];
}

export interface QWeatherConfig {
  apiKey: string;
  apiHost: string;
}
