import { useCallback, useEffect, useState } from 'react';
import { api, errorText, type DonorResult } from '../api';
import { BloodGroupSelect, DonorMap } from '../components';
import { currentPosition, geocode, type Point } from '../geo';
import { navigate, useSearch } from '../router';

const RADII = [5, 10, 25, 50, 100, 200];

export default function FindDonor() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const [bloodGroup, setBloodGroup] = useState(params.get('bloodGroup') ?? '');
  const [location, setLocation] = useState(params.get('location') ?? '');
  const [radiusKm, setRadiusKm] = useState(params.get('radiusKm') ?? '25');
  const [availability, setAvailability] = useState(params.get('availability') ?? '');
  const [center, setCenter] = useState<Point | null>(null);
  const [donors, setDonors] = useState<DonorResult[]>([]);
  const [state, setState] = useState<{ kind: 'idle' | 'loading' | 'done' | 'error'; message?: string }>({ kind: 'idle' });

  const run = useCallback(async (point: Point | null) => {
    setState({ kind: 'loading' });
    const query = new URLSearchParams({ radiusKm, availability, bloodGroup });
    if (point) { query.set('lat', String(point.lat)); query.set('lng', String(point.lng)); }
    navigate(`/find?${new URLSearchParams({ bloodGroup, location, radiusKm, availability })}`, true);
    try {
      setCenter(point);
      setDonors(await api<DonorResult[]>(`/api/donors?${query}`));
      setState({ kind: 'done' });
    } catch (e) {
      setState({ kind: 'error', message: errorText(e) });
    }
  }, [bloodGroup, location, radiusKm, availability]);

  const searchTyped = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!location.trim()) return run(null);
    setState({ kind: 'loading' });
    const point = await geocode(location);
    if (!point) return setState({ kind: 'error', message: `Couldn't find "${location}". Try a nearby area or city name.` });
    run(point);
  };

  const searchHere = async () => {
    try {
      setLocation('');
      run(await currentPosition());
    } catch (e) {
      setState({ kind: 'error', message: errorText(e) });
    }
  };

  useEffect(() => { if (search) void searchTyped(); }, []); // run the search a link or the home page sent us here with

  return (
    <div className="find-donor-page">
      <div className="page-header">
        <h1 className="page-title">Find Blood Donor</h1>
        <p className="page-subtitle">Shows every donor whose blood is compatible with the group you need.</p>
      </div>

      <form className="filters-wrapper" onSubmit={searchTyped}>
        <div className="filters-bar">
          <div className="filter-group">
            <label htmlFor="blood-group" className="filter-label">BLOOD GROUP NEEDED</label>
            <BloodGroupSelect id="blood-group" className="filter-select" placeholder="All Blood Groups" value={bloodGroup} onChange={setBloodGroup} />
          </div>
          <div className="filter-group">
            <label htmlFor="location" className="filter-label">LOCATION</label>
            <input id="location" className="filter-select" placeholder="Area or city" value={location} onChange={e => setLocation(e.target.value)} />
          </div>
          <div className="filter-group">
            <label htmlFor="radius-km" className="filter-label">DISTANCE</label>
            <select id="radius-km" className="filter-select" value={radiusKm} onChange={e => setRadiusKm(e.target.value)}>
              {RADII.map(r => <option key={r} value={r}>Within {r} km</option>)}
            </select>
          </div>
          <div className="filter-group">
            <label htmlFor="availability" className="filter-label">AVAILABILITY</label>
            <select id="availability" className="filter-select" value={availability} onChange={e => setAvailability(e.target.value)}>
              <option value="">All</option>
              <option value="available">Available</option>
              <option value="unavailable">Unavailable</option>
            </select>
          </div>
          <button type="submit" className="apply-btn">Apply Filters</button>
          <button type="button" className="apply-btn secondary" onClick={searchHere}>Use my location</button>
        </div>
      </form>

      <div className="content-grid">
        <div className="map-panel">
          <div className="map-header">
            <div className="map-header-row"><span className="map-title">Nearby Donors Map</span></div>
            <p className="map-subtitle">Pins show approximate locations (about 1 km).</p>
          </div>
          <div className="map-wrapper"><DonorMap center={center} donors={donors} /></div>
          <div className="map-legend">
            <div className="legend-item"><span className="legend-dot legend-available" /><span>Available</span></div>
            <div className="legend-item"><span className="legend-dot legend-unavailable" /><span>Unavailable</span></div>
            <div className="legend-item"><span className="legend-dot legend-you" /><span>Search location</span></div>
          </div>
        </div>

        <div className="donor-list-panel">
          <div className="list-header">
            <h2 className="list-title">Donors</h2>
            <span className="results-count" aria-live="polite">{donors.length} result{donors.length === 1 ? '' : 's'}</span>
          </div>
          <div className="donor-list">
            {state.kind === 'loading' && <StateBox title="Searching for donors…" />}
            {state.kind === 'error' && <StateBox title="Search failed" sub={state.message} />}
            {state.kind === 'idle' && <StateBox title="Start your search to see donors" sub="Pick a blood group and location, then apply filters." />}
            {state.kind === 'done' && donors.length === 0 && <StateBox title="No donors found" sub="Try a larger distance or different filters." />}
            {state.kind === 'done' && donors.map((d, i) => <DonorCard key={i} donor={d} />)}
          </div>
          {state.kind === 'done' && donors.length > 0 && (
            <p className="field-hint">For privacy, donors' contact details are shared only when they accept a hospital's emergency request.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function StateBox({ title, sub }: { title: string; sub?: string }) {
  return <div className="state-box"><p className="state-title">{title}</p>{sub && <p className="state-sub">{sub}</p>}</div>;
}

function DonorCard({ donor }: { donor: DonorResult }) {
  return (
    <div className="donor-card">
      <div className="card-top no-avatar">
        <div className="donor-info">
          <h3 className="donor-name">{donor.displayName}</h3>
          <div className="donor-location-row">
            <span>{donor.distanceKm == null ? 'Distance unknown' : `About ${donor.distanceKm} km away`}</span>
          </div>
        </div>
        <div className="donor-badges">
          <span className="blood-type-badge">{donor.bloodGroup}</span>
          <span className={`avail-badge ${donor.available ? 'avail-yes' : 'avail-no'}`}>{donor.available ? 'Available' : 'Not Available'}</span>
        </div>
      </div>
    </div>
  );
}
