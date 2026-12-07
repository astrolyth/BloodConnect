import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap, Marker } from 'maplibre-gl';
import type { DonorResult } from './api';
import { getLang, t, useLang } from './i18n';
import { DHAKA, type Point } from './geo';
// MapLibre 6 runs tile parsing in a module worker it loads by URL; let Vite bundle it with its imports.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

maplibregl.setWorkerUrl(workerUrl);

// Free, keyless vector tiles (OpenFreeMap). The dark base is recoloured to the brand's night palette on load.
const STYLE = 'https://tiles.openfreemap.org/styles/dark';
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

type Paint = Parameters<MapLibreMap['setPaintProperty']>[1];
const NIGHT: [layer: string, property: Paint, value: string][] = [
  ['background', 'background-color', '#0a0f24'],
  ['water', 'fill-color', '#0b1638'],
  ['waterway', 'line-color', '#0b1638'],
  ['landuse_residential', 'fill-color', '#0d1430'],
  ['landcover_wood', 'fill-color', '#0d1633'],
  ['landuse_park', 'fill-color', '#0d1633'],
  ['building', 'fill-color', '#111a3d'],
  ['highway_minor', 'line-color', '#19224b'],
  ['highway_major_casing', 'line-color', '#1a2350'],
  ['highway_major_inner', 'line-color', '#252f60'],
  ['highway_motorway_casing', 'line-color', '#1d2656'],
  ['highway_motorway_inner', 'line-color', '#323d78'],
  ['aeroway-area', 'fill-color', '#0d1430'],
  ['aeroway-runway-casing', 'line-color', '#1a2350'],
  ['aeroway-runway', 'line-color', '#141c42'],
  ['aeroway-taxiway', 'line-color', '#141c42'],
];

/** Place names in the reader's language, falling back to the local name. */
function labelLanguage(map: MapLibreMap) {
  const field: maplibregl.ExpressionSpecification = getLang() === 'bn'
    ? ['coalesce', ['get', 'name:bn'], ['get', 'name']]
    : ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
  for (const l of map.getStyle().layers)
    if (l.type === 'symbol' && map.getLayoutProperty(l.id, 'text-field') !== undefined) map.setLayoutProperty(l.id, 'text-field', field);
}

function nightify(map: MapLibreMap) {
  for (const [id, property, value] of NIGHT) if (map.getLayer(id)) map.setPaintProperty(id, property, value);
  const layers = map.getStyle().layers;
  for (const l of layers) {
    if (l.type !== 'symbol') continue;
    map.setPaintProperty(l.id, 'text-color', '#6b76a8');
    map.setPaintProperty(l.id, 'text-halo-color', '#0a0f24');
  }
  const firstLabel = layers.find(l => l.type === 'symbol')?.id;
  const height: maplibregl.ExpressionSpecification = ['coalesce', ['get', 'render_height'], 0];
  map.addLayer({
    id: 'bc-buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13,
    filter: ['!', ['has', 'hide_3d']],
    paint: {
      'fill-extrusion-color': ['interpolate', ['linear'], height, 0, '#141d46', 80, '#2b3577'],
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, height],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': 0.92,
    },
  }, firstLabel);
  map.setSky({ 'sky-color': '#0a0f24', 'horizon-color': '#2b1d4f', 'fog-color': '#0a0f24', 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4 });

  map.addSource('bc-radius', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'bc-radius-fill', type: 'fill', source: 'bc-radius', paint: { 'fill-color': '#ff3b4e', 'fill-opacity': 0.07 } }, firstLabel);
  map.addLayer({ id: 'bc-radius-line', type: 'line', source: 'bc-radius', paint: { 'line-color': '#ff3b4e', 'line-opacity': 0.7, 'line-width': 1.5, 'line-dasharray': [2, 2] } });
}

type Area = { type: 'Feature'; properties: {}; geometry: { type: 'Polygon'; coordinates: [number, number][][] } };

function circle(center: Point, km: number): Area {
  const ring = Array.from({ length: 65 }, (_, i): [number, number] => {
    const a = (i / 64) * 2 * Math.PI;
    return [center.lng + (km / (111.32 * Math.cos((center.lat * Math.PI) / 180))) * Math.cos(a), center.lat + (km / 110.57) * Math.sin(a)];
  });
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

/**
 * Tilted 3D night map with pulsing donor pins.
 * `intro` plays the one orchestrated moment on the site: a camera sweep from above the city into a tilted view.
 */
export function NightMap({ center, donors, radiusKm, intro = false, interactive = true }:
  { center?: Point | null; donors: DonorResult[]; radiusKm?: number; intro?: boolean; interactive?: boolean }) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const pins = useRef<Marker[]>([]);
  const here = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const lang = useLang();

  useEffect(() => {
    let m: MapLibreMap;
    try {
      m = new maplibregl.Map({
        container: element.current!, style: STYLE, interactive, maxPitch: 70,
        center: [DHAKA.lng, DHAKA.lat], zoom: intro ? 10.5 : 12.4, pitch: intro ? 0 : 50, bearing: intro ? 0 : -14,
        attributionControl: { compact: true },
      });
    } catch {
      setFailed(true); // no WebGL: the page still works without the map
      return;
    }
    map.current = m;
    if (interactive) m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    m.on('load', () => {
      nightify(m);
      labelLanguage(m);
      setReady(true);
      if (intro) {
        const view = { zoom: 13.6, pitch: 60, bearing: -24 };
        if (reducedMotion()) m.jumpTo(view);
        else m.flyTo({ ...view, duration: 4200, curve: 1.15, essential: false });
      }
    });
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    pins.current.forEach(p => p.remove());
    pins.current = donors.flatMap((d, i) => {
      if (d.approxLatitude == null || d.approxLongitude == null) return [];
      const node = document.createElement('div');
      node.className = `pin ${d.available ? '' : 'off'}`;
      node.style.setProperty('--d', `${(i % 9) * 0.31}s`);
      const popup = new maplibregl.Popup({ offset: 12, closeButton: false })
        .setText(`${d.displayName}, ${d.bloodGroup}. ${t(d.available ? 'Can donate now' : 'Not available')}`); // text, never HTML: names are user input
      return [new maplibregl.Marker({ element: node }).setLngLat([d.approxLongitude, d.approxLatitude]).setPopup(popup).addTo(map.current!)];
    });
  }, [ready, donors, lang]);

  useEffect(() => { if (ready && map.current) labelLanguage(map.current); }, [ready, lang]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    here.current?.remove();
    const source = m.getSource('bc-radius') as GeoJSONSource;
    if (!center) {
      source.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    const node = document.createElement('div');
    node.className = 'pin here';
    here.current = new maplibregl.Marker({ element: node }).setLngLat([center.lng, center.lat]).addTo(m);
    const area = circle(center, radiusKm ?? 10);
    source.setData(area);
    const bounds = new maplibregl.LngLatBounds();
    area.geometry.coordinates[0].forEach(c => bounds.extend(c));
    m.fitBounds(bounds, { padding: 48, pitch: 48, bearing: -14, maxZoom: 15, duration: reducedMotion() ? 0 : 1800 });
  }, [ready, center, radiusKm]);

  return (
    <div ref={element} className="map" role="region" aria-label={t('Map of donors near the search location')}>
      {failed && <p className="map-fallback">{t('The 3D map needs WebGL, which this browser has turned off. The list still shows every donor.')}</p>}
    </div>
  );
}
