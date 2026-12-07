import { api } from './api';
import { getLang, t } from './i18n';

/** iOS Safari only offers push to sites added to the home screen; elsewhere this is true on current browsers. */
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** The worker reads ?lang= to word its notifications; registering a new URL swaps in the new language. */
export function registerWorker() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(undefined);
  return navigator.serviceWorker.register(`/sw.js?lang=${getLang()}`).catch(e => { console.warn('Service worker not registered', e); return undefined; });
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function bytes(base64url: string) {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

export async function enablePush() {
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error(t('Notifications are blocked for this site. Allow them in your browser settings, then try again.'));
  await registerWorker();
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api<{ publicKey: string }>('/api/push/key');
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
  await api('/api/push/subscribe', 'POST', { endpoint: sub.endpoint });
}

/** Also called at log out, so a shared device stops getting the previous person's alerts. */
export async function disablePush() {
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return;
  await api('/api/push/unsubscribe', 'POST', { endpoint: sub.endpoint }).catch(() => undefined);
  await sub.unsubscribe();
}
