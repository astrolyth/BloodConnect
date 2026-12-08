import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api, errorText, type DonorResult } from '../api';
import { Icon, PlaceInput, Segmented, TypePicker, spring } from '../components';
import { currentPosition, geocode, type Point } from '../geo';
import { t } from '../i18n';
import { NightMap } from '../map';
import { navigate } from '../router';

type Availability = '' | 'available' | 'unavailable';

export default function FindDonor() {
  const params = new URLSearchParams(location.search);
  const [bloodGroup, setBloodGroup] = useState(params.get('bloodGroup') ?? '');
  const [place, setPlace] = useState(params.get('location') ?? '');
  const [radiusKm, setRadiusKm] = useState(Number(params.get('radiusKm') ?? 10));
  const [availability, setAvailability] = useState<Availability>((params.get('availability') as Availability) ?? '');
  // A suggestion picked on the home page arrives as coordinates, so it isn't geocoded again.
  const [picked, setPicked] = useState<Point | null>(() => {
    const p = { lat: Number(params.get('lat')), lng: Number(params.get('lng')) };
    return params.has('lat') && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? p : null;
  });
  const [center, setCenter] = useState<Point | null>(null);
  const [donors, setDonors] = useState<DonorResult[]>([]);
  const [status, setStatus] = useState<{ busy: boolean; error?: string }>({ busy: false });
  const firstRun = useRef(true);

  const run = async (point: Point | null) => {
    setStatus({ busy: true });
    const q = new URLSearchParams({ bloodGroup, availability, radiusKm: String(radiusKm) });
    if (point) { q.set('lat', String(point.lat)); q.set('lng', String(point.lng)); }
    navigate(`/find?${new URLSearchParams({ bloodGroup, location: place, radiusKm: String(radiusKm), availability })}`, true);
    try {
      setCenter(point);
      setDonors(await api<DonorResult[]>(`/api/donors?${q}`));
      setStatus({ busy: false });
    } catch (e) {
      setStatus({ busy: false, error: errorText(e) });
    }
  };

  const searchPlace = async () => {
    if (!place.trim()) return run(null);
    setStatus({ busy: true });
    const point = picked ?? await geocode(place);
    if (!point) return setStatus({ busy: false, error: t('We couldn\'t find "{place}". Try the area and city, or use your current location.', { place }) });
    run(point);
  };

  const searchHere = async () => {
    try {
      setPlace('');
      run(await currentPosition());
    } catch (e) {
      setStatus({ busy: false, error: errorText(e) });
    }
  };

  useEffect(() => { void (params.get('near') ? searchHere() : searchPlace()); }, []);

  // Filters re-run the current search (debounced for the distance slider).
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    const t = setTimeout(() => void run(center), 300);
    return () => clearTimeout(t);
  }, [bloodGroup, radiusKm, availability]);

  return (
    <div className="find">
      <div className="find-map"><NightMap center={center} donors={donors} radiusKm={radiusKm} /></div>

      <aside className="find-rail">
        <div className="stack-sm">
          <h1 className="h2">{t('Find donors')}</h1>
          <p className="muted small">{t('Includes every blood type that can safely give to the patient.')}</p>
        </div>

        <form className="form" onSubmit={e => { e.preventDefault(); void searchPlace(); }}>
          <TypePicker name="find-type" legend={t("Patient's blood type")} value={bloodGroup} onChange={setBloodGroup} allowAny />
          <div className="field">
            <label htmlFor="find-place">{t('Hospital or area')}</label>
            <div className="input-row">
              <PlaceInput id="find-place" className="input" placeholder={t('e.g. Gulshan, Dhaka')} value={place} onValue={setPlace} onPlace={setPicked} />
              <button type="button" className="icon-btn" aria-label={t('Search near my current location')} title={t('Near me')} onClick={searchHere}><Icon name="locate" /></button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="find-radius">{t('Within {km} km', { km: radiusKm })}</label>
            <input id="find-radius" type="range" min={1} max={100} value={radiusKm} onChange={e => setRadiusKm(Number(e.target.value))} />
          </div>
          <Segmented<Availability> name="find-avail" legend={t('Availability')} value={availability} onChange={setAvailability}
            options={[{ value: '', label: t('Everyone') }, { value: 'available', label: t('Can donate') }, { value: 'unavailable', label: t('Not now') }]} />
          <button type="submit" className="btn btn-primary btn-block">{t('Search')}</button>
        </form>

        <section aria-live="polite" className="stack-sm">
          <div className="results-head">
            <h2 className="h3">{status.busy ? t('Searching…') : t(donors.length === 1 ? '{n} donor' : '{n} donors', { n: donors.length })}</h2>
            {!center && !status.busy && <span className="hint">{t('Add a place to sort by distance')}</span>}
          </div>
          {status.error && <p className="error" role="alert">{status.error}</p>}
          {!status.busy && !status.error && donors.length === 0 && <p className="muted">{t('No donors match. Try a wider distance or another blood type.')}</p>}
          <ul className="donors">
            <AnimatePresence initial={false}>
              {donors.map((d, i) => (
                <motion.li key={`${d.displayName}-${d.approxLatitude}-${i}`} className="donor" layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring}>
                  <div>
                    <b>{d.displayName}</b>
                    <span className="hint">{d.distanceKm == null ? t('Distance unknown') : t('About {km} km away', { km: d.distanceKm })}</span>
                  </div>
                  <div className="donor-side">
                    <span className="type-badge">{d.bloodGroup}</span>
                    <span className={`status ${d.available ? 'on' : ''}`}>{t(d.available ? 'Can donate' : 'Not now')}</span>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {donors.length > 0 && <p className="hint">{t("Contact details are shared only when a donor accepts a hospital's request.")}</p>}
        </section>
      </aside>
    </div>
  );
}
