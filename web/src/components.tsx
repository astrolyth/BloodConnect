import { useEffect, useRef, useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import L from 'leaflet';
import { BLOOD_GROUPS, type DonorResult } from './api';
import { DHAKA, type Point } from './geo';
import { navigate } from './router';

export function BloodGroupSelect({ value, onChange, placeholder, ...rest }:
  { value: string; onChange(value: string): void; placeholder: string } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} {...rest}>
      <option value="">{placeholder}</option>
      {BLOOD_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
    </select>
  );
}

export function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose(): void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h3 id="modal-title" className="modal-title">{title}</h3>
        {subtitle && <p className="modal-subtitle">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

export function Feedback({ message }: { message: { text: string; ok: boolean } | null }) {
  return message && <div className={`modal-feedback ${message.ok ? 'success' : 'error'}`} role="status">{message.text}</div>;
}

export function HeroSearch() {
  const [bloodGroup, setBloodGroup] = useState('');
  const [location, setLocation] = useState('');
  return (
    <form
      className="hero-search-form"
      onSubmit={e => {
        e.preventDefault();
        navigate(`/find?${new URLSearchParams({ bloodGroup, location })}`);
      }}
    >
      <div className="search-input-group">
        <BloodGroupSelect className="search-select" aria-label="Blood group needed" placeholder="Select Blood Group" value={bloodGroup} onChange={setBloodGroup} required />
      </div>
      <div className="search-input-group">
        <input className="search-input" aria-label="Location" placeholder="Enter your location" value={location} onChange={e => setLocation(e.target.value)} required />
      </div>
      <button type="submit" className="search-button">Find Blood Now</button>
    </form>
  );
}

export const UserIcon = () => (
  <svg className="login-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
  </svg>
);

const pin = (color: string, label: string) => L.divIcon({
  className: 'custom-marker',
  html: `<div class="map-pin" style="background:${color}">${label}</div>`,
  iconSize: [36, 36], iconAnchor: [18, 36], popupAnchor: [0, -36],
});

export function DonorMap({ center, donors }: { center: Point | null; donors: DonorResult[] }) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const m = L.map(element.current!, { center: [DHAKA.lat, DHAKA.lng], zoom: 12 });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 }).addTo(m);
    map.current = m;
    markers.current = L.layerGroup().addTo(m);
    return () => void m.remove();
  }, []);

  useEffect(() => {
    const group = markers.current!;
    group.clearLayers();
    const points: L.LatLngTuple[] = [];
    if (center) {
      L.marker([center.lat, center.lng], { icon: pin('#64748b', '●') }).bindPopup('Search location').addTo(group);
      points.push([center.lat, center.lng]);
    }
    for (const d of donors) {
      if (d.approxLatitude == null || d.approxLongitude == null) continue;
      const popup = document.createElement('div');
      popup.textContent = `${d.displayName} · ${d.bloodGroup} · ${d.available ? 'Available' : 'Not available'}`; // text, not HTML: names are user input
      L.marker([d.approxLatitude, d.approxLongitude], { icon: pin(d.available ? '#22c55e' : '#f97316', '🩸') }).bindPopup(popup).addTo(group);
      points.push([d.approxLatitude, d.approxLongitude]);
    }
    if (points.length) map.current!.fitBounds(L.latLngBounds(points), { maxZoom: 13, padding: [30, 30] });
  }, [center, donors]);

  return <div ref={element} className="donor-map" role="region" aria-label="Map of donors" />;
}
