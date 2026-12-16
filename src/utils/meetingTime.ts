// Meeting times with their time zone spelled out.
//
// A bare "15/12/2026, 22:00:00" is ambiguous the moment an invitation
// leaves the host's phone: a guest in another country cannot tell whose
// 22:00 it is. These helpers add the zone name and its offset to every
// time we show, and (for invitations) the same moment in UTC, so there
// is one unambiguous reference for everyone.
//
// Output keeps the browser's own date format (same as toLocaleString)
// so nothing else about the display changes.

export interface MeetingTimeOptions {
  // IANA zone to show the time in. Defaults to the viewer's own zone.
  timeZone?: string;
  // Also append the same moment in UTC (used in shared invitations).
  withUtc?: boolean;
  // Extra toLocaleString options, for compact layouts.
  format?: Intl.DateTimeFormatOptions;
}

function toDate(value: string | number | Date): Date | null {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// "Africa/Kigali, GMT+2" (zone name, then offset from UTC).
export function meetingZoneLabel(value: string | number | Date, timeZone?: string): string {
  const d = toDate(value);
  if (!d) return '';
  try {
    const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone || undefined, timeZoneName: 'shortOffset' })
      .formatToParts(d);
    const offset = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    return [zone, offset].filter(Boolean).join(', ');
  } catch {
    return '';
  }
}

export function formatMeetingTime(value: string | number | Date, options: MeetingTimeOptions = {}): string {
  const d = toDate(value);
  // Same fallback the screens used before: show the raw value rather than "Invalid Date".
  if (!d) return String(value ?? '');
  const { timeZone, withUtc = false, format } = options;
  let text: string;
  try {
    text = d.toLocaleString(undefined, { ...(format || {}), ...(timeZone ? { timeZone } : {}) });
  } catch {
    text = d.toLocaleString();
  }
  const zone = meetingZoneLabel(d, timeZone);
  if (zone) text += ` (${zone})`;
  if (withUtc) {
    const utc = d.toLocaleString(undefined, { ...(format || {}), timeZone: 'UTC' });
    text += ` = ${utc} UTC`;
  }
  return text;
}
