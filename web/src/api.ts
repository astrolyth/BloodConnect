export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export const URGENCIES = ['Normal', 'Urgent', 'Critical'] as const;
export type Urgency = (typeof URGENCIES)[number];
export type ResponseStatus = 'Notified' | 'Accepted' | 'Declined';
export type RequestStatus = 'Open' | 'Fulfilled' | 'Cancelled';

export interface Me {
  id: string; name: string; email: string; phone: string | null; bloodGroup: string; address: string;
  latitude: number | null; longitude: number | null; isAvailable: boolean;
  lastDonationDate: string | null; eligibleFrom: string | null; roles: string[];
}
export interface DonorResult {
  displayName: string; bloodGroup: string; approxLatitude: number | null; approxLongitude: number | null;
  distanceKm: number | null; available: boolean;
}
export interface PublicStats { registeredDonors: number; availableNow: number; requestsFulfilled: number }
export interface InboxItem {
  requestId: number; hospital: string; bloodGroup: string; units: number; urgency: Urgency; expiresAt: string;
  notes: string | null; status: ResponseStatus; latitude: number; longitude: number;
}
export interface RequestRow {
  id: number; hospital: string; bloodGroup: string; units: number; urgency: Urgency; status: RequestStatus;
  createdAt: string; expiresAt: string; notified: number; accepted: number; declined: number;
}
export interface Dashboard { openRequests: number; fillRate: number; avgResponseMinutes: number | null; requests: RequestRow[] }
export interface ResponseView {
  donorName: string; bloodGroup: string; status: ResponseStatus; notifiedAt: string; respondedAt: string | null;
  phone: string | null; email: string | null;
}
export interface RequestDetail {
  id: number; hospital: string; bloodGroup: string; units: number; urgency: Urgency; status: RequestStatus;
  radiusKm: number; createdAt: string; expiresAt: string; notes: string | null; responses: ResponseView[];
}
export interface AdminUser { id: string; name: string; email: string; bloodGroup: string; roles: string[] }
export interface AuditRow { id: number; at: string; actor: string | null; action: string; subjectId: string | null; details: string | null }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** JSON fetch against our own API; the auth cookie rides along automatically (same origin). */
export async function api<T = void>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any;
  try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
  if (!res.ok) {
    const firstError = data?.errors ? (Object.values(data.errors) as string[][]).flat()[0] : undefined;
    throw new ApiError(res.status, firstError ?? data?.detail ?? data?.title ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
export const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
export const formatDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
