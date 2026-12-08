import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, splitText, stagger, utils } from 'animejs';
import { api, BLOOD_GROUPS, type DonorResult, type PublicStats } from '../api';
import { Icon, PlaceInput, TypePicker } from '../components';
import type { Point } from '../geo';
import { getLang, num, t } from '../i18n';
import { NightMap, reducedMotion } from '../map';
import { Link, navigate } from '../router';

// Red-cell compatibility, mirrored from the server's Domain/BloodGroups.cs.
const DONORS_FOR: Record<string, string[]> = {
  'O-': ['O-'], 'O+': ['O-', 'O+'], 'A-': ['O-', 'A-'], 'A+': ['O-', 'O+', 'A-', 'A+'],
  'B-': ['O-', 'B-'], 'B+': ['O-', 'O+', 'B-', 'B+'], 'AB-': ['O-', 'A-', 'B-', 'AB-'], 'AB+': [...BLOOD_GROUPS],
};
const ORDER = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

export default function Home() {
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [donors, setDonors] = useState<DonorResult[]>([]);

  useEffect(() => {
    api<PublicStats>('/api/stats').then(setStats, () => setStats(null));
    api<DonorResult[]>('/api/donors').then(setDonors, () => setDonors([]));
  }, []);

  return (
    <>
      <Hero stats={stats} donors={donors} />
      <Compatibility />
      <Journey />
      <section className="section cta">
        <div className="stack-sm">
          <h2>{t('Be reachable when it matters')}</h2>
          <p className="lede">{t("Register once. We only alert you when a hospital near you needs a blood type you can give, and only after you've waited long enough since your last donation.")}</p>
        </div>
        <div className="cta-actions">
          <Link to="/register" className="btn btn-primary">{t('Create a donor account')}</Link>
          <Link to="/login" className="btn btn-ghost">{t('Hospital staff log in')}</Link>
        </div>
      </section>
    </>
  );
}

function Hero({ stats, donors }: { stats: PublicStats | null; donors: DonorResult[] }) {
  const [type, setType] = useState('');
  const [place, setPlace] = useState('');
  const [picked, setPicked] = useState<Point | null>(null); // a suggestion the user chose; cleared when they type again
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const count = useRef<HTMLElement>(null);

  // The page's single orchestrated moment, in step with the map's camera sweep.
  useLayoutEffect(() => {
    if (reducedMotion()) return;
    const split = splitText(title.current!, { words: true });
    const rest = [...body.current!.children];
    utils.set(rest, { opacity: 0 });
    animate(split.words, { opacity: [0, 1], translateY: ['0.45em', '0em'], filter: ['blur(8px)', 'blur(0px)'], delay: stagger(70, { start: 250 }), duration: 1100, ease: 'outExpo' });
    animate(rest, { opacity: [0, 1], translateY: [18, 0], delay: stagger(90, { start: 800 }), duration: 900, ease: 'outExpo' });
    return () => void split.revert();
  }, [getLang()]); // re-split the headline when its words change

  useEffect(() => {
    if (!stats || !count.current) return;
    if (reducedMotion()) return;
    const counter = { value: 0 };
    animate(counter, { value: stats.availableNow, duration: 1800, delay: 900, ease: 'outExpo', onUpdate: () => { count.current!.textContent = num(Math.round(counter.value)); } });
  }, [stats]);

  const find = (near = false) => {
    const q = new URLSearchParams({ bloodGroup: type });
    if (near) q.set('near', '1');
    else if (place.trim()) {
      q.set('location', place.trim());
      if (picked) { q.set('lat', String(picked.lat)); q.set('lng', String(picked.lng)); }
    }
    navigate(`/find?${q}`);
  };

  return (
    <section className="hero">
      <div className="hero-map"><NightMap donors={donors} intro interactive={false} /></div>
      <div className="hero-content">
        <h1 ref={title} className="display" key={getLang()}>{t('Someone near you can give blood tonight.')}</h1>
        <div ref={body} className="stack">
          <p className="lede">{t('Search compatible donors around a hospital, or register so hospitals nearby can alert you when they need your blood type.')}</p>
          <form className="panel hero-form" onSubmit={e => { e.preventDefault(); find(); }}>
            <TypePicker name="hero-type" legend={t("Patient's blood type")} value={type} onChange={setType} required />
            <div className="field">
              <label htmlFor="hero-place">{t('Hospital or area')}</label>
              <div className="input-row">
                <PlaceInput id="hero-place" className="input" placeholder={t('e.g. Dhaka Medical College')} value={place} onValue={setPlace} onPlace={setPicked} />
                <button type="button" className="icon-btn" aria-label={t('Search near my current location')} title={t('Near me')} onClick={() => find(true)}>
                  <Icon name="locate" />
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-block">{t('Find donors')}</button>
          </form>
          {stats && (
            <p className="live" aria-live="polite">
              <span className="live-dot" aria-hidden="true" />
              <b><span ref={count}>{num(stats.availableNow)}</span> {t('donors')}</b> {t('can give right now.')}
              <span>{t('{registered} registered, {filled} requests filled.', { registered: stats.registeredDonors, filled: stats.requestsFulfilled })}</span>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Compatibility() {
  const [patient, setPatient] = useState('A-');
  return (
    <section className="section split" aria-labelledby="compat-title">
      <div className="stack">
        <h2 id="compat-title">{t('Who can give to whom')}</h2>
        <p className="lede">{t("Choose a patient's blood type. The lit squares are every donor type that can give to them, and every one of them shows up in your search, not only exact matches.")}</p>
        <p className="muted">{t('O− can give to anyone. AB+ can receive from anyone.')}</p>
      </div>
      <div className="matrix" aria-describedby="compat-title">
        <span />
        <span className="axis">{t("Donor's blood type")}</span>
        <span className="col" aria-hidden="true" />
        {ORDER.map(d => <span className="col" key={d}>{d}</span>)}
        {ORDER.map(p => (
          <Fragment key={p}>
            <button className="rowhead" aria-pressed={p === patient} aria-label={t('Patient {type}', { type: p })} onClick={() => setPatient(p)}>{p}</button>
            {ORDER.map((d, i) => {
              const ok = DONORS_FOR[p].includes(d);
              return <span key={d} className={`cell ${ok ? 'ok' : ''} ${ok && p === patient ? 'on' : ''}`} style={{ '--i': i } as React.CSSProperties} title={t(ok ? '{donor} donor to {patient} patient: compatible' : '{donor} donor to {patient} patient: not compatible', { donor: d, patient: p })} />;
            })}
          </Fragment>
        ))}
      </div>
    </section>
  );
}

function Journey() {
  const steps = [
    ['A hospital posts a request', 'Blood type, how many units, how urgent, and how far to look.'],
    ['We find who can give', 'Compatible type, marked available, past the waiting period since their last donation, inside the radius.'],
    ['Donors get an alert', "On their phone, even with the app closed. Nobody's phone number is shared at this point."],
    ['A donor says yes', "Only then does the hospital see that donor's phone and email. Every view is logged."],
  ].map(([title, text]) => [t(title), t(text)]);
  return (
    <section className="section" aria-labelledby="journey-title">
      <h2 id="journey-title">{t('How a request reaches a donor')}</h2>
      <ol className="steps">
        {steps.map(([title, text], i) => (
          <li key={title}>
            <span className="n">{num(i + 1)}</span>
            <h3>{title}</h3>
            <p className="muted">{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
