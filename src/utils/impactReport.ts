// Impact report: a plain summary of what a person's meetings added up to,
// built only from records the app already keeps.
//
//   * meetings held        completed meetings in the chosen period
//   * hours together       the SCHEDULED length of those meetings (the app
//                          does not keep the real length of every meeting,
//                          so instant meetings with no set length are left
//                          out of the hours and counted separately)
//   * people reached       different attendee NAMES across the meetings that
//                          were checked. Names are all the records hold, so
//                          this is "about": two people with one name count
//                          once, one person using two names counts twice
//   * action items closed  items marked done, out of all tracked items
//
// To keep the screen quick, attendance and action items are looked up for
// the most recent meetings only (the cap), and the report says exactly how
// many were checked. Nothing is invented: a meeting whose records could not
// be read adds nothing to the people or action-item figures.
import type { TableExportData } from './tableExport';

export const DETAIL_CAP = 25;

export interface ImpactMeeting {
  id: string;
  title?: string;
  time: string;
  duration?: string | null;
  status?: string | null;
}

export interface ImpactDetail {
  // Names of everyone who attended, or null when the record could not be read.
  attendees: string[] | null;
  // Tracked action items, or null when the record could not be read.
  items: { done: number; open: number } | null;
}

export interface ImpactReport {
  meetingsHeld: number;
  hoursTogether: number;
  meetingsWithKnownLength: number;
  peopleReached: number;
  seatsFilled: number;
  itemsTotal: number;
  itemsDone: number;
  itemsOpen: number;
  donePct: number | null;
  checked: { meetings: number; withAttendance: number; withItems: number; capped: boolean };
}

// Every value the schedule form stores gives minutes: "30m", "40m limit" (the
// Free plan default), "60m", "90 minutes", "2 hours", "4 hours", "8 hours",
// plus "60", "90 min" and "1.5h". Anything that does not start with a number
// ("Active now", "up to 24h", empty) gives null, so it is left out of the
// hours and counted separately, never guessed.
export function scheduledMinutes(duration: string | null | undefined): number | null {
  if (!duration) return null;
  const s = String(duration).trim();
  const h = s.match(/^(\d+(?:\.\d+)?)\s*h/i);
  if (h) return Math.round(parseFloat(h[1]) * 60);
  const m = s.match(/^(\d+)\s*(m|min|mins|minutes)?(?:\s+limit)?$/i);
  if (m) {
    const n = parseInt(m[1], 10);
    return n > 0 ? n : null;
  }
  return null;
}

const normName = (n: unknown): string => (typeof n === 'string' ? n.replace(/\s+/g, ' ').trim().toLowerCase() : '');

export function heldMeetings(meetings: ImpactMeeting[] | null | undefined, sinceMs: number, nowMs: number): ImpactMeeting[] {
  const out: { m: ImpactMeeting; at: number }[] = [];
  for (const m of Array.isArray(meetings) ? meetings : []) {
    if (!m || m.status !== 'Completed') continue;
    const at = new Date(m.time).getTime();
    if (!Number.isFinite(at) || at < sinceMs || at > nowMs) continue;
    out.push({ m, at });
  }
  return out.sort((a, b) => b.at - a.at).map((x) => x.m);
}

export function buildImpactReport(
  meetings: ImpactMeeting[] | null | undefined,
  details: Record<string, ImpactDetail | undefined>,
  opts: { sinceMs: number; nowMs: number; cap?: number },
): ImpactReport {
  const cap = opts.cap ?? DETAIL_CAP;
  const held = heldMeetings(meetings, opts.sinceMs, opts.nowMs);
  let minutes = 0;
  let known = 0;
  for (const m of held) {
    const mins = scheduledMinutes(m.duration);
    if (mins !== null) {
      minutes += mins;
      known++;
    }
  }
  const checked = held.slice(0, cap);
  const people = new Set<string>();
  let seats = 0;
  let withAttendance = 0;
  let withItems = 0;
  let done = 0;
  let open = 0;
  for (const m of checked) {
    const d = details[m.id];
    if (d && Array.isArray(d.attendees)) {
      withAttendance++;
      for (const n of d.attendees) {
        const key = normName(n);
        if (!key) continue;
        seats++;
        people.add(key);
      }
    }
    if (d && d.items) {
      withItems++;
      done += Math.max(0, d.items.done | 0);
      open += Math.max(0, d.items.open | 0);
    }
  }
  const total = done + open;
  return {
    meetingsHeld: held.length,
    hoursTogether: Math.round((minutes / 60) * 10) / 10,
    meetingsWithKnownLength: known,
    peopleReached: people.size,
    seatsFilled: seats,
    itemsTotal: total,
    itemsDone: done,
    itemsOpen: open,
    donePct: total > 0 ? Math.round((done / total) * 100) : null,
    checked: { meetings: checked.length, withAttendance, withItems, capped: held.length > cap },
  };
}

export function impactReportTable(r: ImpactReport, meta: { periodLabel: string; dateLabel: string }): TableExportData {
  return {
    title: 'Impact report, ' + meta.periodLabel,
    subtitle: meta.dateLabel + ' · checked ' + r.checked.meetings + ' of ' + r.meetingsHeld + ' meetings for people and action items',
    headers: ['Measure', 'Value', 'How it is counted'],
    rows: [
      ['Meetings held', r.meetingsHeld, 'Completed meetings in the period'],
      ['Hours together', r.hoursTogether, 'Scheduled length, ' + r.meetingsWithKnownLength + ' of ' + r.meetingsHeld + ' meetings have a set length'],
      ['People reached', r.peopleReached, 'About: different attendee names in the ' + r.checked.withAttendance + ' meetings with attendance records'],
      ['Seats filled', r.seatsFilled, 'Attendances added up across those meetings'],
      ['Action items closed', r.donePct === null ? 'None tracked' : r.itemsDone + ' of ' + r.itemsTotal + ' (' + r.donePct + '%)', 'From the ' + r.checked.withItems + ' meetings with tracked action items'],
    ],
    filenameBase: 'giinmeet-impact-' + meta.periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  };
}
