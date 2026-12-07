import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BLOOD_GROUPS } from './api';
import { isAdmin, isStaff, useAuth } from './auth';
import { getLang, setLang, t } from './i18n';
import { usePlaceSuggestions, type Point } from './geo';
import { navigate } from './router';

export const spring = { type: 'spring', stiffness: 520, damping: 38 } as const;

const paths = {
  user: 'M20 21a8 8 0 1 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  login: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  plus: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  locate: 'M12 2v3M12 19v3M2 12h3M19 12h3M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  chevron: 'm6 9 6 6 6-6',
} as const;

export function Icon({ name, className }: { name: keyof typeof paths; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

/** A blood drop with a map-pin hole: giving blood, located near you. */
export function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 2.5c5.4 6.8 9.5 11.9 9.5 17a9.5 9.5 0 0 1-19 0c0-5.1 4.1-10.2 9.5-17z" fill="#ff3b4e" />
      <circle cx="16" cy="19.5" r="3.4" fill="#0a0f24" />
    </svg>
  );
}

/** Blood-type chips built on real radio inputs (keyboard arrows and `required` work natively). */
export function TypePicker({ name, legend, value, onChange, required, allowAny }:
  { name: string; legend: string; value: string; onChange(v: string): void; required?: boolean; allowAny?: boolean }) {
  const options = allowAny ? ['', ...BLOOD_GROUPS] : [...BLOOD_GROUPS];
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className={`types ${allowAny ? 'with-any' : ''}`}>
        {options.map(g => (
          <label className="type" key={g || 'any'}>
            <input type="radio" name={name} value={g} checked={value === g} required={required} onChange={() => onChange(g)} />
            {value === g && <motion.span layoutId={`${name}-pill`} className="type-pill" transition={spring} />}
            {g || t('Any')}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Segmented<T extends string>({ name, legend, options, value, onChange }:
  { name: string; legend: string; options: { value: T; label: string }[]; value: T; onChange(v: T): void }) {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="seg">
        {options.map(o => (
          <label key={o.value}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            {value === o.value && <motion.span layoutId={`${name}-seg`} className="seg-pill" transition={spring} />}
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Switch({ checked, onChange, label, detail, disabled }: { checked: boolean; onChange(v: boolean): void; label: string; detail?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="switch" disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="stack-sm">
        <span className="h3">{label}</span>
        {detail && <span className="hint">{detail}</span>}
      </span>
      <span className="switch-track"><motion.span layout transition={spring} className="switch-knob" /></span>
    </button>
  );
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose(): void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={e => e.target === e.currentTarget && onClose()}>
          <motion.div
            className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"
            initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }} transition={spring}
          >
            <h2 id="dialog-title" className="h3">{title}</h2>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

type MenuItem = { label: string; icon: keyof typeof paths; run(): void; danger?: boolean; mobileOnly?: boolean } | 'sep';

/** Account button + menu: identity, profile/staff links, log in/out. A bottom sheet on phones (CSS). */
export function AccountMenu() {
  const { me, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const go = (to: string) => () => navigate(to);

  const items: MenuItem[] = me
    ? [
        { label: t('Your profile'), icon: 'user', run: go('/profile') },
        ...(isStaff(me) ? [{ label: t('Hospital requests'), icon: 'pulse', run: go('/requests') } as const] : []),
        ...(isAdmin(me) ? [{ label: t('Admin'), icon: 'shield', run: go('/admin') } as const] : []),
        { label: t('Find donors'), icon: 'search', run: go('/find'), mobileOnly: true },
        'sep',
        { label: t('Log out'), icon: 'logout', run: () => void logout(), danger: true },
      ]
    : [
        { label: t('Log in'), icon: 'login', run: go('/login') },
        { label: t('Create donor account'), icon: 'plus', run: go('/register') },
        { label: t('Find donors'), icon: 'search', run: go('/find'), mobileOnly: true },
      ];

  const close = (refocus = true) => {
    setOpen(false);
    setActive(null);
    if (refocus) button.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && close(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    addEventListener('pointerdown', onDown);
    addEventListener('keydown', onKey);
    root.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    return () => {
      removeEventListener('pointerdown', onDown);
      removeEventListener('keydown', onKey);
    };
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const all = [...root.current!.querySelectorAll<HTMLElement>('[role=menuitem]')].filter(el => el.offsetParent !== null);
    const i = all.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    all[(next + all.length) % all.length]?.focus();
  };

  return (
    <div className="acct" ref={root}>
      <button ref={button} className={`acct-btn ${me ? '' : 'anon'}`} aria-haspopup="menu" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        {me ? <span className="avatar" aria-hidden="true">{me.name.charAt(0).toUpperCase() || '?'}</span> : <Icon name="user" className="chev" />}
        <span>{me ? me.name.split(' ')[0] : t('Account')}</span>
        <Icon name="chevron" className="chev" />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <motion.div className="menu-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => close(false)} />
            <motion.div
              role="menu" aria-label={t('Account')} className="menu" onKeyDown={onMenuKey} onMouseLeave={() => setActive(null)}
              initial={{ opacity: 0, scale: 0.96, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97, y: -4 }} transition={spring}
            >
              {me ? (
                <div className="menu-id">
                  <span className="avatar" aria-hidden="true">{me.name.charAt(0).toUpperCase() || '?'}</span>
                  <div><b>{me.name}</b><span>{me.email}</span></div>
                </div>
              ) : (
                <div className="menu-id"><span className="muted small">{t('Donors and hospital staff sign in here.')}</span></div>
              )}
              <div className="menu-sep" />
              {items.map((it, i) =>
                it === 'sep' ? (
                  <div className="menu-sep" key={i} />
                ) : (
                  <button
                    key={it.label} role="menuitem" tabIndex={-1}
                    className={`menu-item ${it.danger ? 'danger' : ''} ${it.mobileOnly ? 'mobile-only' : ''}`}
                    onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)}
                    onClick={() => { close(false); it.run(); }}
                  >
                    {active === i && <motion.span layoutId="menu-hl" className="menu-hl" transition={spring} />}
                    <Icon name={it.icon} />
                    {it.label}
                  </button>
                ),
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Shows the other language in its own script, so a reader who can't read the current one still finds it. */
export function LangSwitch() {
  const bn = getLang() === 'bn';
  return (
    <button type="button" className="lang-btn" lang={bn ? 'en' : 'bn'} onClick={() => setLang(bn ? 'en' : 'bn')}
      aria-label={bn ? 'Switch to English' : 'বাংলায় দেখুন'}>
      {bn ? 'English' : 'বাংলা'}
    </button>
  );
}

/**
 * A text input that suggests places as you type. Picking one reports its coordinates; typing anything else reports null.
 * shortcut: native <datalist> keeps keyboard and screen-reader support for free, but browsers hide suggestions that don't
 * contain the typed text, so Photon's fuzzy matches can be dropped; switch to a custom listbox if that bites.
 */
export function PlaceInput({ value, onValue, onPlace, hospitals, ...rest }:
  Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'list'> & { id: string; value: string; onValue(v: string): void; onPlace(p: Point | null): void; hospitals?: boolean }) {
  const places = usePlaceSuggestions(value, hospitals);
  const listId = `${rest.id}-places`;
  return (
    <>
      <input {...rest} value={value} list={listId} autoComplete="off"
        onChange={e => { onValue(e.target.value); onPlace(places.find(p => p.label === e.target.value)?.point ?? null); }} />
      <datalist id={listId}>{places.map(p => <option key={p.label} value={p.label} />)}</datalist>
    </>
  );
}
