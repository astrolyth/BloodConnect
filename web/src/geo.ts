import { useState } from 'react';
import { t } from './i18n';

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

/** A "use my location" button's state, plus a resolver that falls back to geocoding the typed address. */
export function useLocator() {
  const [point, setPoint] = useState<Point | null>(null);
  const [status, setStatus] = useState('');
  /** Gets the device position, then passes its street address to `onAddress` so the form field shows where it is. */
  const locate = async (onAddress?: (address: string) => void) => {
    setStatus(t('Getting your location…'));
    try {
      const here = await currentPosition();
      setPoint(here);
      setStatus(t('Using your current location.'));
      const address = onAddress && await reverseGeocode(here);
      if (address) onAddress(address);
    } catch (e) {
      setStatus((e as Error).message);
    }
  };
  const resolve = async (address: string) => point ?? (address.trim() ? await geocode(address) : null);
  return { point, status, locate, resolve };
}
