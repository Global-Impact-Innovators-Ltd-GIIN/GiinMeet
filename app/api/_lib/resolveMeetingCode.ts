import { meetingCodeForId, MEETING_CODE_RE } from '../../../src/utils/meetingCode';

// Resolve an abc-defg-hij code to a meeting id, server-side only.
// Codes are derived from meeting ids, so resolution scans recent
// meeting ids and recomputes. Returns null when nothing matches.
export async function resolveMeetingCode(admin: any, code: string): Promise<string | null> {
  const normalized = (code || '').trim().toLowerCase();
  if (!MEETING_CODE_RE.test(normalized)) return null;
  let { data, error } = await admin
    .from('meetings')
    .select('id')
    .order('created_at', { ascending: false })
    .limit(10000);
  if (error || !data) {
    const retry = await admin.from('meetings').select('id').limit(10000);
    data = retry.data;
    if (retry.error || !data) return null;
  }
  for (const row of data as { id: string }[]) {
    if (meetingCodeForId(row.id) === normalized) return row.id;
  }
  return null;
}
