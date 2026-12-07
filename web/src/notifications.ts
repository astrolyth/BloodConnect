import { useEffect, useState } from 'react';
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import type { Me } from './api';
import { t } from './i18n';

const REFRESH = 'bloodconnect:refresh';

/** Live pushes from the server. Each one also tells open pages to reload their data. */
export function useNotifications(me: Me | null) {
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    const refresh = () => dispatchEvent(new Event(REFRESH));
    const connection = new HubConnectionBuilder()
      .withUrl('/hubs/notifications')
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build();

    connection.on('requestCreated', (r: { hospital: string; bloodGroup: string; urgency: string }) => {
      setToast(t('{urgency} request: {type} blood needed at {hospital}. Open your profile to respond.', { urgency: t(r.urgency), type: r.bloodGroup, hospital: r.hospital }));
      refresh();
    });
    connection.on('responseUpdated', refresh);
    // Live updates are an extra; every page still loads its own data, so a failed connection only loses the push.
    connection.start().catch(e => console.warn('Live notifications unavailable', e));
    return () => void connection.stop();
  }, [me?.id]);

  return [toast, () => setToast(null)] as const;
}

export function useRefresh(reload: () => void) {
  useEffect(() => {
    addEventListener(REFRESH, reload);
    return () => removeEventListener(REFRESH, reload);
  }, [reload]);
}
