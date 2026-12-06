import type { ReactNode } from 'react';
import { t } from '../i18n';

/** Split screen: a quiet ripple graphic on the left (alerts radiating from a donor), the form on the right. */
export function AuthLayout({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-art" aria-hidden="true">
        <svg className="rings" viewBox="0 0 200 200">
          <circle cx="100" cy="100" r="96" strokeWidth="0.6" />
          <circle cx="100" cy="100" r="96" strokeWidth="0.6" />
          <circle cx="100" cy="100" r="96" strokeWidth="0.6" />
          <circle cx="100" cy="100" r="96" strokeWidth="0.6" />
          <path className="drop" d="M100 84c4.6 5.8 8.1 10.1 8.1 14.5a8.1 8.1 0 0 1-16.2 0c0-4.4 3.5-8.7 8.1-14.5z" />
        </svg>
        <p className="big">{t('An alert, not a phone book.')}</p>
        <p className="muted">{t('Hospitals see your number only after you say yes to their request.')}</p>
      </aside>
      <div className="auth-main">
        <div className="auth-card">
          <header className="stack-sm">
            <h1 className="h1">{title}</h1>
            <p className="muted">{intro}</p>
          </header>
          {children}
        </div>
      </div>
    </div>
  );
}
