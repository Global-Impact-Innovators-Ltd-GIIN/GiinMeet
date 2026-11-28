// Phase 7 (E15), per-organisation integrations: Slack notices.
//
// POST { action, accessToken, ... }:
//   list  { orgId } -> the organisation's integrations (owner or
//     admin only; the Slack URL is a capability URL, so members
//     never see it).
//   save  { orgId, url, events? } -> save the Slack integration.
//     url must be a Slack incoming webhook URL
//     (https://hooks.slack.com/services/...), events a subset of
//     meeting.created / meeting.started / meeting.ended. Upserts
//     one row per organisation.
//   delete { orgId } -> remove the Slack integration.
//   test  { orgId } -> post one test notice to the stored Slack URL
//     and report whether Slack accepted it. The URL is never
//     returned in any response.
//
// WhatsApp, Google Drive and Moodle/Canvas have NO actions here:
// WhatsApp needs a provider key that does not exist, Drive needs
// Google OAuth keys that do not exist, and LTI is follow-up work.
// The panel shows those three as honest blocked states instead of
// pretending to connect them, and nothing about them is stored.
//
// Only the organisation's owner or an admin can do any of this,
// enforced server-side; the panel lock only hides the forms.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';

const SLACK_URL_PREFIX = 'https://hooks.slack.com/services/';
const SLACK_EVENTS = ['meeting.created', 'meeting.started', 'meeting.ended'] as const;

const NOT_CONFIGURED_MESSAGE =
  'Integrations need the Phase 7 database setup first (run giinmeet_phase7_e15.sql).';

async function callerRole(
  admin: any,
  orgId: string,
  userId: string,
): Promise<'owner' | 'admin' | 'member' | null> {
  const { data: org } = await admin
    .from('organisations')
    .select('owner_id')
    .eq('id', orgId)
    .maybeSingle();
  if (!org) return null;
  if ((org as any).owner_id === userId) return 'owner';
  const { data: member } = await admin
    .from('organisation_members')
    .select('role')
    .eq('org_id', orgId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!member) return null;
  return (member as any).role === 'admin' ? 'admin' : 'member';
}

function publicRow(row: any) {
  const config = (row as any).config || {};
  return {
    id: row.id,
    org_id: row.org_id,
    kind: row.kind,
    // The URL goes back only to owner/admin callers of this route,
    // who supplied it in the first place. It is never logged.
    url: typeof config.url === 'string' ? config.url : null,
    events: Array.isArray(config.events) ? config.events : [],
    active: !!(row as any).active,
    created_at: row.created_at,
  };
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'org-integrations', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to manage integrations.', 401);
    }
    const action = typeof body.action === 'string' ? body.action : '';
    const orgId = typeof body.orgId === 'string' ? body.orgId : '';
    if (!isUuid(orgId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid organisation is required.', 400);
    }
    const role = await callerRole(admin, orgId, user.id);
    if (role !== 'owner' && role !== 'admin') {
      return errorWithSecurity('FORBIDDEN', 'Only the organisation owner or an admin can manage integrations.', 403);
    }

    if (action === 'list') {
      const { data, error } = await admin
        .from('organisation_integrations')
        .select('id,org_id,kind,config,active,created_at')
        .eq('org_id', orgId)
        .order('kind', { ascending: true });
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED_MESSAGE });
      }
      return jsonWithSecurity({ ok: true, integrations: (data || []).map(publicRow) });
    }

    if (action === 'save') {
      const url = cleanText(body.url, 500);
      if (!url.startsWith(SLACK_URL_PREFIX)) {
        return errorWithSecurity(
          'BAD_REQUEST',
          'That does not look like a Slack incoming webhook URL. It must start with https://hooks.slack.com/services/',
          400,
        );
      }
      const events = Array.isArray(body.events)
        ? (body.events as unknown[]).filter((e): e is string => typeof e === 'string' && (SLACK_EVENTS as readonly string[]).includes(e))
        : [...SLACK_EVENTS];
      const config = { url, events: events.length > 0 ? events : [...SLACK_EVENTS] };
      const { data, error } = await admin
        .from('organisation_integrations')
        .upsert(
          { org_id: orgId, kind: 'slack', config, active: true, created_by: user.id, updated_at: new Date().toISOString() },
          { onConflict: 'org_id,kind' },
        )
        .select('id,org_id,kind,config,active,created_at')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED_MESSAGE });
      }
      return jsonWithSecurity({ ok: true, integration: publicRow(data) });
    }

    if (action === 'delete') {
      const { error } = await admin
        .from('organisation_integrations')
        .delete()
        .eq('org_id', orgId)
        .eq('kind', 'slack');
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED_MESSAGE });
      }
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'test') {
      const { data, error } = await admin
        .from('organisation_integrations')
        .select('config,active')
        .eq('org_id', orgId)
        .eq('kind', 'slack')
        .maybeSingle();
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED_MESSAGE });
      }
      const url = (data as any)?.config?.url;
      if (!data || !(data as any).active || typeof url !== 'string' || !url.startsWith(SLACK_URL_PREFIX)) {
        return errorWithSecurity('BAD_REQUEST', 'Save a Slack webhook URL first, then send a test notice.', 400);
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        let status = 0;
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: 'GiinMeet test notice: your Slack integration is connected. Meeting notices for this organisation will arrive here.' }),
            signal: controller.signal,
          });
          status = res.status;
        } finally {
          clearTimeout(timer);
        }
        if (status >= 200 && status < 300) {
          return jsonWithSecurity({ ok: true, status });
        }
        return jsonWithSecurity({ ok: false, reason: 'SLACK_REFUSED', message: 'Slack did not accept the test notice. Check the URL and try again.', status });
      } catch {
        return jsonWithSecurity({ ok: false, reason: 'SLACK_UNREACHABLE', message: 'Slack could not be reached. Check the URL and try again.' });
      }
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown integration action.', 400);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError('Organisation Integrations', err);
  }
}
