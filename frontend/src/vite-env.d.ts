/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

declare module '@backend-engine/http.js' {
  export interface HttpTransportRequest {
    url: string;
    headers: Record<string, string>;
    timeoutMs: number;
    responseType: 'json' | 'text';
  }
  export function setHttpTransport(
    fn: ((req: HttpTransportRequest) => Promise<unknown>) | null
  ): void;
}

declare module '@backend-engine/cache.js' {
  export const cache: {
    clear: () => void;
  };
}

declare module '@backend-engine/stations.js' {
  export const DEFAULT_STATION_ID: string;
  export function publicStations(): Array<{
    id: string;
    name: string;
    area: string;
    lat: number;
    lng: number;
  }>;
  export function getStation(id: string): {
    id: string;
    name: string;
    area: string;
    lat: number;
    lng: number;
    tideOffsetMin?: number;
    rangeFactor?: number;
  } | null;
  export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number;
  export function findNearestStation(lat: number, lng: number): {
    station: {
      id: string;
      name: string;
      area: string;
      lat: number;
      lng: number;
      tideOffsetMin?: number;
      rangeFactor?: number;
    };
    distanceKm: number;
  };
}

declare module '@backend-engine/presets.js' {
  export function publicPresetSpots(): Array<{
    id: string;
    name: string;
    stationId: string;
    lat: number;
    lng: number;
    terrain: string;
    methods: string[];
    fishSpecies: string[];
    notes: string;
    isPreset: boolean;
  }>;
}

declare module '@backend-engine/dataService.js' {
  export function getDashboardData(params: {
    station: Record<string, unknown>;
    dateStr: string;
    auth?: { key: string | null; host: string | null };
  }): Promise<Record<string, unknown>>;
  export function buildHourlyDetail(data: Record<string, unknown>): unknown[];
  export function getCalendar(params: {
    station: Record<string, unknown>;
    month: string;
  }): Record<string, unknown>;
}

declare module '@backend-engine/fishingEngine.js' {
  export function buildFishing(data: Record<string, unknown>): Record<string, unknown>;
  export function buildSpotAdvice(params: {
    data: Record<string, unknown>;
    fishing: Record<string, unknown>;
    spot: {
      name: string;
      methods: string[];
      fishSpecies: string[];
      matchedStation: { id: string; name: string; distanceKm: number };
    };
  }): Record<string, unknown>;
}

declare module '@backend-engine/providers/zhoushanOfficial.js' {
  export function resetOfficialCache(): void;
}

declare module '@backend-engine/time.js' {
  export function isValidDateStr(str: string): boolean;
  export function nowBeijingISO(): string;
  export function round(val: number, digits?: number): number;
  export function todayBeijing(): string;
}
