import { useEffect, useState } from 'react';
import { getLang, t } from './i18n';

export type Point = { lat: number; lng: number };
export const DHAKA: Point = { lat: 23.8103, lng: 90.4125 };

export function currentPosition(): Promise<Point> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(t('This browser cannot share its location. Type an address instead.')));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => reject(new Error(t('Could not get your location. Allow location access or type an address.'))),
      { timeout: 10_000 },
    );
  });
}

/** OpenStreetMap's free geocoder. Its policy allows about one request a second, which form submits stay well under. */
export async function geocode(query: string): Promise<Point | null> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`);
    if (!res.ok) return null;
    const [hit] = (await res.json()) as { lat: string; lon: string }[];
    return hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
  } catch {
    return null;
  }
}

type Address = Partial<Record<'road' | 'neighbourhood' | 'suburb' | 'quarter' | 'city_district' | 'city' | 'town' | 'village' | 'county' | 'state', string>>;

/** Coordinates to a short readable place ("Gulshan 2, Dhaka"); null if the lookup fails. */
export async function reverseGeocode({ lat, lng }: Point): Promise<string | null> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=17&addressdetails=1&lat=${lat}&lon=${lng}`);
    if (!res.ok) return null;
    const hit = (await res.json()) as { display_name?: string; address?: Address };
    const a = hit.address ?? {};
    const parts = [a.road, a.neighbourhood ?? a.quarter ?? a.suburb, a.city_district, a.city ?? a.town ?? a.village ?? a.county]
      .filter((x, i, all): x is string => !!x && all.indexOf(x) === i);
    return parts.length ? parts.join(', ') : hit.display_name ?? null;
  } catch {
    return null;
  }
}

export type Place = { label: string; point: Point };

type PhotonHit = { geometry: { coordinates: [number, number] }; properties: Partial<Record<'name' | 'street' | 'district' | 'locality' | 'city' | 'county' | 'state', string>> };

const BANGLADESH_BBOX = '88.0,20.5,92.7,26.7';

/** Type-ahead places from Photon (OSM data, built for search-as-you-type, which Nominatim's policy forbids). Fair use only: callers debounce. */
export async function suggestPlaces(query: string, hospitals: boolean, signal: AbortSignal): Promise<Place[]> {
  const q = new URLSearchParams({
    q: query, limit: '5', bbox: BANGLADESH_BBOX, lat: String(DHAKA.lat), lon: String(DHAKA.lng),
    // Photon has no Bangla; 'default' gives local names, which in Bangladesh are often Bangla.
    lang: getLang() === 'bn' ? 'default' : 'en',
  });
  if (hospitals) ['amenity:hospital', 'amenity:clinic', 'healthcare'].forEach(tag => q.append('osm_tag', tag));
  try {
    const res = await fetch(`https://photon.komoot.io/api/?${q}`, { signal });
    if (!res.ok) return [];
    const { features } = (await res.json()) as { features: PhotonHit[] };
    const places = features.map(({ geometry: { coordinates: [lng, lat] }, properties: a }) => ({
      label: [a.name ?? a.street, a.district ?? a.locality, a.city ?? a.county ?? a.state]
        .filter((x, i, all): x is string => !!x && all.indexOf(x) === i).join(', '),
      point: { lat, lng },
    }));
    return places.filter((p, i) => p.label && places.findIndex(o => o.label === p.label) === i);
  } catch {
    return [];
  }
}

/** Suggestions for a place field, fetched 300 ms after typing stops. */
export function usePlaceSuggestions(query: string, hospitals = false) {
  const [places, setPlaces] = useState<Place[]>([]);
  useEffect(() => {
    if (query.trim().length < 3) return setPlaces([]);
    const ctrl = new AbortController();
    const timer = setTimeout(() => void suggestPlaces(query.trim(), hospitals, ctrl.signal).then(p => ctrl.signal.aborted || setPlaces(p)), 300);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [query, hospitals]);
  return places;
}

/** A "use my location" button's state, plus a resolver that falls back to geocoding the typed address. */
export function useLocator() {
  const [point, setPoint] = useState<Point | null>(null);
  // A suggestion the user picked; wins over the device position and clears as soon as they type something else.
  const [picked, pick] = useState<Point | null>(null);
  const [status, setStatus] = useState('');
  /** Gets the device position, then passes its street address to `onAddress` so the form field shows where it is. */
  const locate = async (onAddress?: (address: string) => void) => {
    setStatus(t('Getting your location…'));
    try {
      const here = await currentPosition();
      setPoint(here);
      pick(null);
      setStatus(t('Using your current location.'));
      const address = onAddress && await reverseGeocode(here);
      if (address) onAddress(address);
    } catch (e) {
      setStatus((e as Error).message);
    }
  };
  const resolve = async (address: string) => picked ?? point ?? (address.trim() ? await geocode(address) : null);
  return { point: picked ?? point, status, locate, resolve, pick };
}
