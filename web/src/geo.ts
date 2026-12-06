import { useState } from 'react';

export type Point = { lat: number; lng: number };
export const DHAKA: Point = { lat: 23.8103, lng: 90.4125 };

export function currentPosition(): Promise<Point> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share its location. Type an address instead.'));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => reject(new Error('Could not get your location. Allow location access or type an address.')),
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

/** A "use my location" button's state, plus a resolver that falls back to geocoding the typed address. */
export function useLocator() {
  const [point, setPoint] = useState<Point | null>(null);
  const [status, setStatus] = useState('');
  const locate = async () => {
    setStatus('Getting your location…');
    try {
      setPoint(await currentPosition());
      setStatus('Using your current location.');
    } catch (e) {
      setStatus((e as Error).message);
    }
  };
  const resolve = async (address: string) => point ?? (address.trim() ? await geocode(address) : null);
  return { point, status, locate, resolve };
}
