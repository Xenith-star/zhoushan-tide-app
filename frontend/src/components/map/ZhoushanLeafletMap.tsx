import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { FishingSpot } from '../../types/api';
import { ZHOUSHAN_MAP_CENTER } from '../../services/constants';
import { wgs84ToGcj02, type UserLocation } from '../../services/geolocation';

export type MapLayerType = 'amap-standard' | 'amap-satellite' | 'osm';

interface ZhoushanLeafletMapProps {
  spots: FishingSpot[];
  selectedSpotId: string | null;
  layerType: MapLayerType;
  addMode: boolean;
  userLocation?: UserLocation | null;
  recenterToken?: number;
  softRecenterToken?: number;
  resetZhoushanToken?: number;
  onUserMapInteract?: () => void;
  onSelectSpot: (spot: FishingSpot) => void;
  onMapPickLocation: (lat: number, lng: number) => void;
}

function createSpotDivIcon(isPreset: boolean, isSelected: boolean): L.DivIcon {
  const fill = isPreset ? '#0EA5E9' : '#F59E0B';
  const stroke = isSelected ? '#FFFFFF' : '#E0F2FE';
  const scale = isSelected ? 1.24 : 1;
  const ring = isSelected
    ? `<circle cx="18" cy="18" r="16" fill="${fill}" fill-opacity="0.32" />`
    : '';

  const html = `
    <div style="transform: scale(${scale}); transform-origin: center bottom; transition: transform 150ms ease;">
      <svg width="36" height="42" viewBox="0 0 36 42" fill="none" xmlns="http://www.w3.org/2000/svg">
        ${ring}
        <path d="M18 3C10.82 3 5 8.82 5 16C5 25.25 18 39 18 39C18 39 31 25.25 31 16C31 8.82 25.18 3 18 3Z"
              fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <circle cx="18" cy="15.5" r="5" fill="#FFFFFF"/>
        ${
          isPreset
            ? '<circle cx="18" cy="15.5" r="2.2" fill="#0284C7"/>'
            : '<path d="M18 12L19.1 14.3L21.6 14.6L19.8 16.3L20.2 18.8L18 17.6L15.8 18.8L16.2 16.3L14.4 14.6L16.9 14.3L18 12Z" fill="#D97706"/>'
        }
      </svg>
    </div>
  `;

  return L.divIcon({
    className: 'zhoushan-spot-marker',
    html,
    iconSize: [36, 42],
    iconAnchor: [18, 40],
    tooltipAnchor: [0, -36],
  });
}

function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'zhoushan-user-marker',
    html: `
      <div class="gps-user-dot-wrap">
        <span class="gps-user-pulse"></span>
        <span class="gps-user-core"></span>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    tooltipAnchor: [0, -14],
  });
}

function mapDisplayCoord(lat: number, lng: number, layerType: MapLayerType): [number, number] {
  if (layerType === 'osm') return [lat, lng];
  const gcj = wgs84ToGcj02(lat, lng);
  return [gcj.lat, gcj.lng];
}

/**
 * 12 个内置预置钓点存的是标准 WGS-84 坐标，在高德底图下做 GCJ-02 对齐；
 * 用户在高德图上手动点选的自建钓点保持原坐标不动，避免已有自建点偏移。
 */
function spotDisplayCoord(spot: FishingSpot, layerType: MapLayerType): [number, number] {
  if (spot.isPreset) {
    return mapDisplayCoord(spot.lat, spot.lng, layerType);
  }
  return [spot.lat, spot.lng];
}

function buildTileGroup(layerType: MapLayerType): L.LayerGroup {
  if (layerType === 'amap-satellite') {
    const sat = L.tileLayer(
      'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
      {
        subdomains: ['1', '2', '3', '4'],
        maxNativeZoom: 18,
        maxZoom: 21,
        zIndex: 1,
        attribution: '© 高德卫星·路网标注',
      }
    );
    const labels = L.tileLayer(
      'https://webst0{s}.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}',
      {
        subdomains: ['1', '2', '3', '4'],
        maxNativeZoom: 18,
        maxZoom: 21,
        zIndex: 2,
        opacity: 0.95,
      }
    );
    return L.layerGroup([sat, labels]);
  }

  if (layerType === 'osm') {
    return L.layerGroup([
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        subdomains: ['a', 'b', 'c'],
        maxNativeZoom: 18,
        maxZoom: 21,
        attribution: '© OpenStreetMap',
      }),
    ]);
  }

  return L.layerGroup([
    L.tileLayer(
      'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
      {
        subdomains: ['1', '2', '3', '4'],
        maxNativeZoom: 18,
        maxZoom: 21,
        attribution: '© 高德地图',
      }
    ),
  ]);
}

export function ZhoushanLeafletMap({
  spots,
  selectedSpotId,
  layerType,
  addMode,
  userLocation = null,
  recenterToken = 0,
  softRecenterToken = 0,
  resetZhoushanToken = 0,
  onUserMapInteract,
  onSelectSpot,
  onMapPickLocation,
}: ZhoushanLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileGroupRef = useRef<L.LayerGroup | null>(null);
  const markerGroupRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const addModeRef = useRef(addMode);
  const layerTypeRef = useRef(layerType);
  const onPickRef = useRef(onMapPickLocation);
  const onSelectRef = useRef(onSelectSpot);
  const onUserInteractRef = useRef(onUserMapInteract);

  addModeRef.current = addMode;
  layerTypeRef.current = layerType;
  onPickRef.current = onMapPickLocation;
  onSelectRef.current = onSelectSpot;
  onUserInteractRef.current = onUserMapInteract;

  // Initialize Leaflet map once (zoom 11, maxZoom 21 + metric scale bar bottom-left)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: ZHOUSHAN_MAP_CENTER,
      zoom: 11,
      minZoom: 4,
      maxZoom: 21,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control
      .scale({
        metric: true,
        imperial: false,
        position: 'bottomleft',
        maxWidth: 120,
      })
      .addTo(map);

    markerGroupRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (addModeRef.current) {
        onPickRef.current(
          Math.round(e.latlng.lat * 100000) / 100000,
          Math.round(e.latlng.lng * 100000) / 100000
        );
      }
    });

    map.on('dragstart', () => {
      onUserInteractRef.current?.();
    });

    const handleDomInteract = () => {
      onUserInteractRef.current?.();
    };
    el.addEventListener('wheel', handleDomInteract, { passive: true });
    el.addEventListener('touchstart', handleDomInteract, { passive: true });

    mapRef.current = map;

    const raf = window.requestAnimationFrame(() => {
      map.invalidateSize();
    });

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(el);

    return () => {
      window.cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      el.removeEventListener('wheel', handleDomInteract);
      el.removeEventListener('touchstart', handleDomInteract);
      map.remove();
      mapRef.current = null;
      tileGroupRef.current = null;
      markerGroupRef.current = null;
      userLayerRef.current = null;
    };
  }, []);

  // Switch tile layers cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileGroupRef.current) {
      map.removeLayer(tileGroupRef.current);
    }
    const nextGroup = buildTileGroup(layerType);
    nextGroup.addTo(map);
    tileGroupRef.current = nextGroup;
  }, [layerType]);

  // Toggle crosshair cursor in add mode
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (addMode) {
      el.classList.add('add-spot-cursor');
    } else {
      el.classList.remove('add-spot-cursor');
    }
  }, [addMode]);

  // Render fishing spot markers (align preset WGS-84 spots to GCJ-02 on AMap layers; keep custom spots untouched)
  useEffect(() => {
    const map = mapRef.current;
    const group = markerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    for (const spot of spots) {
      const isSelected = spot.id === selectedSpotId;
      const marker = L.marker(spotDisplayCoord(spot, layerType), {
        icon: createSpotDivIcon(spot.isPreset, isSelected),
        zIndexOffset: isSelected ? 500 : spot.isPreset ? 100 : 250,
      });

      marker.bindTooltip(`${spot.name}${spot.isPreset ? '' : '（自建）'}`, {
        direction: 'top',
        offset: [0, -34],
        className: 'zhoushan-tooltip',
      });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (!addModeRef.current) {
          onSelectRef.current(spot);
        }
      });

      marker.addTo(group);
    }
  }, [spots, selectedSpotId, layerType]);

  // Render user GPS location marker + accuracy halo (GCJ-02 adjusted for AMap tiles)
  useEffect(() => {
    const group = userLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!userLocation) return;

    const pos = mapDisplayCoord(userLocation.lat, userLocation.lng, layerType);

    if (userLocation.accuracy && userLocation.accuracy > 0) {
      L.circle(pos, {
        radius: Math.min(Math.max(userLocation.accuracy, 15), 1200),
        color: '#3B82F6',
        weight: 1.2,
        opacity: 0.55,
        fillColor: '#3B82F6',
        fillOpacity: 0.16,
        interactive: false,
      }).addTo(group);
    }

    const userMarker = L.marker(pos, {
      icon: createUserLocationIcon(),
      zIndexOffset: 700,
    });
    userMarker.bindTooltip(
      userLocation.accuracy
        ? `我的当前位置（±${Math.round(userLocation.accuracy)}m）`
        : '我的当前位置',
      {
        direction: 'top',
        offset: [0, -12],
        className: 'zhoushan-tooltip',
      }
    );
    userMarker.addTo(group);
  }, [userLocation, layerType]);

  // Fly smoothly to user's current position when first fix arrives or user taps Locate button
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation || recenterToken === 0) return;
    const pos = mapDisplayCoord(userLocation.lat, userLocation.lng, layerTypeRef.current);
    map.flyTo(pos, Math.max(map.getZoom(), 15), { duration: 0.7 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterToken]);

  // Gently pan when progressive GPS convergence sharpens the fix (without overriding user zoom)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation || softRecenterToken === 0) return;
    const pos = mapDisplayCoord(userLocation.lat, userLocation.lng, layerTypeRef.current);
    map.panTo(pos, { animate: true, duration: 0.45 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [softRecenterToken]);

  // Quick fly back to Zhoushan archipelago overview
  useEffect(() => {
    const map = mapRef.current;
    if (!map || resetZhoushanToken === 0) return;
    map.flyTo(ZHOUSHAN_MAP_CENTER, 11, { duration: 0.65 });
  }, [resetZhoushanToken]);

  // Pan & zoom smoothly to selected spot (zoom 17 for ultra-clear shoreline/reef detail)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedSpotId) return;
    const target = spots.find((s) => s.id === selectedSpotId);
    if (!target) return;
    const nextZoom = Math.max(map.getZoom(), 17);
    map.flyTo(spotDisplayCoord(target, layerTypeRef.current), nextZoom, { duration: 0.55 });
  }, [selectedSpotId, spots]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full"
      aria-label="舟山群岛交互式钓点地图"
    />
  );
}
