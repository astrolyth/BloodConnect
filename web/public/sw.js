// BloodConnect service worker: shows request alerts when no BloodConnect tab is open.
// Pushes arrive empty (nothing passes through the browser's push service); the worker asks our own API what's new.
// No fetch handler and no caching: the app always loads fresh from the server.

const lang = new URL(self.location.href).searchParams.get('lang') === 'bn' ? 'bn' : 'en';
const urgency = {
  en: { Normal: 'Request', Urgent: 'Urgent', Critical: 'Critical' },
  bn: { Normal: 'অনুরোধ', Urgent: 'জরুরি', Critical: 'অতি জরুরি' },
};
const text = {
  en: {
    generic: 'A hospital near you needs blood',
    body: 'Open BloodConnect to see the request.',
    title: (r) => `${urgency.en[r.urgency] ?? r.urgency}: ${r.units} × ${r.bloodGroup} needed`,
  },
  bn: {
    generic: 'আপনার কাছের একটি হাসপাতালে রক্ত দরকার',
    body: 'অনুরোধটি দেখতে BloodConnect খুলুন।',
    title: (r) => `${urgency.bn[r.urgency] ?? r.urgency}: ${r.units.toLocaleString('bn-BD')} ব্যাগ ${r.bloodGroup} রক্ত দরকার`,
  },
};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => event.waitUntil(showAlert()));

async function showAlert() {
  const t = text[lang];
  let title = t.generic, body = t.body, tag = 'bloodconnect';
  try {
    // Same-origin request, so the sign-in cookie goes along. Signed out (401): fall back to the generic text.
    const res = await fetch('/api/requests/inbox', { credentials: 'same-origin' });
    if (res.ok) {
      const pending = (await res.json()).find((r) => r.status === 'Notified');
      if (pending) {
        title = t.title(pending);
        body = pending.hospital;
        tag = `request-${pending.requestId}`;
      }
    }
  } catch { /* offline: generic text */ }
  return self.registration.showNotification(title, { body, tag, icon: '/icon.svg', badge: '/icon.svg', data: { url: '/profile' } });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = event.notification.data?.url ?? '/profile';
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = tabs.find((c) => new URL(c.url).origin === self.location.origin);
    if (tab) {
      await tab.focus();
      return tab.navigate(url);
    }
    return self.clients.openWindow(url);
  })());
});
